package com.thockdown.soundscapes;

import android.content.Context;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * The music, process-wide, as SoundscapeSession is the soundscape: it
 * belongs to the process rather than to the web page, so it plays on with
 * the page paused or gone.
 *
 * It owns the music's lane of the app's output (OutputLane) and its
 * renderer (MusicRenderer) while music plays, and the library's two stored
 * documents (apps/soundscapes/src/musicLibrary.ts): the CATALOG, which the
 * page writes (`setCatalog`, `changeCatalog`), and the ROTATION, which only the
 * renderer moves (`onRotation`). Both are files in the app's private
 * storage, written durably (a sibling, then renamed over the original), so a
 * power cut leaves the old document or the new one.
 *
 * THE SCHEDULE plays music too (schedule.ts's music channel, events kept by
 * SoundscapeSchedule): a scheduled run plays its song set alone
 * (MusicRenderer.setPoolSet), faded in and out over the event's fade. Music
 * the listener started overrules it, as regular mode overrules the
 * soundscape's schedule: the schedule then changes nothing until the music
 * is stopped, and a play during a scheduled run makes it the listener's.
 *
 * What is heard (a song and how far into it, at which output frame) is
 * passed to the listener (the page, while it exists) as the renderer reports
 * it, and the visualizer's spectrum while it asks for one (`setSpectrum`).
 */
final class MusicSession {
    interface Listener {
        /** What is heard: a song and the seconds into it (null for nothing) at the output's playhead `frame`, at `sampleRate`. */
        /**
         * `heardNanos`: when `frame` is heard, on System.nanoTime's clock.
         * `playing` is the music's play state; `audible` is whether it is
         * heard now: playing and the output not halted (AudioConnection's
         * disconnected). A halt freezes the frame without touching the play
         * state, so a clock runs on `audible`, never on `playing`.
         */
        void onHeard(Integer songId, double seconds, long frame, int sampleRate, boolean playing, boolean audible, long heardNanos);

        /** Spectrum frames for the visualizer (MusicRenderer.Listener.onSpectrum). */
        void onSpectrum(String batchesJson);

        /** The music stopped, saying why; `unopenedSong` as MusicRenderer.Listener's. */
        void onFailure(String message, Integer unopenedSong);

        /** The car's "next soundstage" chose the stage `id` (`nextStage`). */
        void onStage(String id);
        void onCarSetting(String key, int value);

        /** The catalog changed away from the page (`editCatalog`): the page reloads it. */
        void onCatalog(String catalogJson);

        /** Only which songs play changed (`recall`): ListeningPresets.selection as JSON, for the page's copy of the catalog. */
        void onSelection(String selectionJson);

        /** The music channel was switched (the page's own switch included): the page's toggle follows. */
        void onChannel(boolean on);

        /** The renderer moved the rotation (a step, a choice, a song's end): the page's queue follows at once, so it can show a step's song before it is heard. */
        void onRotation(String rotationJson);
    }

    private static final String CATALOG_FILE = "music-catalog.json";
    private static final String ROTATION_FILE = "music-rotation.json";
    /** The last soundstage, so a scheduled run with no page plays with it. */
    private static final String STAGE_FILE = "music-stage.json";
    /** The music channel's switch ("on"/"off"), so a scheduled run with no page follows it. */
    private static final String CHANNEL_FILE = "music-channel.txt";
    /** musicLibrary.ts's EMPTY_CATALOG. */
    private static final String EMPTY_CATALOG = "{\"songs\":[],\"activeSetIds\":[],\"filter\":{\"query\":\"\"}}";
    /** A volume edited: applied at once, over a short glide (docs/fades.md). */
    private static final double VOLUME_TIME_CONSTANT_SEC = Fades.timeConstantFor(Fades.SHORT_SEC);
    /** A report this far from where the last one ran on to is a jump (a seek), shown on the lock screen at once. */
    private static final double SEEK_NOTICED_SEC = 1.5;

    private static MusicSession instance;

    private final Context context;
    private Listener listener;
    private OutputLane output;
    private MusicRenderer renderer;
    private String stage;
    /** Whether the music playing is the schedule's run rather than the listener's. */
    private boolean scheduledRun = false;
    /** The set the scheduled run plays, so a schedule re-sent unchanged changes nothing. */
    private Integer scheduledSet = null;
    /**
     * The scheduled run's own gain and soundstage (its entry's mix): while it
     * plays, the listener's volume, soundstage and channel switch are kept
     * for their own music and reach nothing heard.
     */
    private float scheduledVolume = 1f;
    /** The phone volume the run's entry wants (a slider position; -1 for none, as in an audition): DeviceVolume.trim. */
    private float scheduledDevice = -1f;

    /**
     * A renderer and its lane on their way out of a LONG CROSSFADE
     * (docs/fades.md): the run's previous entry, or the listener's music the
     * timer hands over to a run, fading to silence beside the current pair
     * and closed once it is there. Any change the listener makes ends one at
     * once (`dropRetiring`).
     */
    private static final class Retiring {
        final MusicRenderer renderer;
        final OutputLane lane;
        final Runnable closer;

        Retiring(MusicRenderer renderer, OutputLane lane, Runnable closer) {
            this.renderer = renderer;
            this.lane = lane;
            this.closer = closer;
        }
    }

    private final java.util.ArrayList<Retiring> retiring = new java.util.ArrayList<>();
    /** The listener's music the timer is crossfading into a run (`timerFade`), kept to be brought back if the timer is undone. */
    private Retiring handoverFrom = null;
    private String scheduledStage = null;
    /**
     * THE AUDITION (SoundscapeSession's): a schedule entry being edited,
     * heard as a scheduled run of it, overruling the listener's music and the
     * schedule until it ends. `auditionReturn` is the listener's music it
     * took over, put back when it ends; null when it took over none.
     */
    private boolean auditioning = false;
    private ListenerMusic auditionReturn = null;
    /**
     * The listener's music PLAYS, held silent and still by an audition with no
     * music of its own (a soundscape being edited, a song previewed): its lane
     * is paused, so nothing of the song goes by unheard, and its state stays
     * playing, so the timer counts on and the screen shows what will return.
     */
    private boolean held = false;

    private static final class ListenerMusic {
        final Integer songId;
        final double seconds;
        final boolean playing;

        ListenerMusic(Integer songId, double seconds, boolean playing) {
            this.songId = songId;
            this.seconds = seconds;
            this.playing = playing;
        }
    }
    /** Ends a scheduled run once its fade out is done. */
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable endScheduledRun = this::endScheduledRun;
    private float volume = 1f;
    /**
     * THE MUSIC CHANNEL: whether music is part of the mix at all. Switched
     * out, nothing plays it: what played pauses (its position kept, the
     * renderer idle, nothing rendered or decoded), and play, resume, a
     * chosen song and the schedule all do nothing until it is switched in.
     * Read from its file once; the page sends it on every change.
     */
    private Boolean channel = null;
    private Integer heardId = null;
    /** The last failure that stopped the music, for the Debugging section; null for none. */
    private String lastFailure = null;
    private double heardSeconds = 0;
    /** The output frame `heardSeconds` was heard at. */
    private long heardFrame = 0;
    /** The visualizer's spectrum bands (0 for none), kept for a renderer opened later. */
    private int spectrumBands = 0;

    static synchronized MusicSession get(Context context) {
        if (instance == null) instance = new MusicSession(context);
        HomeWidget.remember(context);
        return instance;
    }

    /** The app's one session is `get`'s; a test makes its own, as a new process would. */
    MusicSession(Context context) {
        this.context = context.getApplicationContext();
        writtenPlace = MusicPlace.read(this.context);
        // Where the last process left the listener's music: held as a long pause's is.
        if (writtenPlace != null) showReleased(new ListenerMusic(writtenPlace.songId, writtenPlace.seconds, false));
        volume = carPreferences().getFloat("musicGain", 1f);
        // A halt and its end change what is audible, at the frame the halt froze.
        AudioOutput.addHaltListener(() -> {
            synchronized (MusicSession.this) {
                report();
            }
        });
    }

