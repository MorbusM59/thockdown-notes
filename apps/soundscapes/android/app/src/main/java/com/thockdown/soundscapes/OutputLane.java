package com.thockdown.soundscapes;

/**
 * One source's queue in the app's output (AudioOutput): the soundscape's,
 * or the music's. Each is rendered ahead by its own renderer and has its
 * own volume, fade and pause; the output sums them, limits the sum and
 * plays it.
 *
 * THE QUEUE holds interleaved 16-bit stereo frames at absolute positions,
 * the lane's own (its renderer counts from 0), in a ring of CAPACITY_SEC.
 * `write` puts a block at its position and REPLACES everything queued after
 * that position (that is how a settings change arrives, already crossfaded
 * by the renderer); a part already behind the playhead is dropped. Samples
 * arrive at half scale (HEADROOM), so a mix may exceed full scale before the
 * volume brings it down.
 *
 * THE PLAYHEAD (playheadFrame) is how far the output has taken audio from
 * this lane and handed it to the device, which is as far as a splice can no
 * longer reach. It starts at the lane's first write and moves with the
 * output's clock: what is not queued is played as silence. Every half
 * second (only once the queue is below IDLE_REFILL_BELOW_SEC on a lane that
 * `refillInBursts`, and at a frame its renderer asked for, `reportAt`; every RESPONSIVE_REPORT_FRAMES while the page draws
 * from the renderer, `setResponsive`) the lane calls its listener, which is
 * what lets
 * its renderer render more. The renderer keeps seconds of lead, so a slow
 * report only refills in larger batches; it exists for the screen-off case,
 * where each report wakes the renderer and a round trip to its sandbox.
 *
 * THE VOLUME is the listener's, glided so a change is not heard as a step.
 * A FADE is a second gain, on the fade curve (Fades.level) over a set time, for a schedule's fade in
 * and out of a run (SoundscapeSession): separate from the volume, which is
 * restored on its own.
 *
 * PAUSED, it glides to silence, then holds: its playhead stops, so the
 * queue waits where it is and its renderer, its lead full, waits with it.
 * Resuming carries on from the same frame.
 *
 * UNHEARD, a lane that `holdsUnheard` (the soundscape's) holds the same way:
 * its volume is 0 (its channel switched out, or its slider at the bottom)
 * and the gain has got there, so rendering it on would cost the battery for
 * nothing. It is not paused, only still. Turned up again, it stays held
 * until its renderer has rendered from the playhead with the settings as
 * they are by then (`setVolume`, `armReEntry`), and the volume glides up
 * from the first frame of that. Its fade does not move meanwhile either.
 * The music does not hold: a song goes on at volume 0.
 */
final class OutputLane {
    interface Listener {
        void onProgress();
    }

    /** The lane's renderer, asked to render again from the playhead when the lane enters from silence (`enter`). */
    interface Entrant {
        void reEnter();
    }

    private volatile Entrant entrant = null;

    void setEntrant(Entrant entrant) {
        this.entrant = entrant;
    }

    private static final double CAPACITY_SEC = 12;
    /** About 43 ms at 48 kHz: what the visualizer's spectrum and signals arrive at. */
    private static final int RESPONSIVE_REPORT_FRAMES = 2048;
    /** Half a second: the refill pace while nothing on screen reads the renderer's output. */
    private static final double IDLE_REPORT_SEC = 0.5;
    /**
     * While idle, a report is due only once the queue has run down below
     * this. The renderer fills its whole lead (renderAhead.ts's
     * RENDER_LEAD_SEC, 10 s) on any report, so the lane asks for audio in
     * one burst of about six seconds instead of a sliver every half second,
     * and the CPU (and the sandbox round trips) can sleep in between.
     */
    private static final double IDLE_REFILL_BELOW_SEC = 4;
    /**
     * Beyond IDLE_REFILL_BELOW_SEC, what the device takes in one burst (its
     * depth, AudioOutput's `committedSec`): a deep device buffer refilled
     * from a lane at the bottom of its threshold would take the lane dry
     * mid-burst and play the gap as silence, heard as crackling.
     */
    private long refillBelowFrames() {
        return refillBelowFrames + Math.round(output.committedSec() * sampleRate);
    }
    /** Renderers encode samples at 1/HEADROOM of their value. */
    static final float HEADROOM = 2f;
    /** Below this gain a paused lane is silent enough to hold. */
    private static final float SILENT = 1e-4f;
    private final Fades.Silence silence;
    /** Its resume: a short fade-in. */
    static final double RESUME_SEC = Fades.SHORT_SEC;

