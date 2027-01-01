package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import android.util.Base64;
import androidx.javascriptengine.JavaScriptIsolate;
import java.util.concurrent.ConcurrentLinkedQueue;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Renders the music in the app's own process, ahead of playback, into its
 * lane of the app's output (OutputLane, AudioOutput), as SoundscapeRenderer
 * does the soundscape: the shared renderer (apps/soundscapes/src/musicSandbox.ts,
 * built into assets/music-renderer.js) in a JavaScriptSandbox isolate, on a
 * thread that waits for something to do rather than polling.
 *
 * It also DECODES (SongStream: the platform's SongDecoder, or FallbackSongDecoder for a format the phone cannot read): the songs, one after another, are handed to
 * the isolate as they are needed, kept DECODE_AHEAD_SEC ahead of the
 * output's playhead, which is more than the renderer's lead, so the renderer
 * never waits on the decoder in ordinary play. When a song is decoded to its
 * end the next is picked IN THE ISOLATE, from the library the page keeps
 * (apps/soundscapes/src/musicLibrary.ts: the page's catalog, given here by
 * `setCatalog`, and the rotation, which only this renderer moves and the
 * listener stores, `onRotation`), by the desktop's own rules
 * (packages/visualizer/shared/musicPool.ts). When the pool has nothing, the
 * stream ends and the renderer plays out the room's tail.
 *
 * EVERY CHANGE of what plays (a skip, a seek, a pick, a new song set) goes
 * through cutTo, which cuts the stream at a splice a margin past the playhead
 * (MusicSettings.cut): the old song is heard up to it, then the new audio,
 * across the renderer's short crossfade.
 *
 * What is heard at the playhead (the song and the time in it) is reported to
 * the listener as it changes, for the page, the notification and the
 * visualizer; and, while the visualizer asks for it (`setSpectrum`), the
 * spectrum of what is rendered, computed by the renderer
 * (packages/visualizer/visualizer/spectrumFrames.ts), stamped with output
 * frames.
 */
final class MusicRenderer {
    interface Listener {
        /** What is heard now: a song and how far into it, in seconds (null for nothing), at output frame `frame`, the frame the device is playing (reportedFrame), never the playhead. */
        void onHeard(Integer songId, double seconds, long frame);

        /** Spectrum frames for the visualizer, while it is on (`setSpectrum`): musicSandbox.ts's batches, as a JSON array. */
        void onSpectrum(String batchesJson);

        /** The rotation moved (a song played or was chosen): store it, to give back as `rotationJson` next time. */
        void onRotation(String rotationJson);

        /** The pool in queue order changed: musicSandbox.ts's musicQueueJson, from the song playing. */
        void onQueue(String queueJson);

        /** A catalog edit made here (`editCatalog`) produced this catalog: store it and tell the page. */
        void onCatalogEdited(String catalogJson);

        /** The renderer stopped, saying why. `unopenedSong`: the song the listener picked, when that is what could not be opened; null otherwise. */
        void onFailure(String message, Integer unopenedSong);

        /**
         * The pool has no song left: the renderer has purged the song and
         * waits for one. PLAY GOES OFF (Joe 2026-11-29): the session pauses
         * and empties the lane, and a refill never starts playback by itself;
         * the refill's first pick is only cued, silent, for the next play.
         */
        void onPoolEmptied();

        /**
         * A song ran out with the pool empty (a filter nothing matches): its
         * tail has played, and the music pauses with `songId` kept as the
         * song, which the next play starts again from its beginning.
         */
        void onRanOut(int songId);

        /**
         * The FILE's own tags for a song that began decoding (title, artist,
         * album, durationSec; any may be missing). The catalog's copy of them
         * is filled in by the page lazily, so a song added a moment ago has
         * none yet; the media session reads these for what it lacks.
         * `cover` is the file's embedded picture scaled to at most COVER_PX,
         * or null when it has none (the session then shows the logo).
         */
        void onFileTags(int songId, JSONObject tags, android.graphics.Bitmap cover);
    }

    static final class Song {
        final int id;
        final Uri uri;

        Song(int id, Uri uri) {
            this.id = id;
            this.uri = uri;
        }
    }

    private static final int MAX_CHUNKS_PER_STEP = 12;
    /**
     * THE PACED REFILL. While the visualizer reads this renderer (the lane is
     * responsive), once the lane holds more than the device's own buffer plus
     * PACE_FLOOR_SEC, the loop works at most PACE_DUTY of the time: after each
     * pass it waits as long again as the pass took (the sandbox's share
     * included, since the pass waits on it). Filling the whole lead flat out
     * after a song change took the CPU from the WebView for well over a second
     * and the visualizer stalled for 300-600 ms frames (the Frames log,
     * 2026-12-06). Below the floor, and whenever nothing on screen reads the
     * output (screen off: one burst and sleep is the cheaper shape), it runs
     * flat out as before, so a song is heard no later than it was.
     */
    private static final double PACE_FLOOR_SEC = 1;
    private static final double PACE_DUTY = 0.5;
    private static final double SPLICE_SLACK_SEC = 0.05;
    /** More than the renderer's lead (renderAhead.ts's RENDER_LEAD_SEC, 10 s). */
    private static final double DECODE_AHEAD_SEC = 14;
    /** How much decoded audio is handed to the sandbox at once (decodeBatch). */
    private static final double DECODE_BATCH_SEC = 0.5;
    /**
     * The FIRST batch of a song is a READY CHUNK: what the output commits
     * ahead of its playhead plus the splice's slack (the margin the cut lands
     * at) and one refill, decoded BEFORE the cut. A first batch of 0.1 s
     * against a 0.107 s margin ran the lane dry right after every cut, which
     * stopped the waveform mid-cycle: a click at the start of a song, its
     * sound depending on the song. Batch size moves no timestamp: the song is
     * cued at its offset (musicSong) and its samples follow in order
     * whatever the batches; the cut only lands as much later as the decode
     * takes, the old song playing on meanwhile.
     */
    private double firstBatchSec() {
        return output.committedSec() + SPLICE_SLACK_SEC + DECODE_BATCH_SEC;
    }
    /** Empty dequeues in a row (each waits up to SongDecoder's TIMEOUT_US) before a batch goes with what it has. */
    private static final int MAX_IDLE_DEQUEUES = 5;

    private final Context context;
    private final OutputLane output;
    private final String rotationJson;
    private final Listener listener;
    private final Thread thread;
    private final Object signal = new Object();
    /** Commands not yet applied, in order: each runs on the renderer's thread with the isolate. */
    private final ConcurrentLinkedQueue<Command> pending = new ConcurrentLinkedQueue<>();
    /** Steps (skip, jump, choose) posted and not yet run: setStage's first start leaves the song to them. */
    private final java.util.concurrent.atomic.AtomicInteger stepsWaiting = new java.util.concurrent.atomic.AtomicInteger();
    private volatile boolean running = true;
    private boolean woken = false;

    // The renderer's thread only.
    private JavaScriptIsolate isolate;
    private String stage = null;
    private SongStream decoder = null;
    private Song decoding = null;
    /** Every song started, by id: a seek goes back into the one heard, which the decoder may already have left. */
    private final java.util.Map<Integer, Uri> uris = new java.util.HashMap<>();
    /** The decoder has produced audio for the current song yet: its cue is placed then, at the rate it reports. */
    private boolean cued = false;
    private long cueOffsetFrames = 0;
    private boolean ended = false;
    private Integer heardId = null;
    private long heardSecond = -1;
    /**
     * The song a step (skip, jump, choose) last started, until it is heard:
     * rendering runs seconds ahead of the ear, so a second press soon after
     * a first steps on from the song it started rather than from the one
     * still heard, which would start the same song again.
     */
    private Integer steppedId = null;

    /**
     * START TRACE: one logcat line (tag ThockdownMusicStart) per step of a
     * renderer's start, in milliseconds since the renderer was made, up to
     * the first song heard. A diagnostic for the delay before the first song
     * of a fresh start; about ten lines a start and none after it.
     */
    /*
     * THE START TRACE (`adb logcat -s ThockdownMusicStart`): the milestones of
     * the renderer's first start, and of every step (a next, a previous, a
     * choice, a skip) from the moment it was asked for until its song is
     * heard, each in ms since the start or the ask. One line per milestone,
     * never per block.
     */
    private volatile long traceFromNanos = System.nanoTime();
    private volatile String traceLabel = "start";
    private volatile boolean startTraced = false;
    private volatile boolean wroteTraced = false;
    private volatile boolean appendTraced = false;
    /** Render steps traced since a step's cut (stepTo), so the time from the cut to the first chunk is accounted for. */
    private int stepsTraced = STEPS_TRACED;
    private static final int STEPS_TRACED = 12;

    private void trace(String step) {
        if (startTraced) return;
        String line = traceLabel + ": " + ((System.nanoTime() - traceFromNanos) / 1_000_000) + " ms " + step;
        android.util.Log.i("ThockdownMusicStart", line);
        PlaybackLog.add(line);
    }

    /** A step was asked for (on the caller's thread, before it waits in `pending`): trace it until its song is heard. */
    private void traceStep(String label) {
        traceFromNanos = System.nanoTime();
        traceLabel = label;
        wroteTraced = false;
        appendTraced = false;
        startTraced = false;
        trace("asked");
    }

    private interface Command {
        void run() throws Exception;
    }

    /** A new soundstage (setStage): one followed directly by another is superseded before it is heard. */
    private interface StageCommand extends Command {}

    MusicRenderer(Context context, OutputLane output, String catalogJson, String rotationJson, Listener listener) {
        this.context = context.getApplicationContext();
        this.output = output;
        this.rotationJson = rotationJson;
        setCatalog(catalogJson);
        this.listener = listener;
        thread = new Thread(this::run, "MusicRenderer");
        thread.start();
    }

    /** The page's catalog (musicLibrary.ts's MusicCatalog as JSON), whenever it changes. */
    void setCatalog(String catalogJson) {
        post(() -> {
            isolate.evaluateJavaScriptAsync("musicCatalog(" + JSONObject.quote(catalogJson) + ")").get();
            queued();
            followPool();
        });
    }

    /** A change to the catalog given last (musicLibrary.ts's CatalogChange as JSON). */
    void changeCatalog(String changeJson) {
        post(() -> {
            isolate.evaluateJavaScriptAsync("musicCatalogChange(" + JSONObject.quote(changeJson) + ")").get();
            queued();
            followPool();
        });
    }

    /**
     * Which songs play (musicSandbox.ts's musicSelect, null to leave them)
     * and the soundstage (null to leave it), changed away from the page AS ONE
     * CHANGE: a song the new pool does not hold is left for its next pick,
     * which is heard in the new stage, in one splice; only when the song stays
     * is the stage spliced by itself. Without `follow`, startHome is the next
     * command and does the same with its own pick.
     */
    void recall(String selectionJson, String stageJson, boolean follow) {
        long askedNanos = System.nanoTime();
        if (selectionJson != null) traceStep("preset");
        post(() -> {
            if (selectionJson != null) {
                trace("command runs");
                isolate.evaluateJavaScriptAsync("musicSelect(" + JSONObject.quote(selectionJson) + ")").get();
                queued();
                trace("songs selected");
            }
            if (stage != null && stageJson != null && !stageJson.equals(stage)) {
                stage = stageJson;
                stageUnheard = true;
            }
            if (follow) {
                if (selectionJson != null) followPool();
                hearStage();
            }
            PlaybackLog.add("recall: " + ((System.nanoTime() - askedNanos) / 1_000_000) + " ms, songs " + (selectionJson != null) + ", stage " + (stageJson != null));
        });
    }

    /** `stage` was replaced by a recall and no configuration has carried it yet (hearStage). */
    private boolean stageUnheard = false;

    /** Splice in a recalled stage, unless a cut has carried it already. */
    private void hearStage() throws Exception {
        if (!stageUnheard) return;
        settle();
        configure(false);
    }

    /**
     * A change to the listener's choice made away from the page (musicSandbox.ts's
     * musicEditCatalog: `{ "set": id }` or `{ "filter": query }`), by the page's own rules.
     */
    void editCatalog(String editJson) {
        post(() -> {
            listener.onCatalogEdited(isolate.evaluateJavaScriptAsync("musicEditCatalog(" + JSONObject.quote(editJson) + ")").get());
            queued();
            followPool();
        });
    }

    /**
     * THE POOL IS WHAT PLAYS, at once: after the pool changed (a set, the
     * filter, a song added or removed), while the music plays, a song the
     * pool no longer holds is left for the pool's next pick, and a pool
     * refilled after poolEmptied only cues its first pick for the next play.
     * Paused, a song the pool still holds stays: play resumes it; one it no
     * longer holds is purged. AN EMPTY POOL changes nothing: the song plays
     * to its end and the music pauses there with it kept (ranOutPlayed).
     */
    private void followPool() throws Exception {
        if (stage == null) return;
        boolean any = "true".equals(isolate.evaluateJavaScriptAsync("musicPoolHolds(-1)").get());
        if (waitingForPool) {
            if (!any) return;
            // Cued while the lane is paused and silent, ready for the next
            // play; a refill never starts playback by itself.
            cutTo(next(null), 0);
            return;
        }
        // AN EMPTY POOL NEVER TAKES THE SONG AWAY (Joe, 2026-12-17): a filter
        // nothing matches leaves the song playing to its end, where the music
        // pauses with it kept (ranOutPlayed); paused, it stays the song.
        if (!any) return;
        if (output.isPaused()) {
            // A paused song the pool no longer holds is purged as an empty
            // pool's is, so play picks from the pool rather than resuming it.
            Integer paused = current();
            if (paused != null && !"true".equals(isolate.evaluateJavaScriptAsync("musicPoolHolds(" + paused + ")").get())) poolEmptied();
            return;
        }
        if (decoder == null) {
            // A song running out plays its tail; ranOutPlayed moves on to the refilled pool at its end.
            if (ranOut != null) return;
            cutTo(next(heardId), 0);
            return;
        }
        Integer playing = current();
        if (playing == null || "true".equals(isolate.evaluateJavaScriptAsync("musicPoolHolds(" + playing + ")").get())) return;
        stepTo(next(playing));
    }

    /**
     * THE POOL IS EMPTY: a true empty state. The decoder is closed and the
     * sandbox's stream cleared (musicClear), so nothing rendered of the last
     * song can be heard or named again: a step after this reported that song
     * heard once more from the stream, and the screen showed it come back.
     * The session pauses the lane and empties it (onPoolEmptied): play is
     * off, and the pool's next pick is cued for the next play once it has a song.
     */
    private void poolEmptied() throws Exception {
        waitingForPool = true;
        closeDecoder();
        synchronized (preparedLock) {
            dropPrepared();
        }
        decoding = null;
        steppedId = null;
        cued = false;
        ended = false;
        isolate.evaluateJavaScriptAsync("musicClear()").get();
        if (stage != null) configure(false);
        heardId = null;
        heardSecond = -1;
        listener.onHeard(null, 0, reportedFrame(output));
        listener.onPoolEmptied();
    }

    /** The song whose end found the pool empty, while its tail plays (handOver); cleared by any start (cutTo). */
    private Song ranOut = null;
    /** The song that ran out, kept for the next play to start again (resume); cleared by any start (cutTo). */
    private Song resumeSong = null;

    /**
     * The tail of a song that ran out has played (the stream holds nothing
     * past what is heard). A pool refilled meanwhile carries on with its
     * pick; still empty, the music pauses with the song kept (onRanOut).
     */
    private void ranOutPlayed() throws Exception {
        Song song = ranOut;
        ranOut = null;
        if ("true".equals(isolate.evaluateJavaScriptAsync("musicPoolHolds(-1)").get())) {
            cutTo(next(null), 0);
            return;
        }
        resumeSong = song;
        listener.onRanOut(song.id);
    }

    /**
     * The renderer holds no song (poolEmptied), so the pool's next change cues
     * one. Cleared where a song starts (startSong), whatever started it: left
     * standing over a song that play or a tap had started since, it made the
     * next change of the pool, a filter removed, replace that song.
     */
    private boolean waitingForPool = false;


    /**
     * The song set the schedule plays (null for none: the catalog's own
     * sets); `skip` moves on to it at once rather than at the song's end.
     */
    void setPoolSet(Integer setId, boolean skip) {
        if (skip) traceStep("schedule set " + setId);
        post(() -> {
            isolate.evaluateJavaScriptAsync("musicPoolSet(" + (setId == null ? -1 : setId) + ")").get();
            queued();
            if (!skip || stage == null) return;
            cutTo(next(heardId), 0);
        });
    }

    /** The soundstage (MusicStage as JSON); the first one starts playback with the pool's first pick. */
    void setStage(String stageJson) {
        post((StageCommand) () -> {
            if (stageJson.equals(stage)) return;
            // A soundstage carries every setting, so a slider dragged faster
            // than the renderer applies changes splices the latest only.
            if (pending.peek() instanceof StageCommand) return;
            boolean first = stage == null;
            stage = stageJson;
            settle();
            configure(false);
            trace("stage configured");
            // A step already asked for (a song chosen, next, skip) picks the first
            // song itself: starting the pool's own pick first opened a file that
            // was closed again at once, a few hundred milliseconds on a cold start.
            if (first && stepsWaiting.get() == 0) startFirst();
        });
    }

    /**
     * The song the first stage starts with, in place of the pool's own pick
     * (cueFirst): set on the caller's thread before the stage is sent, so the
     * stage's command finds it whatever the order the two threads run in.
     */
    private volatile Integer firstSongId = null;
    private volatile double firstSeconds = 0;

    /**
     * Start with `songId` from `seconds` (music a long pause released, played
     * on where it was): it goes to the queue's head as a song chosen does; a
     * song the pool no longer holds leaves the pool's own pick. Call before
     * the first setStage.
     */
    void cueFirst(int songId, double seconds) {
        firstChosen = false;
        firstSeconds = seconds;
        firstSongId = songId;
    }

    /** Start with `songId`, chosen from a list, from its start: played as a choice is (`choose`, with its `picked`), pooled or not. */
    void cueChosen(int songId, boolean picked) {
        firstChosen = true;
        firstPicked = picked;
        firstSeconds = 0;
        firstSongId = songId;
    }

    private volatile boolean firstChosen = false;
    private volatile boolean firstPicked = false;

    private Command firstHome;

    void startHome(boolean randomStart, Runnable empty) {
        post(() -> {
            boolean first = stage == null;
            Command pick = () -> {
                Integer id = first ? firstSongId : current();
                String choice = isolate.evaluateJavaScriptAsync("musicHomePick(" + id + "," + randomStart + ")").get();
                if ("keep".equals(choice)) {
                    if (first) startFirst();
                    else if (decoding == null) cutTo(resumeSong != null ? resumeSong : next(heardId), 0);
                    return;
                }
                firstSongId = null;
                if ("empty".equals(choice)) {
                    poolEmptied();
                    empty.run();
                    return;
                }
                Song song;
                if ("next".equals(choice)) song = next(null);
                else {
                    song = songFrom(isolate.evaluateJavaScriptAsync("musicChoose(" + Integer.parseInt(choice) + ", -1)").get());
                    rotated();
                }
                if (first) startSong(song, 0);
                else stepTo(song);
            };
            if (first) firstHome = pick;
            else {
                pick.run();
                hearStage();
            }
        });
    }

    private void startFirst() throws Exception {
        if (firstHome != null) {
            Command pick = firstHome;
            firstHome = null;
            pick.run();
            return;
        }
        Integer cued = firstSongId;
        firstSongId = null;
        if (cued != null && firstChosen) {
            Song song = songFrom(isolate.evaluateJavaScriptAsync("musicChoose(" + cued + ", -1)").get());
            rotated();
            if (song != null) {
                startSong(song, 0, true, firstPicked);
                return;
            }
        }
        if (cued != null && "true".equals(isolate.evaluateJavaScriptAsync("musicPoolHolds(" + cued + ")").get())) {
            Song song = songFrom(isolate.evaluateJavaScriptAsync("musicChoose(" + cued + ", -1)").get());
            rotated();
            if (song != null) {
                startSong(song, firstSeconds);
                return;
            }
        }
        startSong(next(null), 0);
    }

    /**
     * Play was pressed while a renderer exists: if its stream has ended (the
     * last song ran out with nothing after it), the pool's next pick starts,
     * or the music stops saying why; otherwise nothing changes.
     */
    void resume() {
        post(() -> {
            if (stage == null || decoding != null) return;
            Song again = resumeSong;
            cutTo(again != null ? again : next(heardId), 0);
        });
    }

    /**
     * ENTER FROM SILENCE (OutputLane.enter): the lane dropped its queue past
     * the playhead, so the stream is rendered again from there with the
     * settings as they are now (RenderAheadEngine.enter), and the lane rises
     * from the first frame written. The position does not move.
     */
    void reEnter() {
        post(() -> {
            if (stage == null) return;
            // Entering renders afresh: in the stage a recall just before it chose.
            hearStage();
            settle();
            isolate.evaluateJavaScriptAsync("musicEnter()").get();
            output.armEntry();
        });
    }

    /** The visualizer's spectrum in `bands` log bands, or none (0). */
    void setSpectrum(int bands) {
        post(() -> {
            if (stage != null) settle();
            isolate.evaluateJavaScriptAsync("musicSpectrum(" + bands + ")").get();
        });
    }

    /** Leave the song playing for the pool's next pick. */
    void skip() {
        traceStep("skip");
        stepsWaiting.incrementAndGet();
        post(() -> {
            stepsWaiting.decrementAndGet();
            if (stage == null) return;
            trace("command runs");
            stepTo(next(current()));
        });
    }

    /** PREVIOUS (-1), through the history of what played, or NEXT (1) from the song playing (musicPool.ts), now. */
    void jump(int direction, String grouping) {
        traceStep(direction > 0 ? "next" : "previous");
        stepsWaiting.incrementAndGet();
        post(() -> {
            stepsWaiting.decrementAndGet();
            if (stage == null) return;
            trace("command runs");
            Integer from = current();
            String group = grouping == null ? "" : ", " + JSONObject.quote(grouping);
            Song song = songFrom(isolate.evaluateJavaScriptAsync("musicJump(" + (from == null ? -1 : from)
                + ", " + direction + group + ")").get());
            rotated();
            if (song == null) return;
            stepTo(song);
        });
    }

    /**
     * Play `songId`, chosen from the list, now: it goes to the queue's head and the song left back in (musicPool.ts's choose).
     * `picked`: the listener asked for this very song, so no other stands in for it (startSong).
     */
    void choose(int songId, boolean picked) {
        traceStep("choose " + songId);
        stepsWaiting.incrementAndGet();
        post(() -> {
            stepsWaiting.decrementAndGet();
            if (stage == null) return;
            trace("command runs");
            Integer from = current();
            cutTo(songFrom(isolate.evaluateJavaScriptAsync("musicChoose(" + songId + ", " + (from == null ? -1 : from) + ")").get()), 0, picked);
            rotated();
        });
    }

    /** Play `songId` from `seconds` (an audition handing the listener's music back where it was), the queue left as it is. */
    void playAt(int songId, double seconds) {
        post(() -> {
            if (stage == null) return;
            // A song this renderer has not opened (one a released pause hands back through an audition): found as a choice is.
            Song song = uris.containsKey(songId) ? new Song(songId, uris.get(songId))
                : "true".equals(isolate.evaluateJavaScriptAsync("musicPoolHolds(" + songId + ")").get())
                    ? songFrom(isolate.evaluateJavaScriptAsync("musicChoose(" + songId + ", -1)").get()) : null;
            if (song == null) return;
            if (!uris.containsKey(songId)) rotated();
            cutTo(song, seconds);
        });
    }

    /** Go to `seconds` into the song heard now. */
    void seek(double seconds) {
        post(() -> {
            if (stage == null || heardId == null) return;
            cutTo(new Song(heardId, uris.get(heardId)), seconds);
        });
    }

    /** The song a step starts from: the one a step last started until it is heard, else the one heard. */
    private Integer current() {
        return steppedId != null ? steppedId : heardId;
    }

    /**
     * Start `song` from its beginning as a step's choice (`steppedId`): cutTo from its start.
     */
    private void stepTo(Song song) throws Exception {
        cutTo(song, 0);
    }

    /**
     * THE ONE WAY THE MUSIC CHANGES WHAT IT PLAYS (a step, a pick, a seek, a
     * new song set, a song handed back): `song` from `seconds`, as the
     * step's choice (`steppedId`), cut into the stream.
     *
     * DECODE FIRST, THEN CUT: the song is opened and its first batch decoded
     * while the old song plays on untouched, and only then is the stream cut,
     * at a splice measured from the playhead as it is NOW, with the new audio
     * appended at once. Cutting first (the order this replaced) placed the
     * splice a margin past the playhead as it was BEFORE the file was opened,
     * a few hundred milliseconds that had already played by the time the new
     * audio existed, so the renderer had to resume further on; and the first
     * slice of the new song could reach the output ahead of that resume.
     */
    private void cutTo(Song song, double seconds) throws Exception {
        cutTo(song, seconds, false);
    }

    private void cutTo(Song song, double seconds, boolean picked) throws Exception {
        // Any start ends a song's running out (handOver) and the pause after it (ranOutPlayed).
        ranOut = null;
        resumeSong = null;
        startSong(song, seconds, true, picked);
        steppedId = decoding == null ? null : decoding.id;
        short[] first = decoder == null ? new short[0] : decodeBatch();
        trace("first batch decoded before the cut");
        // The old song is never cut by flushing the device buffer, even heard alone:
        // a flush ends it on the platform's own few-millisecond ramp, heard as a
        // click (Joe, 2026-12-10). The splice crosses from it over the instant
        // fade's S-curve instead, just past what the device buffer holds.
        // What the loop wrote before the cut was the old song's: trace the new song's first writes.
        wroteTraced = false;
        appendTraced = false;
        stepsTraced = 0;
        settle();
        configure(true);
        trace("cut");
        // A lane held silent for this change (LaneFade.holdSilent) rises from its first frame.
        output.armEntry();
        if (decoder != null) handOver(first);
    }

    /** Whether a pick that found nothing has said why (next). */
    private boolean poolReported = false;

    /** The pool's pick after `previousId` (null at the start), counting it as played. */
    private Song next(Integer previousId) throws Exception {
        Song song = songFrom(isolate.evaluateJavaScriptAsync("musicNext(" + (previousId == null ? -1 : previousId) + ")").get());
        if (song == null || tracesFailures()) trace("picked " + (song == null ? "nothing" : "song " + song.id));
        // A pick that finds nothing is a silent decline: say why, once per renderer.
        if (song == null && !poolReported) {
            poolReported = true;
            PlaybackLog.add("music renderer: picked nothing: " + isolate.evaluateJavaScriptAsync("musicPoolReport()").get());
        }
        rotated();
        return song;
    }

    private Song songFrom(String json) throws Exception {
        if (json == null || json.equals("null")) return null;
        JSONObject song = new JSONObject(json);
        return new Song(song.getInt("id"), Uri.parse(song.getString("uri")));
    }

    /** The rotation moved: the session is told, and the next song opened ahead, once the sound is safe (settleOwed). */
    private void rotated() {
        rotationOwed = true;
        queueOwed = true;
        openOwed = true;
    }

    /** The queue, or the song it starts from, changed: the media session is told once the sound is safe (settleOwed). */
    private void queued() {
        queueOwed = true;
    }

    private boolean rotationOwed = false;
    private boolean queueOwed = false;
    /** The song after the one being decoded may be another: to be opened ahead (prepareNext). */
    private boolean openOwed = false;
    /** The song being decoded, and the one opened ahead, have their tags and frame index to read. */
    private boolean readsOwed = false;

    /**
     * THE SOUND FIRST, THE BOOKKEEPING AFTER. A change of song owes the
     * session the rotation (stored, and sent to the page) and the queue, and
     * the song after the new one its file opened ahead. None of it is heard,
     * and on a phone it took about 300 ms, all of it before the new song's
     * file was opened; worse, the file opened ahead was then the one after
     * the song being LEFT, so it was read and thrown away while the song
     * asked for waited on the same storage and decoders. So every mover only
     * notes what it owes, and the loop pays it once the change's first chunks
     * are out, ONE DEBT A PASS, each a round trip or two to the sandbox and
     * less than the decoded batch a pass takes anyway: the file opened ahead
     * first (a second press of next may follow at once, and waits for that
     * file otherwise), then the rotation and the queue, which the screen
     * shows. The files' tags and index, which take the processor for longer,
     * wait until the lane holds PACE_FLOOR_SEC more than the device's buffer.
     * Several changes in a row owe it once.
     *
     * @return whether a debt was paid: there may be another.
     */
    private boolean settleOwed(boolean idle) throws Exception {
        if (openOwed) {
            openOwed = false;
            readsOwed = true;
            prepareNext();
            return true;
        }
        if (rotationOwed) {
            rotationOwed = false;
            // Empty when the move left every song in its place, as each one in folder or artist order does.
            String rotation = isolate.evaluateJavaScriptAsync("musicRotationChanged()").get();
            if (!rotation.isEmpty()) listener.onRotation(rotation);
            return true;
        }
        if (queueOwed) {
            queueOwed = false;
            listener.onQueue(isolate.evaluateJavaScriptAsync("musicQueueJson(" + QUEUE_LIMIT + "," + heardId + ")").get());
            return true;
        }
        if (readsOwed && (idle || laneHolds(PACE_FLOOR_SEC))) {
            readFiles();
            return true;
        }
        return false;
    }

    private void readFiles() {
        readsOwed = false;
        Song ahead;
        synchronized (preparedLock) {
            ahead = preparedSong;
        }
        readFile(decoding);
        // The next song's too, so the lock screen has its tags and cover when it starts rather than after.
        readFile(ahead);
    }

    /** The tags and cover of `song`, and a VBR mp3's frame index, so a jump in it lands on the exact frame: each on its own low-priority thread. */
    private void readFile(Song song) {
        if (song == null) return;
        readTags(song);
        Mp3FrameIndex.prepare(context, song.uri);
    }

    /** Whether the lane holds `sec` more than the device's own buffer. */
    private boolean laneHolds(double sec) {
        return output.queuedFrames() > Math.round((output.committedSec() + sec) * output.sampleRate);
    }

    /**
     * THE NEXT SONG, OPENED AHEAD: Android takes a few hundred milliseconds to
     * open a file through its storage access, which a press of next (or a
     * song's end) otherwise waits on. So the song NEXT would play after the
     * one being decoded (musicPeekNext) is opened on PREPARE's thread,
     * whenever that answer can have changed (a song started, the rotation
     * moved), and startSong takes it when it asks for that song from its
     * start. One file at most is held open; a different answer closes it.
     */
    private void prepareNext() throws Exception {
        if (decoding == null) return;
        Song want = songFrom(isolate.evaluateJavaScriptAsync("musicPeekNext(" + decoding.id + ")").get());
        synchronized (preparedLock) {
            if (want != null && preparedSong != null && preparedSong.id == want.id && preparedSong.uri.equals(want.uri)) return;
            dropPrepared();
            if (want == null || !running) return;
            preparedSong = want;
        }
        Song target = want;
        PREPARE.execute(() -> {
            SongStream opened;
            try {
                opened = SongStream.open(context, target.uri, 0);
            } catch (Exception unopenable) {
                // startSong opens it itself, and passes it over if it cannot.
                return;
            }
            synchronized (preparedLock) {
                if (preparedSong == target && preparedDecoder == null && running) {
                    preparedDecoder = opened;
                    return;
                }
            }
            opened.close();
        });
    }

    /** The decoder opened ahead for `song`, now the caller's, or null when it is another song's or not open yet. */
    private SongStream takePrepared(Song song) {
        synchronized (preparedLock) {
            if (preparedDecoder == null || preparedSong.id != song.id || !preparedSong.uri.equals(song.uri)) return null;
            SongStream taken = preparedDecoder;
            preparedDecoder = null;
            preparedSong = null;
            return taken;
        }
    }

    /** Closes the decoder opened ahead, if any; called with preparedLock held. */
    private void dropPrepared() {
        if (preparedDecoder != null) preparedDecoder.close();
        preparedDecoder = null;
        preparedSong = null;
    }

    private final Object preparedLock = new Object();
    private Song preparedSong = null;
    private SongStream preparedDecoder = null;

    /** One thread for every renderer's ahead-of-time opens (prepareNext): a slow file never holds up rendering. */
    private static final java.util.concurrent.ExecutorService PREPARE = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> new Thread(runnable, "music-prepare"));

    /** How many songs of the queue a media session is shown (Android Auto's Up next). */
    private static final int QUEUE_LIMIT = 30;

    /** Called by the output as it plays. */
    void wake() {
        synchronized (signal) {
            woken = true;
            signal.notifyAll();
        }
    }

    void close() {
        running = false;
        wake();
        if (Thread.currentThread() == thread) return;
        try {
            thread.join(1000);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private void post(Command command) {
        pending.add(command);
        wake();
    }

    /** Tell the renderer where the playhead is, so a splice is measured from now. */
    private void settle() throws Exception {
        long played = output.playheadFrame();
        long heard = reportedFrame(output);
        handle(isolate.evaluateJavaScriptAsync("musicStep(" + played + ", 0, " + (output.committedSec() + SPLICE_SLACK_SEC) + ", " + heard + ")").get(), heard);
    }

    private void configure(boolean cut) throws Exception {
        stageUnheard = false;
        String settings = "{\"stage\":" + stage + (cut ? ",\"cut\":true}" : "}");
        isolate.evaluateJavaScriptAsync("musicConfigure(" + JSONObject.quote(settings) + ")").get();
    }

    /** At least this many songs in a row that cannot be decoded are passed over before the stream ends (or the whole pool, when larger). */
    private static final int MAX_UNPLAYABLE = 8;

    /**
     * Start `song` at `seconds`, passing over songs that cannot be opened.
     * When nothing is left the music stops, saying why: at once for a start
     * that was ASKED for (play, a step, a seek), and at a song's natural end
     * once the tail already rendered has played out (`nothingLeft`).
     *
     * A song the listener PICKED (`picked`: tapped in a list, or in the car's
     * queue) is never replaced by another: when it cannot be opened the music
     * stops and names it (Joe, 2026-12-23).
     */
    private void startSong(Song song, double seconds) throws Exception {
        startSong(song, seconds, true, false);
    }

    private void startSong(Song song, double seconds, boolean asked, boolean picked) throws Exception {
        closeDecoder();
        cued = false;
        ended = false;
        nothingLeft = null;
        if (asked) unheardInRow = 0;
        Exception unplayable = null;
        int passedOver = 0;
        int tries = MAX_UNPLAYABLE;
        failuresInRow = 0;
        for (; song != null && passedOver < tries; passedOver += 1) {
            decoding = song;
            uris.put(song.id, song.uri);
            try {
                if (tracesFailures()) trace("opening " + song.uri);
                decoder = seconds == 0 ? takePrepared(song) : null;
                openedAhead = decoder != null;
                if (decoder != null) {
                    trace("decoder open (opened ahead)");
                } else {
                    decoder = SongStream.open(context, song.uri, (long) (seconds * 1_000_000));
                    trace("decoder open");
                }
                cueOffsetFrames = Math.round(seconds * output.sampleRate);
                pickUnheard = picked;
                waitingForPool = false;
                openOwed = true;
                endFailures(unplayable);
                return;
            } catch (Exception error) {
                if (failuresInRow == 0) PlaybackLog.add("music renderer: " + heldGrants());
                if (tracesFailures()) trace("could not open song " + song.id + ": " + error);
                failuresInRow += 1;
                // A song that cannot be decoded is passed over, as if it had played.
                closeDecoder();
                if (picked) throw new PickNotOpened(song.id, "Song " + song.id + " was picked and could not be opened (" + heldGrants() + "): " + error);
                // Every song of the pool may be tried once: a run of unplayable files
                // (a whole album in a format that cannot be decoded) longer than a
                // fixed count stopped the music while playable songs were left.
                if (unplayable == null) tries = Math.max(tries, poolSize());
                unplayable = error;
                song = next(song.id);
                seconds = 0;
            }
        }
        decoding = null;
        endFailures(unplayable);
        // Songs in a row could not be opened. Rendering on would play silence with the
        // clock of the last song heard running on past its end (a playing
        // lane, a peak of 0), so the music stops, saying why.
        NothingToPlay nothing = unplayable == null ? null
            : new NothingToPlay("Nothing to play: " + passedOver + " songs in a row could not be opened (" + heldGrants() + "), the last with " + unplayable);
        if (!asked) {
            // At a song's natural end the tail already rendered plays out first (run).
            nothingLeft = nothing;
            return;
        }
        if (nothing == null) {
            // The POOL is empty (no active set, a filter nothing matches, a
            // library still loading): not a failure but a state the listener
            // can leave, so the music WAITS for the pool rather than closing,
            // and followPool starts it the moment the pool holds a song,
            // however and in whatever order the pool came to hold one.
            poolEmptied();
            return;
        }
        throw nothing;
    }

    /** Why the music stops once what is already rendered has played out: no further song could be played; null while one can. */
    private NothingToPlay nothingLeft = null;
    /** Songs in a row that opened and gave no audio at all (songEnded); a song heard ends the count. */
    private int unheardInRow = 0;
    /** The song being decoded was picked by the listener and has given no audio yet: it is named rather than passed over (startSong). */
    private boolean pickUnheard = false;
    /** The decoder of the song being decoded failed midway: the song ends there, as if its audio did. */
    private RuntimeException decodeFailure = null;
    /** Whether the song being decoded came from prepareNext and has had no open of its own. */
    private boolean openedAhead = false;

    private boolean songOver() {
        return decodeFailure != null || decoder.finished();
    }

    /** Songs in a row startSong could not open, while it looks for one that opens; 0 otherwise. */
    private int failuresInRow = 0;

    /**
     * How many failures in a row are traced song by song. A run can be the
     * whole library, and traced in full it pushed what came before it, its
     * cause included, out of the Playback log; the rest is one line (endFailures).
     */
    private static final int FAILURES_TRACED = 5;

    private boolean tracesFailures() {
        return failuresInRow < FAILURES_TRACED;
    }

    /** A run of failures is over, by a song that opened or by giving up: how long it was, if not already traced in full. */
    private void endFailures(Exception last) {
        if (!tracesFailures()) trace("passed over " + failuresInRow + " songs in a row, the last with " + last);
        failuresInRow = 0;
    }

    /** How many folders and files the system still lets the app read: none, with songs in the library, is a lost permission. */
    private String heldGrants() {
        int held = 0;
        for (android.content.UriPermission grant : context.getContentResolver().getPersistedUriPermissions()) {
            if (grant.isReadPermission()) held += 1;
        }
        return held + " read grants held";
    }

    private int poolSize() throws Exception {
        try {
            return Integer.parseInt(isolate.evaluateJavaScriptAsync("musicPoolSize()").get());
        } catch (NumberFormatException unread) {
            return 0;
        }
    }

    /** The music has nothing it can play; the renderer stops and the session reports it (MusicSession's onFailure). */
    private static final class NothingToPlay extends Exception {
        NothingToPlay(String message) {
            super(message);
        }
    }

    /** The song the listener picked could not be opened; the renderer stops and the session names it (MusicSession's onFailure). */
    private static final class PickNotOpened extends Exception {
        final int songId;

        PickNotOpened(int songId, String message) {
            super(message);
            this.songId = songId;
        }
    }

    /** One low-priority thread for every renderer's tag reads: they wait, playback does not. */
    private static final java.util.concurrent.ExecutorService TAGS = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "music-tags");
        thread.setPriority(Thread.MIN_PRIORITY);
        return thread;
    });

    /** How many reads the session still has when another arrives: its `covers` keeps three. */
    private static final int TAGS_KEPT = 3;
    /** The songs whose tag reads were queued last: the one decoding and the next are asked for on every seek and restart. */
    private final java.util.ArrayDeque<Song> tagsQueued = new java.util.ArrayDeque<>();

    /** Queues `song`'s tag and cover read on the TAGS thread, unless it is one of the reads queued last. */
    private void readTags(Song song) {
        for (Song queued : tagsQueued) if (queued.id == song.id && queued.uri.equals(song.uri)) return;
        tagsQueued.add(song);
        if (tagsQueued.size() > TAGS_KEPT) tagsQueued.remove();
        TAGS.execute(() -> {
            android.graphics.Bitmap[] cover = new android.graphics.Bitmap[1];
            JSONObject tags = fileTags(song.uri, cover);
            listener.onFileTags(song.id, tags, cover[0]);
        });
    }

    /**
     * The file's tags, read once per song on the TAGS thread (MediaMetadataRetriever opens the
     * file), and its embedded cover into cover[0]: the same open, so a cover costs no second one.
     */
    private JSONObject fileTags(Uri uri, android.graphics.Bitmap[] cover) {
        JSONObject tags = new JSONObject();
        android.media.MediaMetadataRetriever retriever = new android.media.MediaMetadataRetriever();
        try {
            retriever.setDataSource(context, uri);
            putTag(tags, "title", retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_TITLE));
            putTag(tags, "artist", retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ARTIST));
            putTag(tags, "album", retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ALBUM));
            String ms = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION);
            // The length as the extractor reports it, which a damaged file can get wrong: only a
            // plausible one (above zero, under a day) is shown, so a bad value leaves the lock
            // screen without a length rather than with a nonsense one, and loses no other tag.
            try {
                double sec = ms == null ? 0 : Long.parseLong(ms.trim()) / 1000.0;
                if (sec > 0 && sec < 86400) tags.put("durationSec", sec);
            } catch (NumberFormatException unreadable) {
                // No length.
            }
            cover[0] = coverOf(retriever.getEmbeddedPicture(), COVER_PX);
        } catch (Exception unreadable) {
            // A file without readable tags: the session shows what the catalog has.
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {
                // Releasing is best effort.
            }
        }
        // A format the platform cannot read has no length from its retriever: the fallback decoder's container states it.
        try {
            if (!tags.has("durationSec") && !SongFormats.platformDecodes(context, uri)) {
                try (FallbackSongDecoder fallback = new FallbackSongDecoder(context, uri, 0)) {
                    double sec = fallback.frames() / (double) fallback.sampleRate();
                    if (sec > 0 && sec < 86400) tags.put("durationSec", sec);
                }
            }
        } catch (Exception unreadable) {
            // No length.
        }
        return tags;
    }

    /** The largest side a cover is kept at: the lock screen and the car scale it, and it crosses the session's binder. */
    static final int COVER_PX = 512;

    /**
     * The embedded picture as shown: whole, its own aspect, at most COVER_PX on its longer
     * side. Decoded subsampled (a power of two no smaller than needed), then scaled the rest
     * of the way once, as RGB_565 (a cover is opaque: half the memory of ARGB). Null for none
     * or an undecodable one.
     */
    static android.graphics.Bitmap coverOf(byte[] picture, int maxSide) {
        if (picture == null || picture.length == 0) return null;
        try {
            android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeByteArray(picture, 0, picture.length, bounds);
            int longer = Math.max(bounds.outWidth, bounds.outHeight);
            if (longer <= 0) return null;
            android.graphics.BitmapFactory.Options options = new android.graphics.BitmapFactory.Options();
            options.inSampleSize = Math.max(1, Integer.highestOneBit(longer / maxSide));
            options.inPreferredConfig = android.graphics.Bitmap.Config.RGB_565;
            android.graphics.Bitmap decoded = android.graphics.BitmapFactory.decodeByteArray(picture, 0, picture.length, options);
            if (decoded == null) return null;
            int side = Math.max(decoded.getWidth(), decoded.getHeight());
            if (side <= maxSide) return decoded;
            float scale = (float) maxSide / side;
            android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(decoded,
                Math.max(1, Math.round(decoded.getWidth() * scale)), Math.max(1, Math.round(decoded.getHeight() * scale)), true);
            if (scaled != decoded) decoded.recycle();
            return scaled;
        } catch (Throwable undecodable) {
            // OutOfMemoryError included: a broken or huge cover leaves the logo, never the music.
            return null;
        }
    }

    private static void putTag(JSONObject tags, String key, String value) throws org.json.JSONException {
        if (value != null && !value.trim().isEmpty()) tags.put(key, value.trim());
    }

    private void closeDecoder() {
        if (decoder != null) decoder.close();
        decoder = null;
        decodeFailure = null;
    }

    /**
     * Decoded audio gathered to at least DECODE_BATCH_SEC, unless the song
     * ends or the decoder keeps having nothing ready. A decoder hands over
     * one codec buffer at a time (an MP3 frame is 26 ms), and every hand-over
     * to the sandbox is a round trip between processes: one per buffer cost
     * more than the audio lasted, so the decoding fell behind the playhead
     * after the first chunks and the music played nothing, its playhead
     * running on through the silence.
     *
     * A decoder that fails midway (a damaged file, a codec the system took
     * back) ends its song there: what it decoded is played and the next song
     * follows, rather than the failure ending the music.
     */
    private short[] decodeBatch() {
        long target = Math.round((cued ? DECODE_BATCH_SEC : firstBatchSec()) * decoder.sampleRate()) * 2;
        java.util.List<short[]> parts = new java.util.ArrayList<>();
        int total = 0;
        int idle = 0;
        int emptyPolls = 0;
        while (total < target && !songOver() && idle < MAX_IDLE_DEQUEUES) {
            short[] part;
            try {
                part = decoder.next();
            } catch (RuntimeException failed) {
                decodeFailure = failed;
                PlaybackLog.add("music renderer: song " + decoding.id + " stopped decoding, ended there: " + failed);
                break;
            }
            if (part.length == 0) {
                idle += 1;
                emptyPolls += 1;
                continue;
            }
            idle = 0;
            if (!cued && parts.isEmpty()) trace("first decoded output after " + (emptyPolls) + " empty polls");
            parts.add(part);
            total += part.length;
        }
        if (parts.size() == 1) return parts.get(0);
        short[] batch = new short[total];
        int at = 0;
        for (short[] part : parts) {
            System.arraycopy(part, 0, batch, at, part.length);
            at += part.length;
        }
        return batch;
    }

    /** Decode one batch of the current song into the renderer; at its end, move to the pool's next pick. */
    private void decodeSlice() throws Exception {
        if (decoder == null) {
            if (!ended) {
                ended = true;
                isolate.evaluateJavaScriptAsync("musicEnd()").get();
            }
            return;
        }
        handOver(decodeBatch());
    }

    /** Decoded `samples` of the song being decoded into the sandbox (cued on its first batch), then the next song if it has ended. */
    private void handOver(short[] samples) throws Exception {
        if (samples.length > 0) {
            if (!cued) {
                cued = true;
                unheardInRow = 0;
                pickUnheard = false;
                isolate.evaluateJavaScriptAsync("musicSong(" + decoding.id + ", " + decoder.sampleRate() + ", " + cueOffsetFrames + ")").get();
            }
            byte[] bytes = new byte[samples.length * 2];
            for (int index = 0; index < samples.length; index += 1) {
                bytes[index * 2] = (byte) samples[index];
                bytes[(index * 2) + 1] = (byte) (samples[index] >> 8);
            }
            isolate.evaluateJavaScriptAsync("musicAppend('" + Base64.encodeToString(bytes, Base64.NO_WRAP) + "')").get();
            if (!appendTraced) {
                appendTraced = true;
                trace("first decoded audio handed to the sandbox");
            }
        }
        if (songOver()) {
            if (!cued && openedAhead && decodeFailure != null) {
                // The system may have taken the decoder while it waited, opened ahead: the song itself is given its try.
                openedAhead = false;
                closeDecoder();
                try {
                    decoder = SongStream.open(context, decoding.uri, 0);
                    trace("decoder opened again");
                    return;
                } catch (Exception unopenable) {
                    decodeFailure = new RuntimeException(unopenable);
                }
            }
            if (!cued) {
                String why = decodeFailure == null ? "it holds no audio" : decodeFailure.toString();
                if (pickUnheard) throw new PickNotOpened(decoding.id, "Song " + decoding.id + " was picked and could not be decoded: " + why);
                unheardInRow += 1;
                // The whole pool has been tried and none of it decodes: stop rather than go round it for ever in silence.
                if (unheardInRow >= Math.max(MAX_UNPLAYABLE, poolSize())) {
                    nothingLeft = new NothingToPlay("Nothing to play: " + unheardInRow + " songs in a row could not be decoded, the last with " + why);
                    closeDecoder();
                    decoding = null;
                    return;
                }
            }
            Song after = next(decoding.id);
            // Nothing follows (the pool is empty): this song RUNS OUT, its tail playing to its end (ranOutPlayed).
            if (after == null) ranOut = decoding;
            startSong(after, 0, false, false);
        }
    }

    /**
     * The output frame a step's `at` describes, and therefore the frame its
     * position is reported with: the ONE value handed to musicStep as its
     * heardFrame and to onHeard as the frame, so the two cannot describe
     * different moments. They did: `at` named the frame the device was
     * playing while onHeard was given the playhead, the frame last handed
     * to it, and the page timed the position by the playhead's heard time,
     * so the visuals ran ahead of the sound by whatever the device buffer
     * held (seconds with the deep buffer).
     */
    static long reportedFrame(OutputLane output) {
        return output.heardFrame();
    }

    /** Write a step's chunks into the output and report what is heard at `heard`, the frame the step's `at` describes (reportedFrame); returns the chunks written, how much input is held ahead, and 1 when the step stopped at a DUE chunk (more to render now), else 0. */
    private long[] handle(String result, long heard) throws Exception {
        JSONObject step = new JSONObject(result);
        JSONArray chunks = step.getJSONArray("chunks");
        if (chunks.length() > 0 && !wroteTraced) {
            wroteTraced = true;
            trace("first chunks written to the output");
        }
        for (int index = 0; index < chunks.length(); index += 1) {
            JSONObject chunk = chunks.getJSONObject(index);
            output.write(chunk.getLong("s"), SharedSandbox.decodeHalfScale(chunk.getString("d")));
        }
        JSONArray spectrum = step.optJSONArray("spectrum");
        if (spectrum != null && spectrum.length() > 0) listener.onSpectrum(spectrum.toString());
        JSONObject at = step.optJSONObject("at");
        Integer id = at == null ? null : at.getInt("songId");
        long second = at == null ? -1 : at.getLong("offsetFrames") / output.sampleRate;
        if (!java.util.Objects.equals(id, heardId) || second != heardSecond) {
            if (id != null && !java.util.Objects.equals(id, heardId)) {
                trace("heard song " + id);
                startTraced = true;
            }
            boolean changedSong = !java.util.Objects.equals(id, heardId);
            heardId = id;
            if (changedSong && id != null) queued();
            heardSecond = second;
            if (java.util.Objects.equals(id, steppedId)) steppedId = null;
            listener.onHeard(id, at == null ? 0 : (double) at.getLong("offsetFrames") / output.sampleRate, heard);
        }
        // The lane refills in bursts, so it is asked to report when the next
        // song is heard: that is when the lock screen must name it.
        output.reportAt(step.optLong("next", -1));
        return new long[] { chunks.length(), step.getLong("ahead"), step.optBoolean("due") ? 1 : 0 };
    }

    private void run() {
        try {
            trace("thread running");
            isolate = SharedSandbox.openRendererIsolate(context, SharedSandbox.MUSIC_RENDERER);
            trace("sandbox isolate ready");
            JSONObject init = new JSONObject();
            init.put("sampleRate", output.sampleRate);
            init.put("spliceMarginSec", output.committedSec() + SPLICE_SLACK_SEC);
            isolate.evaluateJavaScriptAsync("musicInit(" + JSONObject.quote(init.toString()) + ")").get();
            isolate.evaluateJavaScriptAsync("musicRotation(" + JSONObject.quote(rotationJson) + ")").get();
            queued();
            trace("renderer initialized");
            long decodeAheadFrames = Math.round(DECODE_AHEAD_SEC * output.sampleRate);

            while (running) {
                Command command;
                while ((command = pending.poll()) != null) command.run();
                if (stage == null) {
                    if (!settleOwed(true)) waitForWork();
                    continue;
                }
                long passStart = System.nanoTime();
                long played = output.playheadFrame();
                long heard = reportedFrame(output);
                long[] step = handle(isolate.evaluateJavaScriptAsync(
                    "musicStep(" + played + ", " + MAX_CHUNKS_PER_STEP + ", " + (output.committedSec() + SPLICE_SLACK_SEC) + ", " + heard + ")").get(), heard);
                if (ranOut != null && ended && step[1] <= 0) ranOutPlayed();
                if (nothingLeft != null && ended && step[1] <= 0) throw nothingLeft;
                // RENDERING COMES FIRST: a step that stopped at its cap has
                // input left to render, and the output is fed before the
                // decoder runs further ahead. Decoding after every step
                // rendered 12 chunks (32 ms) for every half second decoded,
                // so at a start, with nothing queued, the output was fed
                // slower than it played until the decoder was 14 s ahead:
                // seconds before a song was heard.
                if (!startTraced && stepsTraced < STEPS_TRACED) {
                    stepsTraced += 1;
                    trace("render step: " + step[0] + " chunks, " + (step[1] * 1000 / output.sampleRate) + " ms decoded ahead");
                }
                // A step that handed out a DUE chunk alone (renderAhead.ts's
                // runRenderTasks: a cut's or a change's first chunks, near the
                // playhead) has more to render now, ahead of any decoding.
                boolean renderable = step[0] >= MAX_CHUNKS_PER_STEP || step[2] != 0;
                boolean wantsInput = !renderable && step[1] < decodeAheadFrames && !ended;
                if (wantsInput) decodeSlice();
                boolean working = step[0] > 0 || wantsInput;
                if (pending.isEmpty() && step[2] == 0 && settleOwed(!working)) continue;
                if (working) {
                    pace(System.nanoTime() - passStart);
                    continue;
                }
                waitForWork();
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } catch (Exception error) {
            // Where it was thrown, so a failure read off the Debugging section names its line.
            StackTraceElement[] trace = error.getStackTrace();
            if (running) listener.onFailure(error instanceof NothingToPlay || error instanceof PickNotOpened
                ? error.getMessage()
                : "Music renderer stopped: " + error + (trace.length > 0 ? " at " + trace[0] : ""),
                error instanceof PickNotOpened ? ((PickNotOpened) error).songId : null);
        } finally {
            closeDecoder();
            synchronized (preparedLock) {
                dropPrepared();
            }
            if (isolate != null) SharedSandbox.close(isolate);
        }
    }

    /** Waits out the paced refill's share of a pass that took `busyNanos` (PACE_DUTY), cut short by a new command. */
    private void pace(long busyNanos) throws InterruptedException {
        if (!output.isResponsive()) return;
        if (!laneHolds(PACE_FLOOR_SEC)) return;
        long restNanos = Math.round(busyNanos * (1 - PACE_DUTY) / PACE_DUTY);
        long deadline = System.nanoTime() + restNanos;
        synchronized (signal) {
            long left;
            // Only a command cuts the rest short: the lane's progress reports
            // wake the loop every block, and the queue is above the floor.
            while (running && pending.isEmpty() && (left = deadline - System.nanoTime()) > 0) {
                signal.wait(left / 1_000_000, (int) (left % 1_000_000));
            }
        }
    }

    private void waitForWork() throws InterruptedException {
        synchronized (signal) {
            while (running && !woken) signal.wait();
            woken = false;
        }
    }
}
