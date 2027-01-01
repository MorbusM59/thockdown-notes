package com.thockdown.soundscapes;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.os.Process;
import android.util.Log;
import java.util.ArrayList;
import java.util.List;

/**
 * The app's one audio output: everything it plays (the soundscape and the
 * music, each an OutputLane fed by its own renderer in this process) summed,
 * limited (OutputLimiter, the desktop's shared limiter) and played by the
 * platform's AudioTrack. The desktop has the same shape in Web Audio
 * (packages/soundscape/audioOutputBus.ts): one context, one limiter, every
 * source into it.
 *
 * This is what keeps playback going through an app switch. The WebView's
 * own audio output pauses or stalls briefly whenever the app leaves the
 * foreground, and anything queued on the web side waits behind it; queues
 * in this process, written to the device by a thread of audio priority,
 * do not.
 *
 * There is ONE per process, opened by the first lane (`openLane`) and
 * closed with the last, so the soundscape and the music share a device
 * stream and its clock instead of competing for it.
 *
 * THE WRITER takes BLOCK_FRAMES at a time from every lane, sums them,
 * limits the sum and writes it to the AudioTrack, blocking while its buffer
 * is full. When every lane holds (paused and faded out) it pauses the track
 * and waits.
 *
 * THE DEVICE BUFFER has two depths. In the foreground it is small, so a
 * splice, a pause or a volume change is heard at once. In the background
 * (MainActivity stopped: the screen off, another app in front) it is
 * DEEP_BUFFER_SEC deep, so the writer fills it in long bursts and sleeps in
 * between instead of waking for every few tens of milliseconds of audio.
 * The track asks for PERFORMANCE_MODE_POWER_SAVING, which lets the platform
 * route it to its deep-buffer output, where the audio hardware plays long
 * periods without the processor. A deep buffer commits more audio than a
 * splice margin used to leave, so `committedSec` follows the depth (the
 * renderers hand it to their sandboxes with every step), and anything that
 * must be heard at once (a pause or resume, the return to the foreground) RESYNCS:
 * the track is paused and flushed, and every lane is rewound to the frame
 * that was actually heard, so nothing is skipped and nothing waits behind
 * a second of audio already handed over.
 *
 * THE DEPTH BELONGS TO THE NATIVE TRACK, and the platform replaces that
 * track by itself: choosing a device (setPreferredDevice) and any route
 * change of the system's recreate it behind the same AudioTrack, at its full
 * capacity and with its default start threshold. So the route is applied
 * before the depth (`resync`), and the writer reads the depth back before
 * every block (`readBackDepth`): a track found deeper than it was set is
 * drained like any other deep buffer, before more than a block has been
 * written into it.
 *
 * A write the AudioTrack refuses (a negative result: ERROR_DEAD_OBJECT when
 * the audio system has invalidated the track, for instance on a route
 * change or a restart of the audio server) is not the end of playback: the
 * track is released and built again.
 */
final class AudioOutput {
    private static final int BLOCK_FRAMES = 1024;
    /** One line per state change (never per block): `adb logcat -s ThockdownAudio`. */
    private static final String LOG = "ThockdownAudio";
    /** How much the device holds while the app is in the background. */
    private static final double DEEP_BUFFER_SEC = 4;
    /** Whether the app is in the background (MainActivity stopped), for an output opened later. */
    private static volatile boolean background = false;

    private static AudioOutput shared;
    /** The output the listener picked (AudioConnection), or null for the system's route; applied to every track built. */
    private static volatile android.media.AudioDeviceInfo preferred = null;
    /**
     * HALTED (AudioConnection: the device the output was heard on went
     * away): nothing is mixed and the track is paused and flushed, every
     * lane rewound to the frame heard, exactly as if every lane held. The
     * lanes' own states are untouched, so lifting the halt plays on from
     * where it was heard.
     */
    private boolean halted = false;
    /** What every block is scaled by: 1, or DUCK_GAIN while another app speaks briefly (AudioConnection's audio focus). */
    private volatile float duckTarget = 1f;
    private float duckGain = 1f;
    static final float DUCK_GAIN = 0.2f;
    /** Told (on the main thread) whenever the output starts to be heard, so audio focus is asked for then. */
    static volatile Runnable onHeard = null;

    /**
     * Told (on the main thread) once a halt has taken effect, after the
     * flush has rewound every lane to the frame heard, and once a lifted
     * halt has the track playing again: the moments a report of the frozen
     * frame, or of the frame heard on from it, is true (MusicSession.report).
     */
    private static final java.util.concurrent.CopyOnWriteArrayList<Runnable> haltListeners = new java.util.concurrent.CopyOnWriteArrayList<>();

    static void addHaltListener(Runnable listener) {
        haltListeners.add(listener);
    }