    final int sampleRate;
    private final AudioOutput output;
    private final Listener listener;
    private final short[] ring;
    private final int capacity;
    private long playhead = 0;
    /** The playhead minus the output's mixed count, as of the lane's last mixed block: maps a lane frame to the output's count. */
    private long anchor = 0;
    private long end = 0;
    private boolean responsive = false;
    private boolean bursts = false;
    private boolean burstsInForeground = false;
    /** A frame to report at once the playhead reaches it, whatever the pace (`reportAt`), or -1. */
    private long reportFrame = -1;
    private final long refillBelowFrames;
    private boolean started = false;
    private boolean closed = false;
    private int sinceReport = 0;
    private int reportFrames;

    private float volume = 0f;
    /** The transition waiting for the fade to reach silence (fadeOutThen); null for none. */
    private Runnable atSilence = null;
    private static final android.os.Handler MAIN = new android.os.Handler(android.os.Looper.getMainLooper());
    private float volumeTarget = 0f;
    private float volumeStep = 1f;
    private float listenerVolume = 0f;
    /** The fade and the entry from silence (LaneFade). */
    private final LaneFade fade;
    /** The INSTANT fade in frames: how long before running dry the lane fades out (mixInto). */
    private final int starveFrames;
    private boolean paused = false;
    /** See UNHEARD above. */
    private boolean holdsUnheard = false;
    /** Turned up again after holding unheard: held until the renderer's new audio is written, which it is once `returnArmed`. */
    private boolean returning = false;
    private boolean returnArmed = false;
    /** Where the lane was last heard again from: what the ring holds before it is from before the silence, which a rewind must not reach. */
    private long returnedAt = 0;
    /** The largest sample this lane added to the mix since `diagnostics` last read it, at full scale 1. */
    private float peak = 0f;

    OutputLane(AudioOutput output, Listener listener) {
        this.output = output;
        this.listener = listener;
        sampleRate = output.sampleRate;
        fade = new LaneFade(sampleRate);
        silence = new Fades.Silence(sampleRate);
        starveFrames = (int) Math.max(1, Math.round(Fades.INSTANT_SEC * sampleRate));
        capacity = (int) Math.ceil(CAPACITY_SEC * sampleRate);
        ring = new short[capacity * 2];
        reportFrames = idleReportFrames();
        refillBelowFrames = Math.round(IDLE_REFILL_BELOW_SEC * sampleRate);
    }

    private int idleReportFrames() {
        return (int) Math.round(IDLE_REPORT_SEC * sampleRate);
    }

    /**
     * Idle reports only once the queue is below IDLE_REFILL_BELOW_SEC. A
     * renderer that must hear of a moment in between (the music's, when the
     * next song is heard) asks for it with `reportAt`. `inForeground` false
     * keeps the half-second pace while the app is in front, for a lane whose
     * reports also move something on screen (the music's position).
     */
    void refillInBursts(boolean inForeground) {
        synchronized (output) {
            bursts = true;
            burstsInForeground = inForeground;
        }
    }

    /** Hold while the volume is 0 (UNHEARD above). */
    void holdWhileUnheard() {
        synchronized (output) {
            holdsUnheard = true;
        }
    }

    /**
     * Report once `frame` is HEARD (-1: nothing to wait for), besides the
     * usual pace. Heard, not handed to the device: with the screen off the
     * device holds seconds, and the lock screen would name the next song
     * that much early. The output watches the track's head for it
     * (`markerMixed`, AudioOutput's `reportHeardMarkers`).
     */
    void reportAt(long frame) {
        synchronized (output) {
            // A marker already handed over waits to be heard: the renderer
            // has moved past it, so its next ask names a later frame or none.
            // (A stale one, after a skip, costs one extra report.)
            if (markerMixed() >= 0) return;
            reportFrame = frame;
        }
    }