    synchronized void setListener(Listener listener) {
        this.listener = listener;
        // With no page there is nothing to draw a spectrum: the renderer stops computing one.
        if (listener == null) setSpectrum(0);
    }

    /** The catalog as text (an empty one before the page has written any). */
    String catalog() {
        return document().text();
    }

    /** The catalog parsed, for reading only: what the car's lists are made from. */
    org.json.JSONObject library() {
        return document().json();
    }

    /** Which songs play and in what order, the caller's own copy (ListeningPresets.selection). */
    org.json.JSONObject selection() throws org.json.JSONException {
        return document().selection();
    }

    /**
     * THE CATALOG in force, the one copy everything reads: loaded from its
     * file once, then replaced by every change, the file written behind it on
     * WRITER. Its songs by id are what the notification, the lock screen and
     * the widget look the song heard up in (heardEntry), on the main thread,
     * which draws the WebView's frames: each such read used to load and parse
     * the whole file, 150-250 ms on a phone with a large library, and the
     * visualizer stalled for that long on every song change (the Frames log,
     * 2026-12-06). So it is parsed where it arrives, off the main thread.
     */
    private volatile CatalogDocument catalog = null;

    private synchronized CatalogDocument document() {
        if (catalog == null) catalog = CatalogDocument.of(read(CATALOG_FILE, EMPTY_CATALOG));
        return catalog;
    }

    private void keep(CatalogDocument next) {
        catalog = next;
        // One superseded before its turn is not written: the next write holds it.
        WRITER.execute(() -> {
            if (catalog == next) write(CATALOG_FILE, next.text());
        });
    }

    /** The rotation as stored, for the page to show the pool's order. */
    synchronized String rotation() {
        if (rotationJson == null) rotationJson = read(ROTATION_FILE, "[]");
        return rotationJson;
    }