    private static void announceHalt() {
        if (haltListeners.isEmpty()) return;
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            for (Runnable listener : haltListeners) listener.run();
        });
    }

    /** Whether the output is halted (AudioConnection's disconnected state): whatever plays is not heard. */
    static boolean isHalted() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return false;
        synchronized (output) {
            return output.halted;
        }
    }
    /** Whether the halt has already flushed the track (done once, by the writer). */
    private boolean haltFlushed = false;

    final int sampleRate;
    private volatile AudioTrack track;
    /**
     * Frames mixed so far, counted across tracks; `trackBase` is the count
     * the current track's first frame has. A lane's frame maps to this count
     * by the lane's `anchor`, so a lane frame is a track frame, and the
     * track's timestamp says when that frame is heard.
     */
    long mixedFrames = 0;
    private long trackBase = 0;
    /** Frames the current track has played, counted past the 32 bits its playback head has (`head`). */
    private long headFrames = 0;
    /** System.nanoTime when the track last began playing (created, resumed or rebuilt): a timestamp from before it is stale. */
    private long playedNanos = 0;
    /** The track's allocated capacity, which the deep depth uses whole. */
    private final int bufferBytes;
    /** The small depth, in frames: the foreground's. */
    private final int shallowFrames;
    /** The depth the track is set to now, in frames (what a splice must leave). */
    private volatile int depthFrames;
    /** The depth wanted, applied by the writer between blocks. */
    private int wantedFrames;
    /** Whether the track plays OFFLOADED (see THE DEVICE BUFFER), and whether it should. */
    private boolean offloaded = false;
    private final boolean offloadSupported;
    /** Pause, flush and rewind before the next block (see THE DEVICE BUFFER). */
    private boolean resyncWanted = false;
    /** The route changed or is to change (a pick, a device added): the next resync applies `preferred` and opens with ROUTE_SETTLE_SEC of silence. */
    private boolean routeChangeWanted = false;

    /**
     * THE SEAM: wherever the sound is cut rather than faded by a lane (a
     * resync's flush, a halt, a change of route, a track rebuilt after the
     * system invalidated it), what is played next opens from silence and
     * fades in over SEAM_FADE_SEC, so the jump between the waveform before
     * the cut and the one after it is not heard as a click. Before the cut
     * the track's volume is set to zero, which the platform's mixer ramps,
     * and the pause that follows ramps as well. After a change of route the
     * opening holds ROUTE_SETTLE_SEC of silence first: a new route (above
     * all a Bluetooth one) applies its device's volume only after the
     * stream has started on it, and anything played in between is heard at
     * full scale. It is a gain on what is mixed and nothing else: the frames
     * are mixed, counted and timed exactly as before, so the clock, the
     * markers and the per-device delay are untouched. The limiter's
     * lookahead is cleared with it, since it still holds samples from
     * before the cut. Written and read by the writer, under this lock.
     */
    private float seamGain = 1f;
    private int seamHoldFrames = 0;
    private final float seamStep;
    private static final double SEAM_FADE_SEC = 0.03;
    private static final double ROUTE_SETTLE_SEC = 0.2;
    /**
     * Until when (System.nanoTime) the output stays SHALLOW in the
     * background after the listener pressed something (`interact`); 0 for
     * no such hold.
     */
    private long interactiveUntilNanos = 0;
    /** How long a press keeps the background output shallow, so the presses after it are heard at once too. */
    private static final double INTERACTIVE_HOLD_SEC = 15;
    /** The longest a press waits for the writer to collapse the buffer (it does so between two blocks). */
    private static final long INTERACT_WAIT_MS = 250;
    private final Thread writer;
    private final OutputLimiter limiter;
    private final List<OutputLane> lanes = new ArrayList<>();
    private boolean running = true;
    /** A lane heard alone (the delay calibration's loop), or null: while it is set the others are not mixed and their playheads stand still. */
    private OutputLane solo = null;

    /** A new lane in the process's output, opening the output if it is the first. */
    static OutputLane openLane(OutputLane.Listener listener) {
        synchronized (AudioOutput.class) {
            if (shared == null) shared = new AudioOutput();
            AudioOutput output = shared;
            OutputLane lane = new OutputLane(output, listener);
            synchronized (output) {
                output.lanes.add(lane);
                output.notifyAll();
            }
            return lane;
        }
    }

    private AudioOutput() {
        sampleRate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        limiter = new OutputLimiter(sampleRate);
        seamStep = (float) (1 / (SEAM_FADE_SEC * sampleRate));
        int minimum = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT);
        // A small device buffer in the foreground: the long ones are the lanes' queues.
        // The platform's minimum itself (it refuses less), never a multiple of it: the
        // minimum varies with the route (0.16 s and 0.66 s for twice it, on one headset),
        // and every frame of this depth is a frame a step, pause or volume change waits behind.
        shallowFrames = Math.max(minimum / 4, BLOCK_FRAMES * 4);
        bufferBytes = Math.max(shallowFrames, (int) Math.round(DEEP_BUFFER_SEC * sampleRate)) * 4;
        wantedFrames = background ? Integer.MAX_VALUE : shallowFrames;
        // PCM offload exists from Android 10 (API 29).
        offloadSupported = android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q
            && AudioManager.isOffloadedPlaybackSupported(format(), attributes());
        track = buildTrack();
        play(track);
        writer = new Thread(this::run, "AudioOutput");
        writer.start();
    }

    private static AudioAttributes attributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build();
    }

    private AudioFormat format() {
        return new AudioFormat.Builder()
            .setSampleRate(sampleRate)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .build();
    }

    private boolean deep() {
        return wantedFrames > shallowFrames;
    }

    /** A track for the present depth: offloaded when deep and the device can, otherwise a power-saving PCM track. */
    private AudioTrack buildTrack() {
        boolean offload = deep() && offloadSupported;
        AudioTrack built = null;
        if (offload && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
            try {
                built = builder().setOffloadedPlayback(true).build();
            } catch (RuntimeException refused) {
                // The device said it could and then could not: play as PCM.
                built = null;
            }
        }
        offloaded = built != null;
        Log.i(LOG, "track built: offloaded " + offloaded + ", background " + background);
        if (built == null) built = builder().build();
        if (preferred != null) built.setPreferredDevice(preferred);
        // The capacity is the deep depth; the depth in use is set here. An
        // offloaded track's buffer is the platform's to size.
        depthFrames = offloaded ? built.getBufferSizeInFrames() : built.setBufferSizeInFrames(wantedFrames);
        setStartThreshold(built);
        return built;
    }

    /** THE START IS OURS (see play): sound begins once the shallow depth is queued. */
    private void setStartThreshold(AudioTrack target) {
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.S) return;
        try {
            target.setStartThresholdInFrames(Math.max(1, Math.min(shallowFrames, depthFrames)));
        } catch (RuntimeException refused) {
            // A sink that sets its own threshold: play() still starts it shallow.
        }
    }

    /**
     * Take the depth the device really has (see THE DEPTH BELONGS TO THE
     * NATIVE TRACK). A difference means the platform recreated the native
     * track: its start threshold is set again, and the writer's own rules
     * then bring the depth to the one wanted. Called by the writer with this
     * locked, before every block.
     */
    private void readBackDepth() {
        int actual = track.getBufferSizeInFrames();
        if (actual == depthFrames) return;
        Log.i(LOG, "the platform recreated the track: depth " + depthFrames + " is " + actual);
        PlaybackLog.add("output: the platform recreated the track, depth " + depthFrames + " is " + actual);
        depthFrames = actual;
        setStartThreshold(track);
    }

    /**
     * Start `target` playing. THE START IS DECIDED HERE, never by the
     * platform's default: a streaming AudioTrack begins to sound only once its
     * buffer is filled to its START THRESHOLD, which is the whole buffer unless
     * set. In the background the buffer is the deep DEEP_BUFFER_SEC, and the
     * lanes render ahead only as the playhead moves, so a deep track started
     * from silence waited for a fill that waited for it: a scheduled run with
     * the app in the background reported playing and was not heard until
     * something collapsed the depth (Joe, 2026-12-07; the playback log showed
     * the track PLAYING and a write blocked until the buffer was full). From
     * Android 12 the threshold is set to the shallow depth when a track is
     * built (buildTrack); before it, a track starting deep starts at the
     * shallow depth and deepens after INTERACTIVE_HOLD_SEC, as after a press
     * (interact). Once sounding, the buffer is as deep as before.
     */
    private void play(AudioTrack target) {
        synchronized (this) {
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.S && target == track
                && !offloaded && depthFrames > shallowFrames) {
                depthFrames = target.setBufferSizeInFrames(shallowFrames);
                wantedFrames = shallowFrames;
                interactiveUntilNanos = System.nanoTime() + (long) (INTERACTIVE_HOLD_SEC * 1e9);
            }
            playedNanos = System.nanoTime();
        }
        target.play();
    }

    private AudioTrack.Builder builder() {
        return new AudioTrack.Builder()
            .setAudioAttributes(attributes())
            .setAudioFormat(format())
            .setBufferSizeInBytes(bufferBytes)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_POWER_SAVING);
    }

    /**
     * THE LISTENER PRESSED SOMETHING (the lock screen, the notification, a
     * car, headphones): what they asked for must be heard now, not after the
     * seconds a deep background buffer holds. The output returns to the
     * foreground's shallow depth (a resync: the track flushed and every lane
     * rewound to the frame heard) and stays there for INTERACTIVE_HOLD_SEC,
     * after which the writer deepens it again. Returns once the collapse is
     * done (or the writer cannot do it now: everything paused, which the
     * resume's own resync covers), so a step decided after this call is
     * spliced at the shallow margin.
     */
    static void interact() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return;
        synchronized (output) {
            long now = System.nanoTime();
            output.interactiveUntilNanos = now + (long) (INTERACTIVE_HOLD_SEC * 1e9);
            if (!output.collapsible()) return;
            Log.i(LOG, "interact: collapsing depth " + output.depthFrames);
            output.wantedFrames = output.shallowFrames;
            output.resyncWanted = true;
            output.notifyAll();
            output.awaitResync(now);
        }
    }

    /** Whether a press would collapse anything (interact): deep, draining a deep buffer (drain), offloaded, or a collapse already asked for. */
    private boolean collapsible() {
        return deep() || offloaded || depthFrames > shallowFrames || resyncWanted;
    }

    /** Whether a press now would collapse the device buffer (Transport logs a SETTING only then). */
    static boolean wouldCollapse() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return false;
        synchronized (output) {
            return output.collapsible();
        }
    }

    /** Whether any lane is heard on its way to silence (DeviceVolume waits for that silence). */
    static boolean anyFadingOut() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return false;
        synchronized (output) {
            // Halted, nothing is heard: every silence waited for is here.
            if (output.halted) return false;
            for (OutputLane lane : output.lanes) if (lane.fadingOut()) return true;
            return false;
        }
    }

    /** Waits (this locked) until the writer has done the resync asked for, at most INTERACT_WAIT_MS from `since`. */
    private void awaitResync(long since) {
        long deadline = since + INTERACT_WAIT_MS * 1_000_000L;
        try {
            while (running && resyncWanted && !halted && !allHolding()) {
                long left = (deadline - System.nanoTime()) / 1_000_000L;
                if (left <= 0) break;
                wait(left);
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    /**
     * The output's state for the Playback log (Transport): "none", or the
     * device buffer's depth -- "shallow", "draining" (wanted shallow, still
     * playing a deep buffer down) or "deep" -- with ", halted" and
     * ", offloaded" when they hold.
     */
    static String describe() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return "none";
        synchronized (output) {
            String depth = output.deep() ? "deep" : output.depthFrames > output.shallowFrames ? "draining" : "shallow";
            return depth + (output.halted ? ", halted" : "") + (output.offloaded ? ", offloaded" : "");
        }
    }

    /** Whether anything is heard now: an output exists, is not halted, and some lane does not hold. */
    static boolean isHeard() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return false;
        synchronized (output) {
            return !output.halted && !output.allHolding();
        }
    }

    /** Whether anything plays, heard or halted: an output exists and some lane does not hold. */
    static boolean anyPlaying() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return false;
        synchronized (output) {
            return !output.allHolding();
        }
    }

    /** This output's own `isHalted`, for its lanes. Called with this locked. */
    boolean haltedNow() {
        return halted;
    }

    /** Halt (true) or resume (false) everything the output plays; AudioConnection's. */
    static void setHalted(boolean halt) {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return;
        synchronized (output) {
            if (output.halted == halt) return;
            output.halted = halt;
            output.haltFlushed = false;
            output.notifyAll();
        }
    }

    /** Lower everything heard (another app's short sound) or bring it back. */
    static void setDucked(boolean ducked) {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output != null) output.duckTarget = ducked ? DUCK_GAIN : 1f;
    }

    private static void announceHeard() {
        Runnable hook = onHeard;
        if (hook != null) new android.os.Handler(android.os.Looper.getMainLooper()).post(hook);
    }

    /** Play through `device`, or (null) wherever the system routes media; applied to the present track at once. */
    static void setPreferredDevice(android.media.AudioDeviceInfo device) {
        preferred = device;
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return;
        output.routeChanged();
    }

    /**
     * Media is to move to another output, or has just moved (a device
     * added): the writer resyncs, applies the preferred device and opens
     * the seam with the route's settling time (see THE SEAM).
     */
    synchronized void routeChanged() {
        routeChangeWanted = true;
        resyncWanted = true;
        notifyAll();
    }

    /** A device was added while the output plays: the system may move media onto it, so the next sound opens gently. */
    static void deviceAdded() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return;
        synchronized (output) {
            if (output.halted || output.allHolding()) return;
            output.routeChanged();
        }
    }

    /** Open THE SEAM: silence for `holdSec` (the longer of two asked), then a fade in. Called with this locked. */
    private void openSeam(double holdSec) {
        seamGain = 0f;
        seamHoldFrames = Math.max(seamHoldFrames, (int) Math.round(holdSec * sampleRate));
        limiter.reset();
    }

    /** Scale a mixed block by THE SEAM. Called by the writer with this locked. */
    private void applySeam(float[] mix, int frames) {
        if (seamGain >= 1f && seamHoldFrames == 0) return;
        for (int frame = 0; frame < frames; frame += 1) {
            if (seamHoldFrames > 0) {
                seamHoldFrames -= 1;
            } else if (seamGain < 1f) {
                seamGain = Math.min(1f, seamGain + seamStep);
            }
            mix[frame * 2] *= seamGain;
            mix[frame * 2 + 1] *= seamGain;
        }
    }

    static boolean inBackground() {
        return background;
    }

    /** The app went to the background (true) or came back (false); MainActivity's onStop and onStart. */
    static void setBackground(boolean inBackground) {
        Log.i(LOG, "background " + inBackground);
        AudioOutput output;
        synchronized (AudioOutput.class) {
            background = inBackground;
            output = shared;
        }
        if (output == null) return;
        synchronized (output) {
            // A press's hold keeps it shallow; the writer deepens it when the hold ends.
            if (inBackground && System.nanoTime() < output.interactiveUntilNanos) return;
            output.wantedFrames = inBackground ? Integer.MAX_VALUE : output.shallowFrames;
            // Deepening needs nothing undone unless the track is to become
            // offloaded. A RETURN is not a resync either: flushing the track
            // stops the sound for as long as a restarted track takes to be
            // heard, an audible hiccup on every return to the app. The deep
            // buffer DRAINS instead (the writer holds off until it is down to
            // the shallow depth, `drain`), which plays on without a seam; a
            // press in the meantime collapses it at once (interact), where
            // the change it makes covers the seam.
            // Going into or out of offload is a handover to a new track (drain), not a flush.
            output.notifyAll();
        }
    }

    /**
     * A lane is pausing or resuming: while the buffer is deep, what it holds
     * is dropped so the change is heard now. A resume needs it as much as a
     * pause: while one lane is paused, another that is not (a soundscape
     * lane with nothing started, for one) keeps the writer filling the
     * device with seconds of silence, which a resume would wait behind.
     */
    synchronized void heardNow() {
        Log.i(LOG, "heard now: depth " + depthFrames + ", holding " + allHolding());
        if (depthFrames > shallowFrames) {
            resyncWanted = true;
            notifyAll();
        }
    }

    /**
     * Pause and flush the track, rewind every lane to the frame actually
     * heard, apply the wanted depth and play on. Called by the writer, with
     * this locked, between blocks: the track's head then counts every frame
     * mixed since `trackBase`.
     */
    private void resync() {
        resync(true);
    }

    private void resync(boolean play) {
        resyncWanted = false;
        Log.i(LOG, "resync: background " + background + ", depth " + depthFrames + ", queued " + queuedFrames() + ", play state " + track.getPlayState());
        // The cut: the volume to zero first, which the platform's mixer ramps (see THE SEAM).
        track.setVolume(0f);
        track.pause();
        long heard = heardMixed();
        track.flush();
        track.setVolume(1f);
        if (heard < mixedFrames) {
            mixedFrames = heard;
            for (OutputLane lane : lanes) lane.rewindTo(mixedFrames);
        }
        // A flush starts the head from zero.
        countFromHere();
        boolean route = routeChangeWanted;
        routeChangeWanted = false;
        if (offloaded != (deep() && offloadSupported)) {
            track.release();
            track = buildTrack();
        } else {
            // Before the depth: it recreates the native track (see THE DEPTH BELONGS TO THE NATIVE TRACK).
            if (route) track.setPreferredDevice(preferred);
            if (!offloaded) {
                depthFrames = track.setBufferSizeInFrames(wantedFrames);
                if (route) setStartThreshold(track);
            }
        }
        // Whatever follows the flush opens from silence; a halt's opens when it is lifted.
        if (play || route) openSeam(route ? ROUTE_SETTLE_SEC : 0);
        if (play) {
            play(track);
            PlaybackLog.add("output: resync, track play, state " + track.getPlayState() + ", offloaded " + offloaded + ", background " + background);
        }
        // A press waiting for the collapse (interact) goes on.
        notifyAll();
    }

    /** A track playing out what it still held after the output left offload (`drain`), released at `retiredUntilNanos`. */
    private AudioTrack retired = null;
    private long retiredUntilNanos = 0;
    /** How little an offloaded track may hold when it is handed over to a PCM one: about what a new track takes to be heard. */
    private static final int HANDOVER_FRAMES = BLOCK_FRAMES * 2;

    /**
     * A change of depth without a seam (see setBackground): shallow wanted
     * and deep held, the device plays the deep buffer down rather than it
     * being flushed; a change into or out of offload hands over to a new
     * track once the old one is nearly played out. Returns false while it is
     * still above the shallow depth (having waited for it to play down), true
     * once the writer may go on: a PCM track's buffer is then set shallow, and
     * an offloaded track, which cannot be made shallow, is handed over to a
     * new PCM track when it holds only HANDOVER_FRAMES, which it plays out
     * (stop() plays a streaming track's remaining data) while the new one
     * starts. Called by the writer with this locked.
     */
    private boolean needsHandover() {
        return offloaded != (deep() && offloadSupported);
    }

    private boolean drain() {
        long queued = queuedFrames();
        boolean handover = needsHandover();
        long floor = handover ? HANDOVER_FRAMES : shallowFrames;
        if (queued > floor) {
            try {
                wait(Math.max(1, (queued - floor) * 1000 / sampleRate));
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            return false;
        }
        if (handover) {
            Log.i(LOG, "drained: handing over to a new track (offloaded now " + offloaded + ") with " + queued + " frames left");
            track.stop();
            releaseRetired();
            retired = track;
            retiredUntilNanos = System.nanoTime() + 1_000_000_000L;
            track = buildTrack();
            countFromHere();
            play(track);
            PlaybackLog.add("output: handed over to a new track, state " + track.getPlayState() + ", offloaded " + offloaded + ", background " + background);
        } else {
            depthFrames = track.setBufferSizeInFrames(shallowFrames);
            Log.i(LOG, "drained: depth " + depthFrames);
        }
        return true;
    }

    private void releaseRetired() {
        if (retired == null) return;
        try {
            retired.release();
        } catch (RuntimeException ignored) {
            // Already released.
        }
        retired = null;
    }

    /** The device buffer's depth as the Debugging section's Output log reads it: what every splice margin is made of. */
    synchronized String depthText() {
        return String.format(java.util.Locale.ROOT, "depth %d frames (shallow %d, %s%s), margin %.3f s",
            depthFrames, shallowFrames, deep() ? "deep" : "foreground", offloaded ? ", offloaded" : "", committedSec());
    }

    /**
     * How long from now until what is mixed now is heard (the shared
     * output's committedSec), 0 with no output open: when a change of the
     * phone's volume must land to meet a gain change made in the mix now
     * (DeviceVolume.raiseFor).
     */
    static double mixLeadSec() {
        AudioOutput output;
        synchronized (AudioOutput.class) {
            output = shared;
        }
        if (output == null) return 0;
        synchronized (output) {
            return output.committedSec();
        }
    }

    /** Frames the device buffer (at its present depth) and one writer block hold beyond a playhead: the least a splice must leave. */
    double committedSec() {
        return ((double) depthFrames + BLOCK_FRAMES) / sampleRate;
    }

    /**
     * When the frame with mixed count `mixedFrame` is (or was) HEARD, on
     * System.nanoTime's clock: from the track's presentation timestamp, which
     * includes what the device and the route (a Bluetooth headset) hold, or,
     * before the track has one, from its playback head, which does not.
     */
    synchronized long heardNanos(long mixedFrame) {
        // Read under the lock, as every reading of the track is: the writer releases and replaces it under it.
        if (trackReleased) return System.nanoTime();
        AudioTimestamp stamp = new AudioTimestamp();
        boolean stamped = track.getTimestamp(stamp);
        long head = head();
        // The stamp's frame has the head's 32 bits, so it is taken as the count nearest the head.
        long stampFrame = extend(head, (int) stamp.framePosition);
        return heardNanos(mixedFrame - trackBase, stamped, stamp.nanoTime, stampFrame, playedNanos, head, System.nanoTime(), sampleRate);
    }

    /**
     * heardNanos's arithmetic, apart from the track so it can be tested. A
     * timestamp is used only when it was taken after the track last began
     * playing: AudioTrack keeps handing back the stamp from before a pause
     * until the device reports a new one, and extrapolated from there every
     * frame after the pause read as heard earlier by the whole pause, so the
     * visuals ran ahead of the sound after every resume.
     */
    static long heardNanos(long trackFrame, boolean stamped, long stampNanos, long stampFrame,
            long playedNanos, long head, long nowNanos, int sampleRate) {
        if (stamped && stampNanos >= playedNanos) {
            return stampNanos + (trackFrame - stampFrame) * 1_000_000_000L / sampleRate;
        }
        return nowNanos + (trackFrame - head) * 1_000_000_000L / sampleRate;
    }

    /** Hear `lane` alone, or (null) every lane again, each from where it stood. */
    synchronized void setSolo(OutputLane lane) {
        solo = lane;
        notifyAll();
    }

    /** A lane leaves; the last one out closes the output. */
    void removeLane(OutputLane lane) {
        boolean last;
        synchronized (AudioOutput.class) {
            synchronized (this) {
                lanes.remove(lane);
                if (solo == lane) solo = null;
                last = lanes.isEmpty();
                if (last) {
                    running = false;
                    notifyAll();
                }
            }
            if (last && shared == this) shared = null;
        }
        if (!last) return;
        writer.interrupt();
        try {
            writer.join(500);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        synchronized (this) {
            track.stop();
            track.release();
            trackReleased = true;
            releaseRetired();
        }
    }

    /**
     * In the background, once the device buffer is full, sleep until it is
     * down to a quarter rather than topping it up a block at a time: a
     * blocking write returns as soon as one block fits, which woke this
     * thread every BLOCK_FRAMES whatever the depth. The wait is computed
     * from the track's own head, and anything that must be heard sooner (a
     * pause, the return to the foreground) notifies.
     */
    private void sleepWhileFull() {
        synchronized (this) {
            if (queuedFrames() < depthFrames - BLOCK_FRAMES) return;
            try {
                while (running && !resyncWanted && !halted && deep()) {
                    long spare = queuedFrames() - (depthFrames / 4);
                    if (spare <= 0) return;
                    // Wake for a marker being heard too, so it is reported on time.
                    long marker = nextMarkerMixed();
                    if (marker >= 0) {
                        long until = marker - heardMixed();
                        if (until <= 0) return;
                        spare = Math.min(spare, until);
                    }
                    wait(Math.max(1, spare * 1000 / sampleRate));
                }
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }
    }

    /** The output closed and its track is gone: a lane still read then (its session closing) has nothing to read. */
    private boolean trackReleased = false;

    /** The current track counts from the next frame mixed: it is new, or was flushed. Called with this locked. */
    private void countFromHere() {
        trackBase = mixedFrames;
        headFrames = 0;
    }

    /**
     * Frames the current track has played. Its own count has 32 bits and
     * wraps after a day (24 h 51 min at 48 kHz) of playing without a flush;
     * read as it is, everything past the wrap looked queued for another day,
     * so the sound stopped. Called with this locked, and far more often than
     * the half wrap `extend` needs (every block mixed reads it).
     */
    private long head() {
        if (!trackReleased) headFrames = extend(headFrames, track.getPlaybackHeadPosition());
        return headFrames;
    }

    /** The count whose low 32 bits are `low32` and which lies nearest `previous`, never below 0. */
    static long extend(long previous, int low32) {
        long near = previous + (low32 - (int) previous);
        return near < 0 ? near + (1L << 32) : near;
    }

    /** The mixed count the track's head has reached. Called with this locked. */
    long heardMixed() {
        return trackBase + head();
    }

    /** The earliest marker a lane waits to hear (OutputLane's `reportAt`), or -1. Called with this locked. */
    private long nextMarkerMixed() {
        long next = -1;
        for (OutputLane lane : lanes) {
            long marker = lane.markerMixed();
            if (marker >= 0 && (next < 0 || marker < next)) next = marker;
        }
        return next;
    }

    /** Add to `due` every lane whose marker the track's head has passed. */
    private void reportHeardMarkers(List<OutputLane> due) {
        synchronized (this) {
            long heard = heardMixed();
            for (OutputLane lane : lanes) {
                long marker = lane.markerMixed();
                if (marker < 0 || marker > heard) continue;
                lane.clearMarker();
                if (!due.contains(lane)) due.add(lane);
            }
        }
    }

    /** Frames handed to the track and not yet played. */
    private long queuedFrames() {
        return (mixedFrames - trackBase) - head();
    }

    private boolean allHolding() {
        for (OutputLane lane : lanes) if (!lane.holding()) return false;
        return true;
    }

    private void run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO);
        float[] mix = new float[BLOCK_FRAMES * 2];
        short[] block = new short[BLOCK_FRAMES * 2];
        List<OutputLane> due = new ArrayList<>();
        // Whether the sound now playing has asked for audio focus: asked once
        // per stretch of audible output, never for a silent (warm, holding)
        // track, so building the output never takes focus from another app.
        boolean focusAsked = false;
        while (true) {
            due.clear();
            synchronized (this) {
                if (!running) return;
                if (halted || allHolding()) {
                    focusAsked = false;
                    boolean wasHalted = halted;
                    if (halted && !haltFlushed) {
                        // What the device still held would be heard on the route the system moved to.
                        haltFlushed = true;
                        resync(false);
                        // Nothing is heard from here: whatever waited for silence has it.
                        for (OutputLane lane : lanes) lane.silencedByHalt();
                        announceHalt();
                    }
                    track.pause();
                    Log.i(LOG, (halted ? "halted" : "all lanes holding") + ": track paused");
                    if (halted) PlaybackLog.add("output: halted, track paused");
                    try {
                        while (running && (halted || allHolding())) wait();
                    } catch (InterruptedException ignored) {
                        return;
                    }
                    Log.i(LOG, "a lane resumed: track plays, resync " + resyncWanted);
                    if (wasHalted) PlaybackLog.add("output: halt lifted, track plays");
                    if (!running) return;
                    // A halt is lifted on a route that may have changed: the opening waits for it to settle.
                    // Lanes resuming from their own pause fade in by themselves.
                    // Every lane held: what the device still held when it paused (the tail of their fade)
                    // is from before the silence and must not be heard now (OutputLane.enter). Flushed
                    // HERE, with the track paused, and not as the lanes fell silent: the device was then
                    // still playing that fade, and cutting it off was heard as a click.
                    if (!wasHalted) resync(false);
                    // Every start opens from silence, the limiter's lookahead emptied (THE SEAM).
                    openSeam(wasHalted ? ROUTE_SETTLE_SEC : 0);
                    // A lifted halt: a lane that was playing renders again from the frame heard, never
                    // replaying what it queued before the halt (OutputLane.enterAfterHalt).
                    if (wasHalted) for (OutputLane lane : lanes) lane.enterAfterHalt();
                    play(track);
                    PlaybackLog.add("output: track play, state " + track.getPlayState() + " (3 = playing), offloaded " + offloaded + ", background " + background);
                    announceHalt();
                }
                if (!focusAsked && !halted && !allHolding()) {
                    focusAsked = true;
                    announceHeard();
                }
                if (retired != null && System.nanoTime() >= retiredUntilNanos) releaseRetired();
                if (interactiveUntilNanos != 0 && System.nanoTime() >= interactiveUntilNanos) {
                    // A press's hold has passed: in the background the buffer deepens again.
                    interactiveUntilNanos = 0;
                    if (background && !deep()) {
                        wantedFrames = Integer.MAX_VALUE;
                    }
                }
                readBackDepth();
                if (resyncWanted) {
                    resync();
                } else if (needsHandover() || (!deep() && depthFrames > shallowFrames)) {
                    if (!drain()) continue;
                } else if (!offloaded && wantedFrames > depthFrames) {
                    depthFrames = track.setBufferSizeInFrames(wantedFrames);
                }
                java.util.Arrays.fill(mix, 0f);
                mixedFrames += BLOCK_FRAMES;
                for (OutputLane lane : lanes) {
                    if (solo != null && lane != solo) continue;
                    if (lane.mixInto(mix, BLOCK_FRAMES)) due.add(lane);
                }
                applySeam(mix, BLOCK_FRAMES);
            }
            float target = duckTarget;
            if (target != 1f || duckGain != 1f) {
                // Glide to the duck's level over about a block, so the change has no click.
                float step = (target - duckGain) / BLOCK_FRAMES;
                for (int frame = 0; frame < BLOCK_FRAMES; frame += 1) {
                    duckGain += step;
                    mix[frame * 2] *= duckGain;
                    mix[frame * 2 + 1] *= duckGain;
                }
                duckGain = target;
            }
            limiter.process(mix, BLOCK_FRAMES);
            for (int index = 0; index < block.length; index += 1) {
                block[index] = (short) Math.max(-32768, Math.min(32767, Math.round(mix[index] * 32768f)));
            }
            int offset = 0;
            long writeFromNanos = System.nanoTime();
            while (offset < block.length) {
                int written = track.write(block, offset, block.length - offset, AudioTrack.WRITE_BLOCKING);
                long blockedMs = (System.nanoTime() - writeFromNanos) / 1_000_000;
                // A write the track held for over a second: it is not consuming (the playback log's question is whether it ever plays).
                if (blockedMs > 1000) PlaybackLog.add("output: a write blocked " + blockedMs + " ms, track state " + track.getPlayState() + ", offloaded " + offloaded);
                if (written < 0) {
                    AudioTrack rebuilt;
                    // Released and replaced in one step: another thread asking when a frame is
                    // heard (heardNanos) reads the track under this lock, and never a released one.
                    synchronized (this) {
                        // The last lane left meanwhile: the output is closing, and nothing would release a new track.
                        if (!running) return;
                        try {
                            track.release();
                        } catch (RuntimeException ignored) {
                            // Already unusable; it is being replaced.
                        }
                        rebuilt = buildTrack();
                        track = rebuilt;
                        // The dropped block's frames never reached a track: the new one starts after them.
                        countFromHere();
                        // Invalidated: most often the route changed under it.
                        openSeam(ROUTE_SETTLE_SEC);
                    }
                    play(rebuilt);
                    // The block is dropped rather than retried into the new
                    // track: positions are time, and it is already late.
                    break;
                }
                offset += written;
            }
            if (deep()) sleepWhileFull();
            reportHeardMarkers(due);
            for (OutputLane lane : due) lane.reportProgress();
        }
    }
}