    /** The pending `reportAt` frame on the output's mixed count, once it has been handed over, else -1. Called with the output locked. */
    long markerMixed() {
        return reportFrame >= 0 && started && playhead >= reportFrame ? reportFrame - anchor : -1;
    }

    /** The marker was heard: report it once. Called with the output locked. */
    void clearMarker() {
        reportFrame = -1;
    }

    /** Report at the visualizer's pace (true) or the idle refill pace (false); a change to responsive reports at the next block. */
    void setResponsive(boolean responsive) {
        synchronized (output) {
            int next = responsive ? RESPONSIVE_REPORT_FRAMES : idleReportFrames();
            if (next < reportFrames) sinceReport = Math.max(sinceReport, next);
            reportFrames = next;
            this.responsive = responsive;
        }
    }

    /** Whether something on screen reads this lane's output now (`setResponsive`). */
    boolean isResponsive() {
        synchronized (output) {
            return responsive;
        }
    }

    /** Frames queued past the playhead: what the lane can still play with nothing more written. */
    long queuedFrames() {
        synchronized (output) {
            return Math.max(0, end - playhead);
        }
    }

    /** The frame the track's head has reached: what is being heard, up to the device's own latency. */
    long heardFrame() {
        synchronized (output) {
            return started ? Math.min(playhead, output.heardMixed() + anchor) : playhead;
        }
    }

    /** How far audio has been handed to the device: as far as a splice can no longer reach. */
    long playheadFrame() {
        synchronized (output) {
            return playhead;
        }
    }

    /**
     * When this lane's `frame` is heard, on System.nanoTime's clock: what a
     * report sends beside a frame, so the page times the frame by when it is
     * heard rather than by when the report reached it.
     */
    long heardNanos(long frame) {
        long mapped;
        synchronized (output) {
            mapped = frame - anchor;
        }
        return output.heardNanos(mapped);
    }

    /** What the device holds beyond the playhead: the least a splice must leave. */
    double committedSec() {
        return output.committedSec();
    }

    /** Queue `samples` (interleaved stereo) at `startFrame`, replacing whatever is queued from there on. */
    void write(long startFrame, short[] samples) {
        synchronized (output) {
            int frames = samples.length / 2;
            if (!started) {
                started = true;
                playhead = startFrame;
                end = startFrame;
            }
            int skip = 0;
            if (startFrame < playhead) {
                // A block written after the output passed its start: a splice
                // that missed its margin, its crossfade dropped with the part
                // behind the playhead (renderAhead.ts's DUE_LEAD_SEC).
                PlaybackLog.add(String.format(java.util.Locale.ROOT, "lane write landed %.1f ms behind the playhead",
                    (playhead - startFrame) * 1000.0 / sampleRate));
                skip = (int) Math.min(frames, playhead - startFrame);
                if (skip >= frames) return;
            }
            long from = startFrame + skip;
            if (returnArmed) {
                // Heard again from this frame: nothing was mixed since the hold, so the playhead moves to it unheard.
                returning = false;
                returnArmed = false;
                playhead = from;
                returnedAt = from;
                end = from;
                anchor = playhead - output.mixedFrames;
            }
            fade.written(from);
            // A gap before this block (never expected) plays as silence.
            for (long frame = end; frame < from; frame += 1) {
                int slot = (int) (frame % capacity) * 2;
                ring[slot] = 0;
                ring[slot + 1] = 0;
            }
            for (int index = skip; index < frames; index += 1) {
                int slot = (int) ((startFrame + index) % capacity) * 2;
                ring[slot] = samples[index * 2];
                ring[slot + 1] = samples[(index * 2) + 1];
            }
            end = startFrame + frames;
            output.notifyAll();
        }
    }

    /**
     * The output dropped what it had handed to the device past mixed count
     * `mixedFrame` (AudioOutput's resync): move the playhead back to the
     * frame heard there, so the dropped audio is played again rather than
     * skipped. Never further back than the ring still holds, or than where
     * the lane was turned up again after holding unheard.
     */
    void rewindTo(long mixedFrame) {
        if (!started) return;
        long heard = Math.max(mixedFrame + anchor, Math.max(end - capacity, returnedAt));
        if (heard < playhead) playhead = heard;
        anchor = playhead - mixedFrame;
    }