    /**
     * THE ROTATION as last reported, the one copy everything reads; its file
     * is written behind it on WRITER, because the renderer reports it on the
     * way to every song it starts and a synced write there delayed the start.
     */
    private String rotationJson = null;
    private static final java.util.concurrent.ExecutorService WRITER = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "music-state-writer");
        thread.setDaemon(true);
        thread.setPriority(Thread.MIN_PRIORITY);
        return thread;
    });

    String playMode() {
        return document().json().optString("playMode", "mix");
    }

    /** The page's catalog, whole: kept, and given to the renderer if music plays. */
    void setCatalog(String catalogJson) {
        CatalogDocument next = CatalogDocument.of(catalogJson);
        // Parsed here, on the page's plugin thread, not under the session's lock.
        next.songs();
        synchronized (this) {
            keep(next);
            if (renderer != null) renderer.setCatalog(catalogJson);
        }
        SoundscapePlaybackService.catalogChanged();
    }

    /**
     * A change of the page's to the catalog as it last wrote it (musicLibrary.ts's
     * CatalogChange as JSON): a set, a filter, a like. Kept and given to the
     * renderer as `setCatalog` does, the library itself neither sent nor parsed.
     */
    void changeCatalog(String changeJson) throws org.json.JSONException {
        org.json.JSONObject change = new org.json.JSONObject(changeJson);
        // Read and parsed here if it was not yet, on the page's plugin thread, not under the session's lock.
        document().songs();
        synchronized (this) {
            keep(document().change(change));
            if (renderer != null) renderer.changeCatalog(changeJson);
        }
        SoundscapePlaybackService.catalogChanged();
    }

    /**
     * WHICH SONGS PLAY AND HOW, changed away from the page (a listening
     * preset, the car's library): `selection` (ListeningPresets.selection)
     * and the soundstage `stageId` (null to leave it) reach the renderer as
     * one change, without the songs, which it has. `starting` when startHome
     * follows, which picks the song. Returns what tells the page, for the
     * caller to run once every part of its change has been asked for.
     */
    synchronized Runnable recall(org.json.JSONObject selection, String stageId, boolean starting) throws org.json.JSONException {
        CatalogDocument next = document().select(selection);
        boolean songs = next != catalog;
        if (songs) keep(next);
        ensureCycle();
        int at = stageId == null ? -1 : java.util.Arrays.asList(cycleIds).indexOf(stageId);
        if (at >= 0) keepStage(at);
        if (renderer != null) renderer.recall(songs ? selection.toString() : null, at < 0 || scheduledRun ? null : cycleStages[at], !starting);
        return () -> {
            synchronized (MusicSession.this) {
                if (songs && listener != null) listener.onSelection(selection.toString());
                if (at >= 0) tellStage();
            }
            if (songs) SoundscapePlaybackService.catalogChanged();
        };
    }

    /** Start or resume the music with the soundstage last played (the car's play, as the page's startMusic); nothing with its channel switched out. */
    synchronized void start() {
        if (stage == null) stage = storedStage();
        if (stage != null) play(stage);
    }

    /** Play with `stageJson` (MusicStage), starting the music if it is not playing; the soundstage otherwise. */
    synchronized void play(String stageJson) {
        play(stageJson, false, null);
    }

    synchronized void startHome(boolean recall, Runnable empty) {
        if (stage == null) stage = storedStage();
        if (stage != null) play(stage, recall, empty);
        else empty.run();
    }

    private int homeRequest;

    private void play(String stageJson, boolean recall, Runnable empty) {
        int request = ++homeRequest;
        PlaybackLog.add("music session: play (renderer " + (renderer != null) + ", paused " + (output != null && output.isPaused()) + ", channel " + channelOn() + ")");
        setStoredStage(stageJson);
        if (!channelOn()) return;
        takeBackHeld();
        handler.removeCallbacks(endScheduledRun);
        boolean handingOver = handoverFrom != null;
        dropRetiring();
        // The run being crossfaded into is the listener's from here: it no longer holds the phone's volume.
        if (handingOver) DeviceVolume.releaseAsIs(context);
        boolean adopting = scheduledRun;
        boolean opening = renderer == null;
        ListenerMusic resuming = opening ? released : null;
        if (opening) {
            android.util.Log.i("ThockdownMusicStart", "play from stopped: opening a renderer");
            open();
            cueReleased();
            if (cueOnOpen != null) renderer.cueChosen(cueOnOpen, pickedOnOpen);
        } else {
            if (heardId == null && output.isPaused()) android.util.Log.i("ThockdownMusicStart", "play from the warm renderer");
            // From a pause: entered from silence (OutputLane.enter), whose fade
            // rises to full. Playing on: a timer fade under way is undone.
            boolean entering = output.isPaused();
            if (entering) output.enter(OutputLane.RESUME_SEC, null);
            else output.setFade(1f, Fades.SHORT_SEC);
            // A scheduled run the listener plays on becomes theirs: their sets, at full level.
            if (scheduledRun) {
                renderer.setPoolSet(null, false);
                if (!entering) output.setFade(1f, 0);
            }
            if (empty == null) renderer.resume();
        }
        if (empty != null) {
            MusicRenderer owner = renderer;
            renderer.startHome(recall, () -> handler.post(() -> {
                synchronized (MusicSession.this) {
                    if (owner != renderer || request != homeRequest) return;
                }
                empty.run();
            }));
        }
        scheduledRun = false;
        // A run the listener plays on is theirs: their volume, as their soundstage below.
        if (adopting) output.setVolume(volume, VOLUME_TIME_CONSTANT_SEC);
        renderer.setStage(stageJson);
        report();
        if (!SoundscapePlaybackService.sourceChanged(context, true)) {
            // Refused a start from the background: no service would keep the process playing.
            close();
            // A released song stays released for the next play.
            if (resuming != null) released = resuming;
            report();
            lastFailure = "Music could not start in the background";
            if (listener != null) listener.onFailure(lastFailure, null);
        }
    }

    // The soundstages "next soundstage" cycles through (Android Auto), as the page published them.
    private String[] cycleIds = new String[0];
    private String[] cycleStages = new String[0];
    private String[] cycleNames = new String[0];
    private String cycleActiveId = null;
    private String activeStageName = "";

    /** The page's soundstages in cycle order, each with its stage and name, and the active one (MusicPlugin's setStageCycle). */
    synchronized void setStageCycle(String[] ids, String[] stages, String[] names, String activeId, String activeName) {
        // Keep custom stages and edits available after the app process is recreated in the car.
        org.json.JSONArray cycle = new org.json.JSONArray();
        for (int i = 0; i < ids.length; i++) {
            try {
                cycle.put(new org.json.JSONObject().put("id", ids[i]).put("name", names[i]).put("stage", stages[i]));
            } catch (org.json.JSONException invalid) {
                return;
            }
        }
        cycleIds = ids;
        cycleStages = stages;
        cycleNames = names;
        cycleActiveId = activeId;
        carPreferences().edit().putString("activeStage", activeId).putString("cycle", cycle.toString()).apply();
        activeStageName = activeName == null ? "" : activeName;
        SoundscapePlaybackService.refreshIfRunning();
    }

    private android.content.SharedPreferences carPreferences() {
        return context.getSharedPreferences("playback", Context.MODE_PRIVATE);
    }

    synchronized float listenerGain() { return volume; }

    /** Keep edits made before the WebView connects for its first render. */
    synchronized void carSetting(String key, int value) {
        if (listener != null) listener.onCarSetting(key, value);
        else carPreferences().edit().putInt(key, value).apply();
    }

    synchronized void takeCarSettings(org.json.JSONObject result) throws org.json.JSONException {
        android.content.SharedPreferences prefs = carPreferences();
        android.content.SharedPreferences.Editor clear = prefs.edit();
        for (String key : new String[] { "music", "ambience", "timer" }) {
            if (prefs.contains(key)) result.put(key, prefs.getInt(key, 0));
            clear.remove(key);
        }
        if (prefs.contains("stage")) result.put("stage", prefs.getString("stage", ""));
        clear.remove("stage").apply();
    }

    private void ensureCycle() {
        if (cycleIds.length > 0) return;
        org.json.JSONArray stages;
        try {
            stages = new org.json.JSONArray(carPreferences().getString("cycle", "[]"));
            if (stages.length() == 0) stages = PlaybackOptions.get(context).stages;
        } catch (org.json.JSONException invalid) {
            stages = PlaybackOptions.get(context).stages;
        }
        cycleIds = new String[stages.length()];
        cycleNames = new String[stages.length()];
        cycleStages = new String[stages.length()];
        cycleActiveId = carPreferences().getString("activeStage", "neutral");
        for (int i = 0; i < stages.length(); i++) {
            org.json.JSONObject entry = stages.optJSONObject(i);
            cycleIds[i] = entry.optString("id");
            cycleNames[i] = entry.optString("name");
            cycleStages[i] = entry.optString("stage");
            if (cycleIds[i].equals(cycleActiveId)) activeStageName = cycleNames[i];
        }
    }

    synchronized String stageLabel(String id) {
        ensureCycle();
        int i = java.util.Arrays.asList(cycleIds).indexOf(id);
        return i < 0 ? id : cycleNames[i];
    }

    synchronized String stageId() {
        ensureCycle();
        return cycleActiveId == null ? "neutral" : cycleActiveId;
    }

    synchronized void pickStage(String id) {
        ensureCycle();
        int at = java.util.Arrays.asList(cycleIds).indexOf(id);
        if (at < 0) return;
        keepStage(at);
        if (renderer != null && !scheduledRun) renderer.setStage(cycleStages[at]);
        tellStage();
    }

    /** The selected soundstage, including a cycle restored before the page opens. */
    synchronized String stageName() {
        ensureCycle();
        return activeStageName;
    }

    /** Step to the next soundstage of the cycle, wrapping round, heard at once; the page follows (`onStage`). */
    synchronized void nextStage() {
        stepStage(1);
    }

    /** Step `direction` (+1 or -1) through the cycle, wrapping round: the car's next, the widget's both ways. */
    synchronized void stepStage(int direction) {
        ensureCycle();
        if (cycleIds.length == 0) return;
        int at = java.util.Arrays.asList(cycleIds).indexOf(cycleActiveId);
        pickStage(cycleIds[Math.floorMod(at + direction, cycleIds.length)]);
    }

    /** The cycle's stage `at` becomes the active one; the caller gives it to the renderer and then tells the page. */
    private void keepStage(int at) {
        cycleActiveId = cycleIds[at];
        carPreferences().edit().putString("activeStage", cycleActiveId).apply();
        activeStageName = cycleNames[at];
        setStoredStage(cycleStages[at]);
    }

    private void tellStage() {
        if (listener != null) listener.onStage(cycleActiveId);
        else carPreferences().edit().putString("stage", cycleActiveId).apply();
        SoundscapePlaybackService.refreshIfRunning();
    }

    /** A new soundstage, heard at once if music plays. */
    synchronized void setStage(String stageJson) {
        setStoredStage(stageJson);
        if (renderer != null && !scheduledRun) renderer.setStage(stageJson);
    }

    synchronized void pause() {
        homeRequest++;
        returnPaused();
        // During the timer's crossfade into a run it is the listener's music that pauses: taken back first.
        if (handoverFrom != null) timerFadeUndone();
        dropRetiring();
        PlaybackLog.add("music session: pause");
        if (output == null) return;
        output.pause();
        keepPlace(true);
        report();
        SoundscapePlaybackService.sourceChanged(context, false);
    }

    synchronized void skip() {
        dropRetiring();
        if (renderer != null) renderer.skip();
    }

    void jump(int direction) {
        jump(direction, null);
    }

    synchronized void jump(int direction, String grouping) {
        dropRetiring();
        if (renderer != null) renderer.jump(direction, grouping);
    }

    /**
     * Play `songId` now. A song chosen is a start of playback whatever the
     * music was doing: stopped, it opens with the last soundstage (the page
     * sends play first, but the native side must not depend on that order);
     * paused, it resumes.
     *
     * `picked`: the listener asked for this very song, so the music stops,
     * naming it, if it cannot be opened; false for a song that is only the
     * next in turn (the page's NEXT before anything was heard), which is
     * passed over like any other.
     */
    synchronized void choose(int songId, boolean picked) {
        PlaybackLog.add("music session: choose " + songId + " (renderer " + (renderer != null) + ", channel " + channelOn() + ")");
        if (!channelOn()) return;
        takeBackHeld();
        dropRetiring();
        // A song chosen replaces the one a background pause released.
        released = null;
        if (renderer == null) {
            // No renderer: it opens WITH the chosen song as its first (cueChosen), so nothing
            // else is ever rendered. Opening it and then choosing let the pool's first pick
            // start on the fresh lane whenever the renderer's thread ran its first stage
            // before the choice reached it, heard for a moment before the cut.
            if (stage == null) stage = storedStage();
            if (stage == null) return;
            cueOnOpen = songId;
            pickedOnOpen = picked;
            play(stage);
            cueOnOpen = null;
            return;
        }
        boolean starting = output.isPaused();
        // From a pause the chosen song enters from silence; playing, the renderer's cut crosses to it.
        change(() -> renderer.choose(songId, picked), starting);
    }

    synchronized void seek(double seconds) {
        dropRetiring();
        if (renderer != null) renderer.seek(seconds);
    }

    /** The visualizer's spectrum in `bands` log bands, or none (0). */
    synchronized void setSpectrum(int bands) {
        spectrumBands = bands;
        // The visualizer reads the spectrum and the heard clock at the quick pace; otherwise the lane refills at its idle one.
        if (output != null) output.setResponsive(bands > 0);
        if (renderer != null) renderer.setSpectrum(bands);
    }

    /** Switch the music channel in or out of the mix (MUSIC CHANNEL above). */
    synchronized void setChannel(boolean on) {
        setChannel(on, true);
    }

    synchronized void setChannel(boolean on, boolean warm) {
        PlaybackLog.add("music session: channel " + on + " (was " + channelOn() + ")");
        if (channelOn() == on) return;
        channel = on;
        WRITER.execute(() -> write(CHANNEL_FILE, on ? "on" : "off"));
        if (listener != null) listener.onChannel(on);
        SoundscapePlaybackService.refreshIfRunning();
        if (on) {
            // The listener's music waits for play, as from a pause.
            if (warm) warmUp();
            return;
        }
        // A scheduled run plays as its entry says, whatever the switch.
        if (scheduledRun) return;
        pause();
    }

    /** Whether the music channel is switched into the mix: the one record of it, which the page and the car both follow. */
    synchronized boolean channelOn() {
        if (channel == null) channel = !"off".equals(read(CHANNEL_FILE, "on").trim());
        return channel;
    }

    synchronized void setVolume(float volume) {
        carPreferences().edit().putFloat("musicGain", volume).apply();
        this.volume = volume;
        if (output != null && !scheduledRun) output.setVolume(volume, VOLUME_TIME_CONSTANT_SEC);
    }

    /**
     * The scheduled run becomes the listener's music, as it is when a pause
     * switches the schedule off under it (SoundscapePlaybackService.pauseAll):
     * play then resumes it where it was, rather than finding it ended.
     */
    synchronized void adoptRun() {
        if (!scheduledRun) return;
        handler.removeCallbacks(endScheduledRun);
        scheduledRun = false;
        if (output != null) output.setVolume(volume, VOLUME_TIME_CONSTANT_SEC);
        if (renderer != null && stage != null) renderer.setStage(stage);
        report();
    }

    /** End the music: the renderer and the lane close. */
    synchronized void stop() {
        PlaybackLog.add("music session: stop");
        handler.removeCallbacks(endScheduledRun);
        boolean listeners = !scheduledRun;
        scheduledRun = false;
        released = null;
        auditionReturn = null;
        close();
        heardId = null;
        // The listener's music ended, and its place with it; a run that ends leaves theirs as it was.
        if (listeners && writtenPlace != null) {
            writtenPlace = null;
            MusicPlace.write(context, null);
        }
        report();
        SoundscapePlaybackService.sourceChanged(context, false);
        // Stocked again for the next play.
        warmUp();
    }

    /**
     * Follow the schedule's music channel as it stands now, a change taking
     * `fadeSec`: its set plays (faded in, or moved on to at once if a run
     * already plays), or the run fades out and ends. Music the listener
     * PLAYS is left alone; music the listener PAUSED is not -- a pause does
     * not hold the schedule back -- so a run takes it over, resuming it on
     * the run's set.
     */
    synchronized void applySchedule(double fadeSec) {
        boolean listeners = output != null && !scheduledRun;
        SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
        SoundscapeSchedule.Event run = schedule.musicRunAt(System.currentTimeMillis());
        Integer set = run == null ? null : run.setId;
        PlaybackLog.add("music schedule: set " + set + ", fade " + fadeSec + " s, output " + (output != null)
            + ", paused " + (output != null && output.isPaused()) + ", scheduled run " + scheduledRun
            + ", auditioning " + auditioning + ", stage " + (run != null && run.stage != null ? "entry's" : stage != null ? "session's" : "none"));
        if (auditioning) return;
        if (listeners && !output.isPaused()) return;
        // What the run heard so far plays at, at the phone's volume as it now stands (DeviceVolume.prepare may have raised it).
        float beforeGain = scheduledGain();
        if (run != null) {
            scheduledVolume = run.volume;
            scheduledDevice = run.deviceVolume;
            if (stage == null) stage = storedStage();
            scheduledStage = run.stage != null ? run.stage : stage;
        }
        handler.removeCallbacks(endScheduledRun);
        if (set == null) {
            if (output == null || listeners) return;
            output.setFade(0f, fadeSec);
            handler.postDelayed(endScheduledRun, Math.round(fadeSec * 1000));
            return;
        }
        if (listeners) {
            // The listener's paused music: the run enters from silence over its fade.
            scheduledRun = true;
            scheduledSet = set;
            boolean alone = !AudioOutput.anyPlaying();
            change(() -> scheduledChange(set, true), true, true, fadeSec, fadeSec);
            DeviceVolume.runEntered(context, true, alone);
            return;
        }
        if (output != null) {
            boolean newSet = !set.equals(scheduledSet);
            scheduledSet = set;
            if (newSet && output.audibleNow() && !output.isPaused()) {
                // ENTRY TO ENTRY: the long crossfade, finished at the new entry's start (the event fires `fadeSec` early).
                crossfadeTo(set, fadeSec, beforeGain);
            } else if (newSet) {
                change(() -> scheduledChange(set, true), true, true, fadeSec, fadeSec);
            } else {
                // The same set on: the gain moves to the new entry's over the fade, the soundstage is spliced in.
                if (scheduledStage != null) renderer.setStage(scheduledStage);
                output.setVolume(beforeGain, 0);
                output.setVolume(scheduledGain(), fadeSec / 3);
                output.setFade(1f, fadeSec);
            }
            return;
        }
        if (scheduledStage == null) return;
        boolean alone = !AudioOutput.anyPlaying();
        open();
        scheduledRun = true;
        scheduledSet = set;
        output.setVolume(scheduledGain(), VOLUME_TIME_CONSTANT_SEC);
        output.fadeFrom(0f, 1f, fadeSec);
        renderer.setPoolSet(set, false);
        renderer.setStage(scheduledStage);
        report();
        if (!SoundscapePlaybackService.sourceChanged(context, true)) {
            PlaybackLog.add("music schedule: the system refused the playback service");
            scheduledRun = false;
            close();
            report();
            return;
        }
        DeviceVolume.runEntered(context, true, alone);
    }

    /**
     * THE ONE TRANSITION PATH of the music: every change of what it plays
     * (a pick, a scheduled run, a new song set, an audition, a song handed
     * back) is `atSilence`, which makes ALL of the change at once (the
     * renderer's cut, MusicRenderer.cutTo, together with any new volume and
     * soundstage), and goes through here, so how it is heard is decided once:
     * whatever is heard fades out over `outSec` (OutputLane.fadeOutThen),
     * and in the silence the lane is held silent, the change is made, and the
     * new audio rises over `inSec` from its own first frame
     * (OutputLane.enter). Nothing heard (paused, faded out) or
     * `fromSilence`: the silence is already there. A change made while
     * audio was heard landed at three moments (the volume at once, the
     * soundstage spliced into the old song, the cut later), each heard as a
     * spike or a stutter. The lengths are docs/fades.md's.
     *
     * A pick of the listener's own (`dip` false: no volume or soundstage
     * changes with it) is made at once while music is heard: the renderer's
     * cut lands at the splice, across its INSTANT crossfade, as a tap must
     * be answered.
     */
    private void change(Runnable atSilence, boolean fromSilence, boolean dip, double outSec, double inSec) {
        if (!dip && !fromSilence && output.audibleNow()) {
            atSilence.run();
            output.setFade(1f, Fades.SHORT_SEC);
            return;
        }
        Runnable enter = () -> {
            DeviceVolume.atSilence();
            boolean wasPaused = output.isPaused();
            if (wasPaused && !channelOn() && !scheduledRun) {
                // Stays paused: the change is made now, and rendered again when played (OutputLane.enter).
                atSilence.run();
                return;
            }
            output.enter(inSec, atSilence);
            if (wasPaused) {
                // A stream that ran out while paused starts the pool's next pick, as play does.
                renderer.resume();
                report();
                SoundscapePlaybackService.sourceChanged(context, true);
            }
        };
        if (fromSilence || !output.audibleNow()) {
            enter.run();
            return;
        }
        OutputLane lane = output;
        lane.fadeOutThen(outSec, () -> {
            synchronized (MusicSession.this) {
                if (output == lane) enter.run();
                else DeviceVolume.atSilence();
            }
        });
    }

    /** A song of the listener's own: jumped into, so an instant fade-in (docs/fades.md). */
    private void change(Runnable rendererChange, boolean fromSilence) {
        change(rendererChange, fromSilence, false, Fades.INSTANT_SEC, Fades.INSTANT_SEC);
    }

    /** The run's gain: its entry's, trimmed for a phone held louder than the entry wants (DeviceVolume.trim). */
    private float scheduledGain() {
        return scheduledVolume * DeviceVolume.trim(context, scheduledDevice);
    }

    /**
     * THE LONG CROSSFADE of the music (docs/fades.md): the pair playing
     * fades out from `fromGain` (its gain at the phone's volume as it now
     * stands) over `fadeSec` and closes, while a fresh renderer and lane play
     * the run's `set` and rise over the same span, so the change is
     * complete when the fade is. Two streams, because one renderer only
     * cuts.
     */
    private Retiring crossfadeTo(Integer set, double fadeSec, float fromGain) {
        Retiring old = retire(fromGain, fadeSec);
        open();
        output.setVolume(scheduledGain(), 0);
        output.crossfadeIn(fadeSec);
        renderer.setPoolSet(set, false);
        if (scheduledStage != null) renderer.setStage(scheduledStage);
        report();
        return old;
    }

    /** Hand the current pair over to fade out from `fromGain` over `fadeSec` and close; the session then has none. */
    private Retiring retire(float fromGain, double fadeSec) {
        MusicRenderer oldRenderer = renderer;
        OutputLane oldLane = output;
        renderer = null;
        output = null;
        oldLane.setVolume(fromGain, 0);
        final Retiring[] self = new Retiring[1];
        // Posted to the main thread by the lane once its fade has reached
        // silence (OutputLane.fadeOutThen): the lane is silent when it goes.
        Runnable closer = () -> {
            synchronized (MusicSession.this) {
                // A timer's handover may still be undone, silent already or not (a halt silences it early):
                // it closes when the timer runs out (timerExpired).
                if (handoverFrom == self[0] || !retiring.remove(self[0])) return;
                closeLater(oldRenderer, oldLane);
            }
        };
        self[0] = new Retiring(oldRenderer, oldLane, closer);
        retiring.add(self[0]);
        oldLane.fadeOutThen(fadeSec, closer);
        return self[0];
    }

    /** End every crossfade under way at once: what was fading out goes by the instant fade-out (a fade-out to nothing). */
    private void dropRetiring() {
        handoverFrom = null;
        // Each closes once its instant fade has reached silence (retire's closer).
        for (Retiring old : retiring) old.lane.fadeOutThen(Fades.INSTANT_SEC, old.closer);
    }

    /** A scheduled run's whole change, made in silence (change): its soundstage, its volume, then its set's first song. */
    private void scheduledChange(Integer set, boolean skip) {
        if (scheduledStage != null) renderer.setStage(scheduledStage);
        output.setVolume(scheduledGain(), 0);
        renderer.setPoolSet(set, skip);
    }

    /**
     * Hear the entry being edited: its song set (null for none: silence) at
     * `gain` through `stageJson`, faded in over the short switch fade as a
     * change of song is. An edit of it under way changes only what changed.
     */
    synchronized void audition(Integer set, float gain, String stageJson) {
        double fade = Fades.SHORT_SEC;
        if (!auditioning) {
            auditioning = true;
            auditionReturn = output != null && !scheduledRun ? new ListenerMusic(heardId, heardSeconds, !output.isPaused()) : released;
            released = null;
        }
        handler.removeCallbacks(endScheduledRun);
        dropRetiring();
        scheduledVolume = gain;
        // The audition sets the phone exactly (DeviceVolume.audition): no trim.
        scheduledDevice = -1f;
        if (stage == null) stage = storedStage();
        scheduledStage = stageJson != null ? stageJson : stage;
        if (set == null) {
            if (output == null || output.isPaused()) return;
            if (scheduledRun) {
                output.setFade(0f, Fades.INSTANT_SEC);
                return;
            }
            held = true;
            output.pause();
            report();
            return;
        }
        if (output == null) {
            if (scheduledStage == null) return;
            open();
            scheduledRun = true;
            scheduledSet = set;
            output.setVolume(scheduledVolume, VOLUME_TIME_CONSTANT_SEC);
            output.fadeFrom(0f, 1f, fade);
            renderer.setPoolSet(set, false);
            renderer.setStage(scheduledStage);
            report();
            if (!SoundscapePlaybackService.sourceChanged(context, true)) {
                scheduledRun = false;
                close();
                report();
            }
            return;
        }
        boolean newSet = !scheduledRun || !set.equals(scheduledSet);
        held = false;
        scheduledRun = true;
        scheduledSet = set;
        if (newSet) change(() -> scheduledChange(set, true), false, true, Fades.INSTANT_SEC, Fades.SHORT_SEC);
        else {
            // The same entry edited: its volume glides, its soundstage is spliced in.
            if (scheduledStage != null) renderer.setStage(scheduledStage);
            output.setVolume(scheduledVolume, VOLUME_TIME_CONSTANT_SEC);
            output.setFade(1f, fade);
        }
    }

    /** The audition ends: the listener's music it took over comes back where it was (playing or paused), or the schedule's run, or silence. */
    synchronized void endAudition() {
        if (!auditioning) return;
        auditioning = false;
        dropRetiring();
        ListenerMusic back = auditionReturn;
        auditionReturn = null;
        double fade = Fades.SHORT_SEC;
        if (held) {
            // Held where it was: it carries on from there.
            held = false;
            output.enter(fade, null);
            // A song the pool lost meanwhile gives way to its next pick, as on play.
            renderer.resume();
            report();
            return;
        }
        if (output == null) {
            // What a long pause or the last process left waits for play again.
            if (back != null) {
                showReleased(back);
                warmUp();
                report();
            }
            return;
        }
        if (back != null && !back.playing && !scheduledRun && java.util.Objects.equals(back.songId, heardId)) {
            // Paused, and nothing was played over it.
            keepPlace(true);
            report();
            return;
        }
        if (back == null) {
            if (!scheduledRun) {
                output.setFade(1f, fade);
                return;
            }
            // A run due now plays on; otherwise this one fades out and ends.
            applySchedule(Fades.INSTANT_SEC);
            return;
        }
        scheduledRun = false;
        scheduledSet = null;
        Runnable handBack = () -> {
            renderer.setPoolSet(null, false);
            if (stage != null) renderer.setStage(stage);
            output.setVolume(volume, 0);
            if (back.songId != null) renderer.playAt(back.songId, back.seconds);
        };
        if (!back.playing) {
            // Paused before: it pauses on what it had, which is cued under the pause.
            output.pause();
            output.setFade(1f, 0);
            handBack.run();
        } else if (back.songId != null) {
            change(handBack, false, true, Fades.INSTANT_SEC, Fades.SHORT_SEC);
        } else {
            renderer.setPoolSet(null, false);
            if (stage != null) renderer.setStage(stage);
            output.setVolume(volume, VOLUME_TIME_CONSTANT_SEC);
            output.setFade(1f, fade);
        }
        report();
    }

    /** The listener starts the music held by an audition: it is theirs from here, and the audition hands nothing back. */
    private void takeBackHeld() {
        if (!held) return;
        held = false;
        auditionReturn = null;
    }

    /** Paused during an audition (a control outside the app, the timer): what the audition hands back is paused too. */
    private void returnPaused() {
        held = false;
        if (auditionReturn != null) auditionReturn = new ListenerMusic(auditionReturn.songId, auditionReturn.seconds, false);
    }

    /** The catalog's entry of the song `id`, or null. */
    org.json.JSONObject song(int id) {
        return document().songs().get(id);
    }

    /**
     * THE TIMER (SoundscapeSession's) ends the listener's music with the
     * soundscape: it fades out over the timer's fade, and is paused when the
     * timer runs out, as by the listener's own pause (the song and the place
     * in it stay), handing over to the schedule's music if a run is due.
     * A scheduled run is the schedule's and is left alone.
     */
    synchronized void timerFade(double fadeSec, long endsAtMillis) {
        if (output == null || scheduledRun) return;
        SoundscapeSchedule.Event run = auditioning ? null : SoundscapeSchedule.load(context).musicRunAt(endsAtMillis);
        if (run == null || run.setId == null || output.isPaused()) {
            output.setFade(0f, fadeSec);
            return;
        }
        // A run takes over when the timer ends: the long crossfade into it, finished at the timer's end (docs/fades.md).
        if (stage == null) stage = storedStage();
        scheduledVolume = run.volume;
        scheduledDevice = run.deviceVolume;
        scheduledStage = run.stage != null ? run.stage : stage;
        if (scheduledStage == null) {
            output.setFade(0f, fadeSec);
            return;
        }
        scheduledRun = true;
        scheduledSet = run.setId;
        // Crossfaded into rather than entered from silence: the phone stays where it is, and the run's gain is set for that.
        if (run.entryId != null) DeviceVolume.holdAsIs(context, run.entryId);
        handoverFrom = crossfadeTo(run.setId, fadeSec, volume);
    }

    /** The timer's fade was undone (a pause, a new timer, a change of soundscape): back to full, the listener's music taken back from a handover. */
    synchronized void timerFadeUndone() {
        if (handoverFrom != null) {
            Retiring back = handoverFrom;
            handoverFrom = null;
            // Its closer, if already posted, finds it gone; setFade below abandons one still waiting.
            retiring.remove(back);
            // The run's stream goes, the listener's comes back from where its fade got to.
            retire(scheduledGain(), Fades.INSTANT_SEC);
            renderer = back.renderer;
            output = back.lane;
            output.setVolume(volume, 0);
            output.setFade(1f, Fades.SHORT_SEC);
            scheduledRun = false;
            scheduledSet = null;
            DeviceVolume.releaseAsIs(context);
            report();
            return;
        }
        if (output == null || scheduledRun) return;
        output.setFade(1f, Fades.SHORT_SEC);
    }

    synchronized void timerExpired() {
        if (handoverFrom != null) {
            // Already crossfaded into the run, which simply plays on.
            Retiring over = handoverFrom;
            handoverFrom = null;
            over.lane.fadeOutThen(Fades.INSTANT_SEC, over.closer);
            report();
            return;
        }
        if (auditioning) returnPaused();
        if (output == null || scheduledRun) return;
        pause();
        // A run due takes over paused music.
        applySchedule(SoundscapeSession.HANDOVER_FADE_SEC);
    }

    private synchronized void endScheduledRun() {
        if (!scheduledRun) return;
        stop();
    }

    private void setStoredStage(String stageJson) {
        if (stageJson.equals(stage)) return;
        stage = stageJson;
        // Behind the change: a write waits for the disk, and the sound would wait with it.
        WRITER.execute(() -> write(STAGE_FILE, stageJson));
    }

    /** Whether the listener's own music plays: not paused, and not a scheduled run (DeviceVolume). */
    synchronized boolean listenerPlays() {
        return handoverFrom != null || held || (output != null && !scheduledRun && !output.isPaused());
    }

    /** Whether a scheduled run plays. */
    synchronized boolean runPlays() {
        return output != null && scheduledRun;
    }

    /** Whether there is music, playing or paused, in the mix (the service and its controls follow it). */
    synchronized boolean isActive() {
        return output != null && (channelOn() || scheduledRun);
    }

    /** The song heard, for the notification: its title, else its file's name; "Music" with none. */
    synchronized String title() {
        org.json.JSONObject song = heardEntry();
        if (song == null) return "Music";
        String title = song.optString("title", "");
        if (!title.isEmpty()) return title;
        String path = android.net.Uri.decode(song.optString("filePath", ""));
        return path.substring(path.lastIndexOf('/') + 1);
    }

    /** The heard song's catalog entry (musicLibrary.ts's CatalogSong: title, artist, album, durationSec), or null. */
    synchronized org.json.JSONObject heardEntry() {
        if (heardId == null) return null;
        org.json.JSONObject song = document().songs().get(heardId);
        if (song == null) return null;
        // What the catalog lacks (a song whose tags the page has not read yet), from the file itself.
        org.json.JSONObject tags = fileTags.get(heardId);
        if (tags == null) return song;
        try {
            org.json.JSONObject merged = new org.json.JSONObject(song.toString());
            for (String key : new String[] { "title", "artist", "album", "durationSec" }) {
                if (merged.optString(key, "").trim().isEmpty() || (key.equals("durationSec") && merged.optDouble(key, 0) <= 0)) {
                    if (tags.has(key)) merged.put(key, tags.get(key));
                }
            }
            return merged;
        } catch (org.json.JSONException unreadable) {
            return song;
        }
    }

    /**
     * The file tags of the songs last started (MusicRenderer.Listener.onFileTags), for what the catalog lacks:
     * a few, since the renderer starts decoding the next song before the one heard has ended.
     */
    private final java.util.Map<Integer, org.json.JSONObject> fileTags = new java.util.LinkedHashMap<Integer, org.json.JSONObject>() {
        @Override protected boolean removeEldestEntry(java.util.Map.Entry<Integer, org.json.JSONObject> eldest) {
            return size() > 4;
        }
    };

    /**
     * The embedded covers of the songs whose tags were read (the next one is read ahead), at most
     * three: the song heard, the one decoding, the one prepared. Never recycled here, since a
     * media session may still be showing one that was evicted.
     */
    private final java.util.Map<Integer, android.graphics.Bitmap> covers = new java.util.LinkedHashMap<Integer, android.graphics.Bitmap>() {
        @Override protected boolean removeEldestEntry(java.util.Map.Entry<Integer, android.graphics.Bitmap> eldest) {
            return size() > 3;
        }
    };

    /**
     * Whether the song heard can be shown whole: one is heard and its file was read for tags and cover
     * (onFileTags, which answers for every song started, with nothing found as much as with a cover).
     */
    synchronized boolean heardComplete() {
        return heardId != null && fileTags.containsKey(heardId);
    }

    /** The heard song's embedded cover, or null (none, not read yet, or nothing heard): the lock screen shows the logo. */
    synchronized android.graphics.Bitmap heardCover() {
        return heardId == null ? null : covers.get(heardId);
    }

    /** How far into the heard song the music is now, in seconds (the last report carried to the playhead). */
    synchronized double heardPosition() {
        if (heardId == null) return 0;
        if (output == null) return heardSeconds;
        // Where play carries on from: what the page is told (report) and what is kept (keepPlace).
        if (output.isPaused()) return playheadSeconds();
        return heardSeconds + (double) Math.max(0, output.heardFrame() - heardFrame) / output.sampleRate;
    }

    /** Drops the covers of music that is over: nothing shows them, and they are up to three bitmaps. */
    synchronized void releaseCovers() {
        if (output == null) covers.clear();
    }

    /** What the music's output is doing, for the app's Debugging section. */
    synchronized String diagnostics() {
        String failure = lastFailure == null ? "" : " Last failure: " + lastFailure;
        if (output == null) return "No music output open." + failure;
        return failure.trim() + (failure.isEmpty() ? "" : " | ") + "Song " + heardId + " at " + Math.round(heardSeconds) + " s, session volume " + volume + "; lane: " + output.diagnostics();
    }

    synchronized boolean isPlaying() {
        return held || (output != null && !output.isPaused());
    }

    /**
     * THE WARM RENDERER (the ready stock, Joe 2026-11-29). While the app is
     * in the foreground with the music channel in, a renderer is kept open
     * and PAUSED with the pool's first pick decoded and rendered ahead into
     * its silent lane, so play from stopped is a resume: no sandbox start,
     * no room build, no file open on the press. An open app may hold what
     * playing holds; in the background, a renderer nobody has heard
     * (paused, `unheard`, not a scheduled run) is released.
     */
    private boolean foreground = false;
    /** Whether nothing of the current renderer has been heard yet. */
    private boolean unheard = true;

    synchronized void setForeground(boolean inFront) {
        foreground = inFront;
        followRelease();
        if (inFront) {
            warmUp();
            return;
        }
        if (renderer != null && output.isPaused() && unheard && !scheduledRun && !auditioning) {
            // The song cued under the pause waits for the next renderer, as before this one.
            if (heardId != null) released = new ListenerMusic(heardId, heardSeconds, false);
            close();
        }
    }

    /**
     * THE RENDERER IS READY BEFORE PLAY, whenever the app is in front: the
     * sandbox, the catalog and the stage (its room) take about a second to
     * build, which a first play or a first song chosen otherwise waits on.
     * Whatever the music channel's switch says: a song chosen switches the
     * channel in and plays at once, and a warm renderer is silent and paused
     * (open(true)). Closed again in the background if nothing was played
     * (setForeground).
     */
    private void warmUp() {
        if (!foreground || renderer != null) return;
        if (stage == null) stage = storedStage();
        if (stage == null) return;
        open(true);
        // Cued under the pause, so play resumes it.
        cueReleased();
        renderer.setStage(stage);
    }

    /**
     * THE RELEASE OF A LONG PAUSE: music paused in the background for
     * SoundscapeSession.PAUSE_STOP_MS (the soundscape's own pause limit) lets
     * its renderer, decoder and sandbox go, so a phone that is not playing
     * holds none of it. The song and where it was paused are kept, shown as
     * paused, and played from there by the next play, resume or warm renderer
     * (cueReleased); a song chosen, an audition or a stop takes them over.
     */
    private ListenerMusic released = null;
    private final Runnable releasePause = this::releasePause;
    /** Whether releasePause is posted. */
    private boolean releaseArmed = false;

    /** Arms or disarms the release as the state now calls for it; called from report(), told only of a change. */
    private void followRelease() {
        boolean wanted = !foreground && output != null && output.isPaused() && heardId != null && !scheduledRun && !auditioning;
        if (wanted == releaseArmed) return;
        releaseArmed = wanted;
        if (wanted) handler.postDelayed(releasePause, SoundscapeSession.PAUSE_STOP_MS);
        else handler.removeCallbacks(releasePause);
    }

    private synchronized void releasePause() {
        releaseArmed = false;
        if (foreground || output == null || !output.isPaused() || heardId == null || scheduledRun || auditioning) return;
        double seconds = playheadSeconds();
        released = new ListenerMusic(heardId, seconds, false);
        heardSeconds = seconds;
        close();
        report();
        SoundscapePlaybackService.sourceChanged(context, false);
    }

    /** A song chosen with no renderer open: the renderer play() opens starts with it (choose). */
    private Integer cueOnOpen = null;
    /** Whether `cueOnOpen` is the listener's own pick (`choose`). */
    private boolean pickedOnOpen = false;

    /** The song a long pause released, cued as the first song of the renderer just opened (before its stage is sent). */
    private void cueReleased() {
        if (released == null || renderer == null) return;
        if (released.songId != null) {
            renderer.cueFirst(released.songId, released.seconds);
            showReleased(released);
        }
        released = null;
    }

    /** `music` is what is shown, paused where it was, and what the next renderer opens with. */
    private void showReleased(ListenerMusic music) {
        released = music;
        heardId = music.songId;
        heardSeconds = music.seconds;
        // The seconds run on from the lane's playhead as it is now, not as the last lane's was.
        heardFrame = output == null ? 0 : output.playheadFrame();
    }

    /** How far into the heard song the lane's playhead is, in seconds. */
    private double playheadSeconds() {
        return heardSeconds + (double) (output.playheadFrame() - heardFrame) / output.sampleRate;
    }

    /** The place on disk (MusicPlace), as last written; null for none. */
    private MusicPlace writtenPlace;

    /** Writes where the listener's own music is: `now`, or once it has moved far enough (MusicPlace.isDue). */
    private void keepPlace(boolean now) {
        if (heardId == null || scheduledRun || auditioning) return;
        double seconds = output == null ? heardSeconds : playheadSeconds();
        if (!now && !MusicPlace.isDue(writtenPlace, heardId, seconds)) return;
        writtenPlace = new MusicPlace(heardId, seconds);
        MusicPlace.write(context, writtenPlace);
    }

    private void open() {
        open(false);
    }

    /** A renderer and its lane; `paused`, the lane is silent from its first frame (warmUp). */
    private void open(boolean paused) {
        // The renderer reads the lane's playhead and the lane wakes the
        // renderer as it plays: each needs the other, so the lane's listener
        // reaches the renderer through the field.
        output = AudioOutput.openLane(() -> {
            MusicRenderer current = renderer;
            if (current != null) current.wake();
        });
        output.setEntrant(() -> {
            MusicRenderer current = renderer;
            if (current != null) current.reEnter();
        });
        output.refillInBursts(false);
        unheard = true;
        // Paused before the volume is set, so its gain never leaves silence.
        if (paused) output.pause();
        output.setVolume(volume, VOLUME_TIME_CONSTANT_SEC);
        output.setResponsive(spectrumBands > 0);
        // A renderer's reports count only while it is the current one: one
        // being closed can still be mid-callback, blocked on this session's
        // lock while close() waits for its thread, and would otherwise report
        // its song over the new renderer's, or close the new renderer on its
        // own failure.
        final MusicRenderer[] self = new MusicRenderer[1];
        renderer = self[0] = new MusicRenderer(context, output, catalog(), rotation(), new MusicRenderer.Listener() {
            @Override
            public void onHeard(Integer songId, double seconds, long frame) {
                synchronized (MusicSession.this) {
                    if (renderer != self[0]) return;
                    // A new song, or a jump within one (a seek): the notification and the lock
                    // screen's position follow. Between those the system runs the position on itself.
                    boolean sameSong = java.util.Objects.equals(songId, heardId);
                    double expected = heardSeconds + (double) (frame - heardFrame) / output.sampleRate;
                    // Indexed here, off the main thread, before the refresh reads it.
                    if (!sameSong) document().songs();
                    if (!sameSong || Math.abs(seconds - expected) > SEEK_NOTICED_SEC) SoundscapePlaybackService.refreshIfRunning();
                    heardId = songId;
                    heardSeconds = seconds;
                    heardFrame = frame;
                    if (songId != null) unheard = false;
                    keepPlace(false);
                    report();
                }
            }

            @Override
            public void onSpectrum(String batchesJson) {
                Listener current;
                synchronized (MusicSession.this) {
                    if (renderer != self[0]) return;
                    current = listener;
                }
                if (current != null) current.onSpectrum(batchesJson);
            }

            @Override
            public void onRotation(String rotationJson) {
                Listener current;
                synchronized (MusicSession.this) {
                    // A renderer fading out (a long crossfade) or closing no longer moves the order.
                    if (renderer != self[0]) return;
                    MusicSession.this.rotationJson = rotationJson;
                    current = listener;
                }
                if (current != null) current.onRotation(rotationJson);
                // In order, after every earlier write; a later report supersedes it on disk.
                WRITER.execute(() -> write(ROTATION_FILE, rotationJson));
            }

            @Override
            public void onFileTags(int songId, org.json.JSONObject tags, android.graphics.Bitmap cover) {
                synchronized (MusicSession.this) {
                    if (renderer != self[0]) return;
                    // Taken out first, so the last reads are the ones kept (MusicRenderer.TAGS_KEPT counts on it).
                    fileTags.remove(songId);
                    fileTags.put(songId, tags);
                    covers.remove(songId);
                    if (cover != null) covers.put(songId, cover);
                }
                SoundscapePlaybackService.refreshIfRunning();
            }

            @Override
            public void onRanOut(int songId) {
                synchronized (MusicSession.this) {
                    if (renderer != self[0] || output == null) return;
                    // Paused as onPoolEmptied pauses, but the song stays the
                    // song, from its beginning: the next play starts it again.
                    output.pauseAndEmpty();
                    heardId = songId;
                    heardSeconds = 0;
                    heardFrame = output.playheadFrame();
                    keepPlace(true);
                    report();
                }
                SoundscapePlaybackService.refreshIfRunning();
                SoundscapePlaybackService.sourceChanged(context, false);
            }

            @Override
            public void onPoolEmptied() {
                synchronized (MusicSession.this) {
                    if (renderer != self[0] || output == null) return;
                    // A pause's fade, so nothing clicks, and then nothing of the
                    // song left queued, so no later play hears it again; the song
                    // heard is gone from the screen.
                    output.pauseAndEmpty();
                    heardId = null;
                    heardSeconds = 0;
                    report();
                }
                SoundscapePlaybackService.refreshIfRunning();
                SoundscapePlaybackService.sourceChanged(context, false);
            }

            @Override
            public void onQueue(String json) {
                synchronized (MusicSession.this) {
                    if (renderer != self[0] || json.equals(queueJson)) return;
                    queueJson = json;
                }
                SoundscapePlaybackService.refreshIfRunning();
            }

            @Override
            public void onCatalogEdited(String catalogJson) {
                Listener current;
                CatalogDocument next = CatalogDocument.of(catalogJson);
                next.songs();
                synchronized (MusicSession.this) {
                    if (renderer != self[0]) return;
                    keep(next);
                    current = listener;
                }
                SoundscapePlaybackService.refreshIfRunning();
                SoundscapePlaybackService.catalogChanged();
                if (current != null) current.onCatalog(catalogJson);
            }

            @Override
            public void onFailure(String message, Integer unopenedSong) {
                Listener current;
                synchronized (MusicSession.this) {
                    if (renderer != self[0]) return;
                    lastFailure = message;
                    PlaybackLog.add("music session: " + message);
                    if (unopenedSong != null) {
                        // The song it was picked over may still be heard: faded out, not cut off.
                        if (output.audibleNow()) retire(volume, Fades.INSTANT_SEC);
                        heardId = null;
                    }
                    close();
                    // The page hears that nothing plays: its play button
                    // follows the reports, and was left showing pause.
                    report();
                    current = listener;
                }
                SoundscapePlaybackService.sourceChanged(context, false);
                if (current != null) current.onFailure(message, unopenedSong);
            }
        });
        if (spectrumBands > 0) renderer.setSpectrum(spectrumBands);
    }

    /** The queue while a renderer plays (musicSandbox.ts's musicQueueJson: `{ title, songs }`), "{}" otherwise. */
    private String queueJson = "{}";

    /** The song heard, or null. */
    synchronized Integer heardSong() {
        return heardId;
    }

    synchronized String queue() {
        return queueJson;
    }

    /** Playback menu edits must leave a paused or muted track that way. */
    synchronized boolean editFromPlayback(String editJson) {
        if (renderer == null) return false;
        renderer.editCatalog(editJson);
        return true;
    }

    /** Unlike a playback menu edit, choosing a set or filter from Browse starts music. */
    synchronized void editCatalog(String editJson) {
        // The rules run in the renderer, so the music has to be in the mix for
        // the edit to land at all: with its channel out, an edit was dropped.
        // Asking for music from the car switches it in, as a song tapped in the app does.
        setChannel(true);
        if (renderer == null || output.isPaused()) start();
        if (renderer != null) renderer.editCatalog(editJson);
    }

    private void close() {
        queueJson = "{}";
        held = false;
        handoverFrom = null;
        for (Retiring old : retiring) closeLater(old.renderer, old.lane);
        retiring.clear();
        if (renderer != null) closeLater(renderer, output);
        renderer = null;
        output = null;
    }

    /**
     * Closes a renderer and then its lane on CLOSER, never on the caller's
     * thread: MusicRenderer.close waits (up to a second) for the renderer's
     * thread, which may itself be waiting for this session's lock in a
     * report. Closed under that lock on the main thread, the two waited on
     * each other for the whole second and the screen froze with them. A
     * renderer closing late is harmless: its reports are ignored once it is
     * not the current one (open), and its lane goes after it, in order.
     */
    static void closeLater(MusicRenderer closing, OutputLane lane) {
        CLOSER.execute(() -> {
            closing.close();
            if (lane != null) lane.close();
        });
    }

    private static final java.util.concurrent.ExecutorService CLOSER = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "music-closer");
        thread.setDaemon(true);
        return thread;
    });

    /** Report what is heard as it stands now, for a page that has just begun to listen. */
    synchronized void tell() {
        report();
    }

    /**
     * Reports what is heard now: the song and seconds last reported, carried
     * to the playhead as it stands (a pause between two reports), so the
     * page can run the clock on from a consistent pair.
     */
    private void report() {
        followTimer();
        followRelease();
        if (listener == null) return;
        if (output == null) {
            listener.onHeard(heardId, heardSeconds, heardFrame, 0, false, false, System.nanoTime());
            return;
        }
        long frame = output.playheadFrame();
        double seconds = heardId == null ? 0 : playheadSeconds();
        boolean playing = isPlaying();
        listener.onHeard(heardId, seconds, frame, output.sampleRate, playing, playing && !held && !AudioOutput.isHalted(), output.heardNanos(frame));
    }

    /** Whether SoundscapeSession was last told the listener's music plays. */
    private boolean toldTimer = false;

    /** The timer counts the listener's music too (SoundscapeSession.musicChanged); told on a change only, posted so the two sessions' locks are never held together. */
    private void followTimer() {
        // A handover under way is still the listener's music until the timer ends.
        boolean now = listenerPlays();
        if (now == toldTimer) return;
        toldTimer = now;
        handler.post(() -> SoundscapeSession.get(context).musicChanged(now));
    }

    /**
     * The soundstage last played, or, when none was ever stored (a fresh
     * install, or an update started from Android Auto or the widget before
     * the page has run), the factory default the page would start with,
     * written into the assets at build time by scripts/writeFactoryLibrary.ts.
     * Never null while that asset ships, so no play is refused for want of a stage.
     */
    private String storedStage() {
        String stored = read(STAGE_FILE, null);
        if (stored != null) return stored;
        try (java.io.InputStream in = context.getAssets().open("factory-music-stage.json")) {
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int count; (count = in.read(buffer)) > 0; ) bytes.write(buffer, 0, count);
            return bytes.toString("UTF-8");
        } catch (java.io.IOException missing) {
            return null;
        }
    }

    private String read(String name, String fallback) {
        File file = new File(context.getFilesDir(), name);
        if (!file.exists()) return fallback;
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] bytes = new byte[(int) file.length()];
            int offset = 0;
            while (offset < bytes.length) {
                int read = in.read(bytes, offset, bytes.length - offset);
                if (read < 0) break;
                offset += read;
            }
            return new String(bytes, 0, offset, StandardCharsets.UTF_8);
        } catch (IOException error) {
            return fallback;
        }
    }

    private void write(String name, String text) {
        File target = new File(context.getFilesDir(), name);
        File sibling = new File(context.getFilesDir(), name + ".tmp");
        try (FileOutputStream out = new FileOutputStream(sibling)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (IOException error) {
            return;
        }
        if (!sibling.renameTo(target)) sibling.delete();
    }
}