    /**
     * PAUSE AND EMPTY: pause with the pause's fade, then drop everything
     * queued once the fade is through, so a later play cannot hear any of
     * it. For music whose song left the pool: what was rendered ahead of
     * the playhead is that song, and resuming the lane played it again.
     */
    private boolean emptyOnHold = false;

    void pauseAndEmpty() {
        synchronized (output) {
            pause();
            emptyOnHold = true;
        }
    }

    /** Drop everything queued past the playhead: it plays as silence until new audio is written. */
    void discardQueued() {
        synchronized (output) {
            if (started) end = Math.min(end, playhead);
        }
    }

    /** The listener's volume: glide to `target` with time constant `timeConstantSec` (once resumed, if paused). */
    void setVolume(float target, double timeConstantSec) {
        Entrant asked = null;
        synchronized (output) {
            if (target > 0f && !paused && !returning && unheard()) {
                // Nothing queued before the silence is heard after it (see `enter`).
                returning = true;
                end = Math.min(end, playhead);
                asked = entrant;
            }
            listenerVolume = target;
            if (!paused) glideTo(target, timeConstantSec);
        }
        if (asked != null) asked.reEnter();
    }

    /** The renderer applied a change (a cut, a restart): if the lane is held silent for it, its next write is where the fade rises. */
    void armEntry() {
        synchronized (output) {
            fade.armEntry();
        }
    }

    /** The renderer renders again from the playhead, as asked (`Entrant.reEnter`): its next write is where the lane is heard again. */
    void armReEntry() {
        synchronized (output) {
            fade.armEntry();
            if (returning) returnArmed = true;
        }
    }

    /** Whether anything of the lane is heard now: playing at a fade above silence, or still fading out. Nothing is while it holds or the output is halted. */
    boolean audibleNow() {
        synchronized (output) {
            return started && !paused && !holding() && !output.haltedNow() && fade.audible(SILENT);
        }
    }

    /**
     * THE FIRST HALF OF A TRANSITION while something is heard: fade out over
     * `seconds` from where the fade is, and once the gain the listener hears
     * has reached zero, post `then` to the main thread, where the session
     * makes every change at once (content, volume, soundstage) and lets the
     * new audio rise from its own first frame (holdSilent). A change made
     * while audio is heard lands at three moments (a volume glides at once,
     * a soundstage splices the old audio, a cut lands later) and each is
     * heard; made in silence none is. A later call replaces a `then` still
     * waiting (the fade carries on from where it is, so the latest change
     * wins), and setFade, fadeFrom and holdSilent abandon it. While the
     * output is halted nothing is heard and no fade moves: the silence is
     * already there.
     */
    void fadeOutThen(double seconds, Runnable then) {
        synchronized (output) {
            fade.set(0f, seconds);
            atSilence = then;
            if (output.haltedNow()) postAtSilence();
        }
    }

    /**
     * The output halted (its writer, the output locked): a transition waiting
     * for its fade-out to end is made now. Left waiting it was dropped when
     * the halt was lifted, so a soundscape picked just before the headphones
     * came out was never played, and the old one was heard under its name.
     */
    void silencedByHalt() {
        postAtSilence();
        DeviceVolume.laneSilent();
    }

    /** Posts the transition waiting for silence (fadeOutThen), if any. Under the output's lock. */
    private void postAtSilence() {
        if (atSilence == null) return;
        MAIN.post(atSilence);
        atSilence = null;
    }

    /** Heard and on its way to silence: a fade-out, a pause or a volume going to zero under way. Under the output's lock. */
    boolean fadingOut() {
        if (!started || holding()) return false;
        return fade.fadingOut(SILENT) || (volumeTarget <= 0f && volume > SILENT);
    }

    /** Move the fade gain to `target` (0..1) over `seconds` on the fade curve, from where it is. */
    void setFade(float target, double seconds) {
        synchronized (output) {
            atSilence = null;
            fade.set(target, seconds);
        }
    }

    /**
     * Set the fade gain to `from` at the next block, then move it to `to`
     * over `seconds`. One call, because "jump to silence, then ramp up" as
     * two calls arrives as one: the writer only ever saw the second.
     */
    void fadeFrom(float from, float to, double seconds) {
        synchronized (output) {
            atSilence = null;
            fade.from(from, to, seconds);
        }
    }

    /** The rising side of a crossfade: from silence at the next block to full over `seconds` (Fades.crossfadeIn). */
    void crossfadeIn(double seconds) {
        synchronized (output) {
            atSilence = null;
            fade.crossfadeIn(seconds);
        }
    }

    boolean isPaused() {
        synchronized (output) {
            return paused;
        }
    }

    /** Fade out and hold the playhead where it is. Playing again is `enter`. */
    void pause() {
        synchronized (output) {
            if (paused) return;
            paused = true;
            // It must be heard now, not after what the device holds.
            output.heardNow();
            fadeToSilence();
            if (output.haltedNow()) {
                // Nothing is heard: silent already, rather than faded out once the halt is lifted.
                silence.cancel();
                volume = 0f;
            }
            output.notifyAll();
        }
    }

    /**
     * ENTER FROM SILENCE: THE ONE WAY A LANE IS HEARD AGAIN after silence (a
     * resume, a pick or a scheduled run from a pause, an audition, a lifted
     * halt), for every renderer and every reason. Nothing queued before the
     * silence is ever heard after it: the queue past the playhead is dropped,
     * the fade is held at zero, the lane plays on, and the new audio rises
     * over `seconds` from the first frame its renderer writes after the
     * change (armEntry). The change is `change` when the caller has one (a
     * cut, a restart), or else the renderer renders the same stream again
     * from the playhead with the settings as they are now (Entrant.reEnter),
     * so a plain resume carries on at the frame it stopped at.
     *
     * The other ways in this replaced each replayed a buffer from before the
     * silence: a resume played the queue rendered before the pause (and a
     * setting changed meanwhile only from a splice a margin in), a fade-in
     * ran over it, and a lifted halt rewound and replayed it.
     */
    void enter(double seconds, Runnable change) {
        float target;
        synchronized (output) {
            target = listenerVolume;
        }
        enter(target, seconds, change);
    }

    /**
     * `enter` at the listener's volume `target`, set with it: set before it, on a
     * lane holding unheard, the volume would ask for what played before.
     */
    void enter(float target, double seconds, Runnable change) {
        Entrant asked;
        synchronized (output) {
            listenerVolume = target;
            returning = false;
            returnArmed = false;
            atSilence = null;
            emptyOnHold = false;
            if (started) end = Math.min(end, playhead);
            fade.holdSilent(seconds);
            paused = false;
            // The fade holds it silent, so the volume needs no glide of its own.
            silence.cancel();
            volume = listenerVolume;
            volumeTarget = listenerVolume;
            output.heardNow();
            output.notifyAll();
            asked = change == null ? entrant : null;
        }
        if (change != null) change.run();
        else if (asked != null) asked.reEnter();
    }

    /**
     * A halt was lifted (AudioOutput's writer, this output locked): a lane
     * that was playing enters from silence again (`enter`), its renderer
     * asked from the main thread since this runs under the output's lock.
     * A paused lane enters when it is played, one unheard when it is turned up.
     */
    void enterAfterHalt() {
        if (!started || paused || holding()) return;
        end = Math.min(end, playhead);
        fade.holdSilent(RESUME_SEC);
        Entrant asked = entrant;
        if (asked != null) MAIN.post(asked::reEnter);
    }

    /** Be heard alone (true), every other lane holding where it is, or with the others again (false). */
    void setSolo(boolean alone) {
        output.setSolo(alone ? this : null);
    }

    /** Leave the output; the output closes once no lane is left. */
    void close() {
        synchronized (output) {
            if (closed) return;
            closed = true;
        }
        output.removeLane(this);
        DeviceVolume.laneSilent();
    }

    /** The channel switched out: silent over the instant fade, then held (UNHEARD above) though not paused. */
    void muteChannel() {
        synchronized (output) {
            listenerVolume = 0f;
            if (!paused) fadeToSilence();
        }
    }

    private void fadeToSilence() {
        volumeTarget = 0f;
        silence.start(volume);
    }

    private void glideTo(float target, double timeConstantSec) {
        silence.cancel();
        volumeStep = (float) (1 - Math.exp(-1 / (Math.max(0.001, timeConstantSec) * sampleRate)));
        volumeTarget = target;
    }

    /** Paused and faded out, or unheard: contributes nothing and its playhead stands still. Under the output's lock. */
    boolean holding() {
        return (paused && (!started || gainSilent())) || returning || unheard();
    }

    private boolean gainSilent() {
        return !silence.active() && Math.abs(volume) < SILENT;
    }

    /**
     * At volume 0, on a lane that holds for it. Not before a transition
     * waiting for silence (`fadeOutThen`) or an entry (`enter`) is through:
     * both are done by blocks being mixed. Under the output's lock.
     */
    private boolean unheard() {
        return holdsUnheard && started && listenerVolume <= 0f && gainSilent() && atSilence == null && !fade.held();
    }

    /**
     * Add the lane's next `frames` (at its gains, back to full scale) into
     * `mix`, interleaved stereo, and move the playhead past them. Under the
     * output's lock. Returns whether a progress report is due.
     */
    boolean mixInto(float[] mix, int frames) {
        if (holding()) {
            DeviceVolume.laneSilent();
            // Nothing of a holding lane is heard: a transition waiting for silence has it.
            postAtSilence();
            if (emptyOnHold) {
                emptyOnHold = false;
                end = Math.min(end, playhead);
            }
            return false;
        }
        fade.beginBlock();
        int available = started ? (int) Math.max(0, Math.min(frames, end - playhead)) : 0;
        // The gains move only once audio has arrived: a renderer takes a
        // moment to start, and a fade-in run over that silence would be over
        // before the first sample, which then starts at full level.
        boolean ramp = started;
        // RUNNING DRY: the renderer keeps seconds ahead, so a queue this short is a stall. Its
        // last INSTANT fade's worth fades to nothing instead of stopping mid-waveform (a crack),
        // and the lane rises from its next written frame (an entry, below).
        boolean dry = started && !fade.held() && end - playhead < frames + starveFrames;
        for (int index = 0; index < frames; index += 1) {
            if (ramp) volume = silence.active() ? silence.next() : volume + (volumeTarget - volume) * volumeStep;
            float faded = fade.at(playhead + index, ramp);
            if (index >= available) continue;
            if (dry) faded *= Math.min(1f, (float) (end - (playhead + index)) / starveFrames);
            float gain = volume * faded * HEADROOM / 32768f;
            int slot = (int) ((playhead + index) % capacity) * 2;
            float left = ring[slot] * gain;
            float right = ring[slot + 1] * gain;
            mix[index * 2] += left;
            mix[(index * 2) + 1] += right;
            peak = Math.max(peak, Math.max(Math.abs(left), Math.abs(right)));
        }
        if (dry && end - playhead <= frames) {
            // Ran out: silent until audio arrives again, then risen from its first frame.
            fade.holdSilent(Fades.INSTANT_SEC);
            fade.armEntry();
            PlaybackLog.add("lane ran dry at frame " + end);
        }
        if (fade.value() <= 0f || volume < SILENT) DeviceVolume.laneSilent();
        // A lane not started yet has nothing heard either, whatever its fade.
        if (fade.value() <= 0f || !started) postAtSilence();
        if (!started) return false;
        // Silence still moves the playhead: positions are time.
        playhead += frames;
        anchor = playhead - output.mixedFrames;
        sinceReport += frames;
        if (sinceReport < reportFrames) return false;
        if (bursts && !responsive && (burstsInForeground || AudioOutput.inBackground()) && end - playhead >= refillBelowFrames()) return false;
        sinceReport = 0;
        return true;
    }

    /** The loudest sample mixed since the last call (CleanEntryTest); resets it. */
    float takePeak() {
        synchronized (output) {
            float taken = peak;
            peak = 0f;
            return taken;
        }
    }

    /** The lane's state for the app's Debugging section; resets the peak. */
    String diagnostics() {
        synchronized (output) {
            String text = String.format(java.util.Locale.ROOT,
                "started %b, paused %b, volume %.3f (target %.3f, listener %.3f), fade %.3f, playhead %d, queued %d frames, peak %.4f",
                started, paused, volume, volumeTarget, listenerVolume, fade.value(), playhead, end - playhead, peak);
            peak = 0f;
            return text + "; " + output.depthText();
        }
    }

    /** Called by the output, outside its lock, when `mixInto` said a report is due. */
    void reportProgress() {
        listener.onProgress();
    }
}
