package com.thockdown.soundscapes;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The soundscape that is heard, for the whole process: one per process,
 * outliving the web page, the activity and the plugin, so the notification
 * and lock-screen controls work while the web page's JavaScript is paused,
 * and the schedule plays with the app closed.
 *
 * TWO THINGS DECIDE WHAT IS HEARD, and this class is the only place they are
 * combined:
 * - REGULAR MODE (Regular): STOPPED, PLAYING the soundscape the listener
 *   chose, or PAUSED on it. PLAYING OVERRULES the schedule; PAUSED is
 *   silence kept ready to resume, and does not hold the schedule back.
 * - THE SCHEDULE (SoundscapeSchedule): on or off, and, when on, the
 *   soundscape its current run plays, if one is under way (`scheduled`).
 * What is heard: regular PLAYING plays the chosen soundscape; PAUSED is
 * silence; STOPPED hands over to the schedule -- its run's soundscape, or
 * nothing at all, which ends the session (no service, no notification).
 * The SOURCE says which of the two is being heard, for the notification and
 * for the app's schedule button.
 *
 * The rules that move regular mode, from any client:
 * - choosing a soundscape (in the app, or next/previous) PLAYS it;
 * - play/pause toggles between PLAYING and PAUSED; pausing what the schedule
 *   plays makes it regular mode PAUSED on that soundscape, so pause always
 *   silences, and play resumes it. The LISTENER's pause (controlPause, from
 *   the app's transport, the visualizer's orb or the media controls) during
 *   a scheduled run SWITCHES THE SCHEDULE OFF, visibly, as its own button
 *   would (SoundscapePlaybackService.pauseAll): a pause that let the run
 *   carry on would not silence, and a pause that held the run back would be
 *   a blocker the listener cannot see. There is no stop button: buttons
 *   show what a press will do, and a stop would be a pause that looks the
 *   same;
 * - STOPPED is reached by closing the app (the notification's dismissal
 *   too), the timer's end when a scheduled run takes over there, or a
 *   pause left for PAUSE_STOP_MS, which ends
 *   the silent session rather than keep a notification up for it;
 * - while regular mode PLAYS, the schedule is suspended; a run that BEGINS
 *   while it is paused takes over (applyScheduleEvents), and so does a run
 *   under way when the schedule is switched on;
 * - THE TIMER (timer.ts): with a duration set, regular mode plays that long
 *   from when a soundscape was started, switched to or resumed, a pause
 *   ending the countdown, and then is PAUSED, as by the listener's own
 *   pause, or hands over to the scheduled run in force. It is silent
 *   at its end, having faded out over the fade it was handed -- or, when a
 *   scheduled run will be playing then, crossfaded into it over that fade,
 *   so the run is at full strength exactly at the timer's end.
 * The schedule's changes fade by the same rule: each event carries its fade
 * (schedule.ts), a stop or a switch fading out the entry that ends so it is
 * silent at its end time (the alarm comes that much early), a start fading
 * its entry in. A STOP hands over faster, over HANDOVER_FADE_SEC: the
 * listener asked for it.
 *
 * CLIENTS. The web page (BackgroundAudioPlugin) plays, pauses, stops,
 * configures and sets the volume, and publishes the soundscapes next and
 * previous step through, each with the configuration the engine would send
 * for it. The media controls (the service) and the schedule (its alarm)
 * act here directly; only their changes are REPORTED (Listener), since a
 * change the page made is one it knows -- a stop's outcome is returned to
 * it instead (state()) -- and echoing the page's own changes back would race
 * its next one. The page also asks for the state when it comes back to the
 * foreground.
 *
 * THE LIST IS STORED (LIBRARY_PREFERENCES), with the soundscape the page was
 * last on, because a client other than the page may ask for it before the
 * page has run since the process started: Android Auto browses the list and
 * plays from it through the service (SoundscapePlaybackService, a
 * MediaBrowserService) with the app never opened. Choosing from that list
 * (controlPlayFrom), play with nothing heard (controlPlay) and next/previous
 * therefore all OPEN a session when there is none, playing the soundscape
 * chosen, the one last heard, or the first.
 */
final class SoundscapeSession {
    enum Regular { STOPPED, PLAYING, PAUSED }

    /** What is heard: the listener's choice, the schedule, or nothing. */
    enum Source { REGULAR, SCHEDULE, NONE }

    interface Listener {
        /** A media control, the schedule or the system changed what is heard. */
        void onChanged(State state);
        /**
         * The timer's countdown started or ended (`endsAtMs` as in State). Sent for the page's own changes too:
         * it carries only the countdown, which the page cannot know, never
         * what is heard, so it cannot race the page's next request.
         */
        void onCountdown(long endsAtMs);
        void onFailure(String message);
        /** The visualizer's view of the soundscape (SoundscapeRenderer.VisualsSink), while it asks for one (`setVisuals`). */
        void onVisuals(String visualsJson, long playheadFrame, int sampleRate, long heardNanos);
    }

    static final class State {
        final Regular regular;
        final Source source;
        /** The soundscape heard or paused on: an entry's id, or null. */
        final String currentId;
        final boolean scheduleEnabled;
        /** When what is heard ends (wall clock, ms): the timer's end, or the scheduled run's next change; -1 for none. */
        final long endsAtMs;
        /** The soundscape's channel: switched out, the session plays on silent. */
        final boolean channel;

        State(Regular regular, Source source, String currentId, boolean scheduleEnabled, long endsAtMs, boolean channel) {
            this.channel = channel;
            this.regular = regular;
            this.source = source;
            this.currentId = currentId;
            this.scheduleEnabled = scheduleEnabled;
            this.endsAtMs = endsAtMs;
        }

        /** The same in what it says is heard; when it ends follows from that and is not compared. */
        boolean sameAs(State other) {
            return regular == other.regular && source == other.source
                && java.util.Objects.equals(currentId, other.currentId) && scheduleEnabled == other.scheduleEnabled
                && channel == other.channel;
        }
    }

    static final class Entry {
        final String id;
        final String name;
        /** A ConfigureMessage as JSON, exactly as the engine would send it. */
        final String configuration;

        final String icon;

        Entry(String id, String name, String configuration) {
            this(id, name, configuration, "");
        }

        Entry(String id, String name, String configuration, String icon) {
            this.icon = icon;
            this.id = id;
            this.name = name;
            this.configuration = configuration;
        }
    }

    /** A volume or setting edited: applied at once, over a short glide (docs/fades.md). */
    private static final double VOLUME_TIME_CONSTANT_SEC = Fades.timeConstantFor(Fades.SHORT_SEC);
    /** The listener stops regular mode while schedule playback is due: it takes over over the long fade. */
    static final double HANDOVER_FADE_SEC = Fades.LONG_SEC;
    /** How long a pause holds before it becomes a stop, ending the silent session. */
    static final long PAUSE_STOP_MS = 30L * 60 * 1000;
    private static final String LIBRARY_PREFERENCES = "soundscape-library";
    private static final String LIBRARY_KEY = "library";
    private static final String CHANNEL_KEY = "channel";
    private static SoundscapeSession instance;

    private final Context context;
    private Listener listener;
    private OutputLane output;
    /** Volatile: the output's writer thread reads it without the session's lock, which close() holds while joining that thread. */
    private volatile SoundscapeRenderer renderer;
    private Regular regular = Regular.STOPPED;
    /** The timer (timer.ts): how long regular mode plays, in seconds, 0 for no end, and the fade it ends over. */
    private double timerSec = 0;
    private double timerFadeSec = 0;
    /** The countdown: the duration it started from (ms), -1 for none; measured to `timerDeadline` (elapsedRealtime). */
    private long timerLeftMs = -1;
    private long timerDeadline = 0;
    private Runnable timerFade = null;
    private Runnable timerEnd = null;
    /** Whether the countdown's fade-out has begun on the output, to be undone if the countdown is. */
    private boolean timerFading = false;
    /**
     * The scheduled soundscape the countdown is crossfading into, or null:
     * a run in effect when the timer ends is faded in over the timer's fade,
     * finishing at its end, rather than after it from silence.
     */
    private Entry timerHandover = null;
    /**
     * The schedule's current run's soundscape, or null: outside a run, or the
     * schedule off. READ FROM THE STORED SCHEDULE by settle(), never carried
     * from event to event: the process may have been restarted since the run
     * began, and the entries may have been changed under it.
     */
    private Entry scheduled = null;
    /** The gain the run under way plays the soundscape at: its entry's, never the listener's volume or channel switch. */
    private float scheduledVolume = 1f;
    /** The phone volume the run under way's entry wants (a slider position, -1 unset): its gain is trimmed by what the phone holds above it (DeviceVolume.trim). */
    private float scheduledDevice = -1f;
    /**
     * THE AUDITION: a schedule entry being edited, heard while it is (the
     * Schedules tab's dock), overruling everything else; null when none.
     * `audition` is its soundscape, null for an entry that plays none, which
     * is heard as silence.
     */
    private boolean auditioning = false;
    private Entry audition = null;
    private float auditionVolume = 1f;
    private List<Entry> entries = Collections.emptyList();
    /** The soundscape regular mode plays or is paused on. */
    private String regularId = null;
    /**
     * The name of what regular mode plays, as the page published it: the
     * page may be playing unsaved settings, which are no entry, so its name
     * has to come from here.
     */
    private String regularName = null;
    private float masterVolume;
    /**
     * Set when the page's engine opens its playback from silence (play), and
     * taken by the configuration it sends right after (configure), which IS
     * the entry: the one render of the soundscape the page asks for, entered
     * from silence or crossed to from what is heard (the schedule's). The
     * engine always sends its configuration right after opening
     * (SoundscapeEngine.start). Entering on the open with the configuration
     * stored here and then restarting on the page's rendered every play
     * twice, the first one thrown away.
     */
    private boolean awaitingEntry = false;
    /** The end of a fade-out that ends the session, while one is under way. */
    private Runnable pendingEnd = null;
    /** The stop a pause becomes after PAUSE_STOP_MS, while paused. */
    private Runnable pauseStop = null;
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());

    private SoundscapeSession(Context context) {
        this.context = context.getApplicationContext();
        // Until the web page publishes it: the schedule may start a session
        // with no web page at all.
        SoundscapeSchedule schedule = SoundscapeSchedule.load(this.context);
        masterVolume = schedule.masterVolume;
        followSchedule(schedule);
        loadLibrary();
    }

    static synchronized SoundscapeSession get(Context context) {
        if (instance == null) instance = new SoundscapeSession(context);
        HomeWidget.remember(context);
        return instance;
    }

    synchronized void setListener(Listener listener) {
        this.listener = listener;
    }

    synchronized void clearListener(Listener listener) {
        if (this.listener == listener) this.listener = null;
        // With no page there is nothing to draw: the renderer stops computing for it.
        if (this.listener == null) setVisuals(0, false);
    }

    /** What the visualizer asks of the soundscape, kept for a renderer opened later. */
    private int spectrumBands = 0;
    private boolean signals = false;

    /** The visualizer's spectrum of the soundscape in `bands` log bands (0 for none), and its signals or not. */
    synchronized void setVisuals(int bands, boolean withSignals) {
        spectrumBands = bands;
        signals = withSignals;
        if (renderer != null) renderer.setVisuals(bands, withSignals, this::visuals);
    }

    private void visuals(String visualsJson, long playheadFrame, int sampleRate, long heardNanos) {
        Listener current;
        synchronized (this) {
            current = listener;
        }
        if (current != null) current.onVisuals(visualsJson, playheadFrame, sampleRate, heardNanos);
    }

    // --- State, read by the service and the plugin ---

    synchronized State state() {
        SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
        long endsAt = -1;
        if (manualPlaying() && timerLeftMs >= 0) {
            endsAt = System.currentTimeMillis() + (timerDeadline - android.os.SystemClock.elapsedRealtime());
        } else if (source() == Source.SCHEDULE) {
            endsAt = schedule.nextChangeMillis();
        }
        return new State(regular, source(), currentId(), schedule.enabled, endsAt, channelOn());
    }

    synchronized Source source() {
        if (regular != Regular.STOPPED) return Source.REGULAR;
        return scheduled != null && output != null ? Source.SCHEDULE : Source.NONE;
    }

    /** Whether anything is heard (the notification's play/pause control). */
    synchronized boolean isAudible() {
        return output != null && (auditioning || regular == Regular.PLAYING || (regular == Regular.STOPPED && scheduled != null));
    }

    /** Whether the soundscape is actually heard: audible, with its channel switched into the mix (a scheduled run ignores the switch). */
    synchronized boolean isHeard() {
        return isAudible() && (channelOn() || auditioning || regular == Regular.STOPPED);
    }

    synchronized boolean isActive() {
        return output != null;
    }

    /** Whether the listener's own choice is heard (regular mode playing), as opposed to the schedule's run (DeviceVolume). */
    synchronized boolean listenerPlays() {
        return regular == Regular.PLAYING && isHeard();
    }

    // --- The channel ---

    /**
     * THE SOUNDSCAPE'S CHANNEL: whether it is part of the mix. Switched out,
     * the session still plays (its timer, its place in the schedule), but
     * SILENT, every volume given to the output passing through heard(), and
     * an output at volume 0 renders nothing (OutputLane, UNHEARD): switched
     * back in, it carries on from where it was. Kept here, not in the page, because the car and the
     * notification act with the page paused: this is the one record of it,
     * which the page's toggle follows (State.channel).
     */
    private Boolean channel = null;

    synchronized boolean channelOn() {
        if (channel == null) channel = preferences().getBoolean(CHANNEL_KEY, true);
        return channel;
    }

    private float heard(float volume) {
        return channelOn() ? volume : 0f;
    }

    /**
     * The gain the output plays at: a scheduled run's own (its entry's mix,
     * which neither the listener's volume nor the channel switch reaches),
     * otherwise the listener's volume through their channel switch.
     */
    private float outputVolume() {
        if (auditioning) return auditionVolume;
        return regular == Regular.STOPPED && scheduled != null ? scheduledGain() : heard(masterVolume);
    }

    /** The run's gain: its entry's, trimmed for a phone held louder than the entry wants (DeviceVolume.trim). */
    private float scheduledGain() {
        return scheduledVolume * DeviceVolume.trim(context, scheduledDevice);
    }

    /**
     * Switch the channel in or out of the mix (the page's toggle or the
     * car's), and `announce` the outcome to the page only when the page did
     * not ask, as controlPause does. The page's switch-in during a playing
     * mix asks for play and the channel together (mixTransport.ts's
     * switchSoundscapeChannel); its play reaches this session only once the
     * engine has opened its playback, so an echo of the channel carried the
     * regular mode from BEFORE that play, the page followed it back to
     * paused, and the soundscape stayed silent until the next play.
     */
    synchronized void setChannel(boolean on, boolean announce) {
        PlaybackLog.add("soundscape session: channel " + on + " (was " + channelOn() + ", audible " + isAudible() + ")");
        if (channelOn() == on) return;
        channel = on;
        preferences().edit().putBoolean(CHANNEL_KEY, on).apply();
        if (output != null && isAudible()) {
            float gain = outputVolume();
            if (!on && gain == 0f) output.muteChannel();
            else output.setVolume(gain, VOLUME_TIME_CONSTANT_SEC);
        }
        refreshService();
        if (announce) report();
    }

    synchronized String selectedScene() {
        return regularId == null ? DEFAULT_SOUNDSCAPE_ID : regularId;
    }

    // Runs inside a Transport request (TransportContractTest).
    synchronized void restoreScene(String id) {
        Entry entry = find(id);
        if (entry != null && !id.equals(regularId)) choose(entry);
        else controlPlay();
    }

    // Restore the selection without starting a paused player or resetting its timer.
    synchronized void restorePhoneScene(String id) {
        Entry entry = find(id);
        if (entry == null || id.equals(regularId)) return;
        regularId = entry.id;
        regularName = entry.name;
        if (regular == Regular.PLAYING && output != null) {
            change(entry.configuration, Fades.INSTANT_SEC, Fades.SHORT_SEC, false);
        } else if (regular == Regular.PAUSED) {
            // The paused renderer still owns the car scene. Reopen on the next play.
            setRegular(Regular.STOPPED);
            settle(HANDOVER_FADE_SEC, Fades.INSTANT_SEC);
        }
        saveLibrary();
        report();
        HomeWidget.changed();
    }

    synchronized String currentId() {
        return regular == Regular.STOPPED && scheduled != null ? scheduled.id : regularId;
    }

    /** "Soundscape: <name>" for whatever is heard, regular or scheduled; "Soundscape" when the name is unknown. */
    synchronized String title() {
        String name = name();
        return !name.isEmpty() ? "Soundscape: " + name : "Soundscape";
    }

    /** The name of whatever is heard, regular or scheduled; empty when unknown. */
    synchronized String name() {
        String id = currentId();
        Entry entry = find(id);
        String name = entry != null ? entry.name : (id == null || id.equals(regularId) ? regularName : null);
        return name == null ? "" : name;
    }

    /** The soundscapes next and previous step through: what Android Auto browses. */
    synchronized List<Entry> entries() {
        return entries;
    }

    // --- From the web page ---

    /** The soundscapes next and previous step through, the one the page is on, and the listener's volume. */
    synchronized void publish(List<Entry> published, String current, String currentName, float volume) {
        entries = new ArrayList<>(published);
        if (regular != Regular.STOPPED || current != null || currentName != null) {
            regularId = current;
            regularName = currentName;
        }
        masterVolume = volume;
        saveLibrary();
        SoundscapePlaybackService.libraryChanged();
        // What the schedule plays is not reached by the page's engine, which
        // is closed then: its volume is followed here.
        if (source() == Source.SCHEDULE) output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
        refreshService();
    }

    /**
     * The configuration last given to the output, whoever chose it, or null
     * with none: the same one again is no change. Every change of soundscape
     * made away from the page comes back from it once as the page's own
     * (its engine follows the session), and taken for a new pick it faded the
     * soundscape out and in a second time and restarted the timer.
     */
    private String inForce = null;

    /** Regular mode PLAYING (the engine opened its playback): its first configuration, which follows, enters it (awaitingEntry). */
    synchronized void play() {
        PlaybackLog.add("soundscape session: play (regular " + regular + ", channel " + channelOn() + ")");
        cancelPendingEnd();
        // Already playing (the page opening its engine again over a session
        // that played on, after a return to the app): carried on as it is.
        if (regular == Regular.PLAYING) return;
        setRegular(Regular.PLAYING);
        startCountdown();
        awaitingEntry = true;
        refreshService();
    }

    /**
     * Regular mode PAUSED (the engine closed its playback); only from
     * PLAYING -- a listener's pause that came first (controlPause) stands.
     * The engine also closes for reasons that are not the listener's (a
     * silent soundscape, its channel switched out), so this never touches
     * the schedule.
     */
    synchronized void pause() {
        PlaybackLog.add("soundscape session: pause (regular " + regular + ")");
        if (regular != Regular.PLAYING || output == null) return;
        setRegular(Regular.PAUSED);
        output.pause();
        refreshService();
    }

    /** From the page's engine: `transitionSec` 0 for a settings change, else a change of soundscape crossfaded that long. */
    synchronized void configure(String configuration, double transitionSec) {
        if (regular != Regular.PLAYING || auditioning) return;
        if (awaitingEntry) {
            awaitingEntry = false;
            enter(configuration);
            return;
        }
        if (renderer == null) return;
        // The page following a change made here (a preset, next from the car)
        // sends the soundscape it finds: the one in force already.
        if (configuration.equals(inForce)) return;
        inForce = configuration;
        // A change of soundscape is a new play: the timer counts from it.
        if (transitionSec > 0) startCountdown();
        // A change of soundscape: instant out, short in (docs/fades.md).
        if (transitionSec > 0) change(configuration, Fades.INSTANT_SEC, Fades.SHORT_SEC, false);
        else renderer.configure(configuration);
    }

    /** The engine's volume: regular mode's alone. A fade-out it sends while handing over must not silence the schedule. */
    synchronized void setVolume(float volume, double timeConstantSec) {
        if (output != null && regular == Regular.PLAYING && !auditioning) output.setVolume(heard(volume), timeConstantSec);
    }

    synchronized float listenerGain() { return masterVolume; }

    synchronized void setListenerGain(float gain) {
        masterVolume = gain;
        setVolume(gain, VOLUME_TIME_CONSTANT_SEC);
        saveLibrary();
    }

    synchronized int timerSeconds() { return (int) timerSec; }

    // --- From the media controls and the system ---

    /** The soundscape played when none was chosen: the first factory soundscape (soundscape.ts's DEFAULT_SOUNDSCAPE_PREFERENCES). */
    private static final String DEFAULT_SOUNDSCAPE_ID = "stormy-night";

    synchronized void controlPlay() {
        if (output == null || pendingEnd != null) {
            // Nothing is heard and there is no session, or only the end of a run fading out,
            // which is not to be paused or resumed: play what was heard last, else
            // the factory default (Stormy Night), else the first soundscape published.
            Entry entry = find(regularId);
            if (entry == null) entry = find(DEFAULT_SOUNDSCAPE_ID);
            if (entry == null && !entries.isEmpty()) entry = entries.get(0);
            if (entry != null) choose(entry);
            return;
        }
        if (regular != Regular.PAUSED) return;
        setRegular(Regular.PLAYING);
        fadeIn(Fades.SHORT_SEC);
        startCountdown();
        // The page may have faded the output to silence before it paused it.
        output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
        refreshService();
        report();
    }

    /**
     * The listener's pause, which always silences: what the schedule plays
     * becomes regular mode, paused on it. Switching the schedule off for it
     * is the caller's (SoundscapePlaybackService.pauseAll), since the music's
     * run has to be handed over first. Returns the outcome, and `announce`s
     * it to the page only when the page did not ask (a media control): an
     * echo of the page's own request could land after its next one.
     */
    synchronized State controlPause(boolean announce) {
        // `scheduled` is what is HEARD, kept by settle(): read before the
        // schedule was switched off, the stored schedule would say nothing is.
        if (isAudible()) {
            if (regular == Regular.STOPPED) {
                regularId = scheduled.id;
                regularName = scheduled.name;
            }
            cancelPendingEnd();
            setRegular(Regular.PAUSED);
            output.pause();
            refreshService();
        }
        if (announce) report();
        return state();
    }

    /** Step `direction` (+1 or -1) through the published soundscapes, wrapping: choosing one plays it. */
    synchronized void controlSkip(int direction) {
        if (entries.isEmpty()) return;
        int index = indexOf(currentId());
        int next = index < 0
            ? (direction > 0 ? 0 : entries.size() - 1)
            : Math.floorMod(index + direction, entries.size());
        choose(entries.get(next));
    }

    /**
     * Step `direction` through the soundscapes as the dashboard picks one
     * (the home-screen widget): while one is heard the next crossfades in,
     * as controlSkip; otherwise it is only chosen, and play starts it.
     */
    synchronized void controlStep(int direction) {
        if (isHeard()) {
            controlSkip(direction);
            return;
        }
        if (entries.isEmpty()) return;
        int index = indexOf(regularId);
        Entry entry = entries.get(index < 0
            ? (direction > 0 ? 0 : entries.size() - 1)
            : Math.floorMod(index + direction, entries.size()));
        regularId = entry.id;
        regularName = entry.name;
        saveLibrary();
        report();
        HomeWidget.changed();
    }

    /** A soundscape chosen by id (Android Auto's list): play it. */
    synchronized void controlPlayFrom(String id) {
        Entry entry = find(id);
        if (entry == null) return;
        if (!channelOn()) setChannel(true, true);
        choose(entry);
    }

    /** Regular mode PLAYING `entry`, opening a session if there is none. */
    private void choose(Entry entry) {
        cancelPendingEnd();
        regularId = entry.id;
        regularName = entry.name;
        setRegular(Regular.PLAYING);
        startCountdown();
        if (output == null) {
            open(entry);
            output.fadeFrom(0f, 1f, Fades.SHORT_SEC);
        } else {
            change(entry.configuration, Fades.INSTANT_SEC, Fades.SHORT_SEC, false);
        }
        output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
        saveLibrary();
        refreshService();
        report();
    }

    /** The notification dismissed, or the app being closed: regular mode stops; the schedule carries on. */
    synchronized void controlStop() {
        setRegular(Regular.STOPPED);
        settle(HANDOVER_FADE_SEC, Fades.INSTANT_SEC);
        report();
    }

    // --- From the schedule ---

    /** The schedule changed (turned on or off, or its entries edited), or the device rebooted: apply its state at this moment. */
    synchronized void applyScheduleState(boolean wasOn) {
        State before = state();
        SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
        SoundscapeSchedule.Event current = schedule.current();
        // A run that begins while paused is heard, as at the schedule's alarm
        // (applyScheduleEvents): switched on under a run, or an entry added or
        // edited so that it covers this moment. `scheduled` is still the run
        // the last settle found, so null there means none was under way.
        if (regular == Regular.PAUSED && scheduledNow(schedule) != null && (!wasOn || scheduled == null)) setRegular(Regular.STOPPED);
        // Turned on in a run: it fades in over its fade. Turned off: what it
        // played goes like a stop, which the listener asked for.
        double fade = !schedule.enabled ? HANDOVER_FADE_SEC
            : current != null ? current.fadeSec : Fades.INSTANT_SEC;
        settle(fade, fade);
        // Reported even when the page changed the schedule, since what is
        // heard, and from which source, is the session's to work out -- but
        // only when that changed. The page sends the schedule on every edit
        // of a soundscape, and a report of a state the page already caused
        // lands in the middle of its own requests: the session paused for a
        // silent soundscape reported PAUSED after the page had asked to play
        // again, and the page took that as the listener pausing, so a channel
        // turned on after a reset stayed silent until the next edit.
        if (!state().sameAs(before)) report();
    }

    /**
     * The schedule's alarm: its events have begun, the latest taking
     * `fadeSec`. Regular mode PLAYING suspends the schedule, which then
     * changes nothing; PAUSED does not -- a run that begins takes over.
     */
    synchronized void applyScheduleEvents(double fadeSec) {
        if (regular == Regular.PAUSED && scheduledNow(SoundscapeSchedule.load(context)) != null) setRegular(Regular.STOPPED);
        settle(fadeSec, fadeSec, true);
        report();
    }

    // --- The audition ---

    /**
     * Hear `entry` at `volume` (AUDITION above): an instant fade-out of
     * whatever was heard, then a short fade-in (docs/fades.md); an
     * edit of the entry under way changes only what it changed (a new
     * volume glides, a new soundscape crossfades). `entry` null is an entry
     * playing no soundscape: silence.
     */
    synchronized void audition(Entry entry, float volume) {
        Entry before = audition;
        boolean first = !auditioning;
        auditioning = true;
        audition = entry;
        auditionVolume = volume;
        cancelPendingEnd();
        if (entry == null) {
            if (output != null && !output.isPaused()) output.setFade(0f, Fades.INSTANT_SEC);
        } else if (output == null) {
            open(entry);
            output.fadeFrom(0f, 1f, Fades.SHORT_SEC);
        } else if (first || before == null || !before.configuration.equals(entry.configuration) || !output.audibleNow()) {
            change(entry.configuration, Fades.INSTANT_SEC, Fades.SHORT_SEC, false);
        } else {
            // The same soundscape, edited only in its volume: it glides.
            output.setFade(1f, Fades.SHORT_SEC);
            output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
        }
        refreshService();
        if (first) report();
    }

    /**
     * The audition ends: back to what was heard before it, over the same
     * short fade -- the listener's soundscape playing, or paused (faded out,
     * then paused on it), or the schedule's run, or silence.
     */
    synchronized void endAudition() {
        if (!auditioning) return;
        auditioning = false;
        audition = null;
        if (regular == Regular.STOPPED || output == null) {
            settle(Fades.SHORT_SEC, Fades.INSTANT_SEC);
            report();
            return;
        }
        Entry own = find(regularId);
        if (regular == Regular.PLAYING && own != null) {
            change(own.configuration, Fades.INSTANT_SEC, Fades.SHORT_SEC, false);
        } else if (regular == Regular.PLAYING) {
            output.setFade(1f, Fades.SHORT_SEC);
            output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
        } else if (!output.isPaused()) {
            output.setFade(0f, Fades.INSTANT_SEC);
            main.postDelayed(() -> {
                synchronized (SoundscapeSession.this) {
                    if (auditioning || regular != Regular.PAUSED || output == null) return;
                    output.pause();
                    output.setFade(1f, 0);
                    output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
                }
            }, Math.round(Fades.INSTANT_SEC * 1000));
        }
        refreshService();
        report();
    }

    // --- The timer ---

    /** The timer, from the page: `seconds` 0 for none. Changed while playing, it counts again from now. */
    synchronized long countdownMillis() {
        return manualPlaying() && timerLeftMs >= 0
            ? Math.max(0, timerDeadline - android.os.SystemClock.elapsedRealtime()) : -1;
    }

    synchronized void setTimer(double seconds, double fadeSec) {
        setTimer(seconds, fadeSec, false);
    }

    synchronized void setTimer(double seconds, double fadeSec, boolean restart) {
        if (!restart && timerSec == seconds && timerFadeSec == fadeSec) return;
        timerSec = Math.max(0, seconds);
        timerFadeSec = Math.max(0, fadeSec);
        saveLibrary();
        if (manualPlaying()) startCountdown();
    }

    /**
     * Whether the listener's music plays (MusicSession, not a scheduled run).
     * THE TIMER limits manual playback, which is regular mode playing or the
     * listener's music playing: either keeps it counting, music alone
     * included.
     */
    private boolean musicPlaying = false;

    private boolean manualPlaying() {
        return regular == Regular.PLAYING || musicPlaying;
    }

    /**
     * The listener's music started (true) or paused or stopped (false). With
     * regular mode not playing, the countdown follows it: a start begins the
     * whole duration, as a soundscape's start does; anything else ends it.
     */
    synchronized void musicChanged(boolean playing) {
        if (playing == musicPlaying) return;
        musicPlaying = playing;
        if (regular == Regular.PLAYING) return;
        if (playing) {
            startCountdown();
        } else {
            clearCountdownCallbacks();
            timerLeftMs = -1;
            reportCountdown();
        }
    }

    /** A play begins (a start, or a change of soundscape): the whole duration again, or none. */
    private void startCountdown() {
        clearCountdownCallbacks();
        timerLeftMs = timerSec > 0 ? Math.round(timerSec * 1000) : -1;
        runCountdown();
    }

    /** Count the duration down while playing: fade out over the timer's fade (or what is left of it), then stop. */
    private void runCountdown() {
        clearCountdownCallbacks();
        if (timerLeftMs < 0 || !manualPlaying()) {
            reportCountdown();
            return;
        }
        long now = android.os.SystemClock.elapsedRealtime();
        timerDeadline = now + timerLeftMs;
        // A run due when the timer ends takes over by the LONG crossfade, finished at the timer's end
        // (docs/fades.md), whatever fade the timer has on its own.
        boolean runAfter = SoundscapeSchedule.load(context).runEvent(System.currentTimeMillis() + timerLeftMs) != null;
        long fadeMs = Math.round((runAfter ? Math.max(timerFadeSec, Fades.LONG_SEC) : timerFadeSec) * 1000);
        timerFade = () -> Transport.request(context, Transport.Source.TIMER, Transport.Intent.TIMER, "fade", () -> {
            synchronized (SoundscapeSession.this) {
                timerFade = null;
                long left = timerDeadline - android.os.SystemClock.elapsedRealtime();
                if (left <= 0) return;
                // The fade is made in the MIX, which is heard the output's lead later, and the timer's end
                // pauses with the device buffer dropped (OutputLane.pause): a fade ending in the mix at the
                // deadline was cut off by that drop with its last stretch still unheard. So it ends in the
                // mix one lead early, and is heard reaching silence as the timer runs out.
                double fadeSec = Math.max(Fades.INSTANT_SEC, (left / 1000.0) - AudioOutput.mixLeadSec());
                // The music the listener plays ends with the timer, over the same fade.
                long endsAt = System.currentTimeMillis() + left;
                main.post(() -> MusicSession.get(context).timerFade(fadeSec, endsAt));
                if (regular != Regular.PLAYING || output == null || renderer == null) return;
                Entry next = SoundscapeSchedule.load(context).playingAt(System.currentTimeMillis() + left);
                if (next != null) {
                    // Unheard there is nothing to cross from: the run starts when the timer ends (timerExpired).
                    if (outputVolume() <= 0f) return;
                    inForce = next.configuration;
                    renderer.transition(next.configuration, fadeSec);
                    timerHandover = next;
                } else {
                    output.setFade(0f, fadeSec);
                    timerFading = true;
                }
            }
        });
        timerEnd = () -> Transport.request(context, Transport.Source.TIMER, Transport.Intent.TIMER, "end", () -> {
            synchronized (SoundscapeSession.this) {
                timerEnd = null;
                timerExpired();
            }
        });
        // Started one output lead early, so the whole fade is heard before the timer's end (see timerFade).
        long leadMs = Math.round(AudioOutput.mixLeadSec() * 1000);
        main.postDelayed(timerFade, Math.max(0, timerLeftMs - fadeMs - leadMs));
        main.postDelayed(timerEnd, timerLeftMs);
        reportCountdown();
    }

    private void reportCountdown() {
        if (listener == null) return;
        State now = state();
        listener.onCountdown(now.endsAtMs);
    }

    private void clearCountdownCallbacks() {
        // A fade-out under way is undone: the play goes on after all (or
        // is paused, and a resume fades in from silence regardless).
        if (timerFade == null && timerEnd != null) {
            // The fade had begun: the music's is undone with it (posted, as
            // every call into the music from here is, so the two sessions'
            // locks are never held together).
            main.post(() -> MusicSession.get(context).timerFadeUndone());
        }
        if (timerFading) {
            timerFading = false;
            if (output != null) output.setFade(1f, Fades.SHORT_SEC);
        }
        if (timerHandover != null) {
            timerHandover = null;
            // The crossfade into the schedule is turned back to what plays.
            Entry own = find(regularId);
            if (renderer != null && own != null) {
                inForce = own.configuration;
                renderer.transition(own.configuration, Fades.SHORT_SEC);
            }
        }
        if (timerFade != null) main.removeCallbacks(timerFade);
        if (timerEnd != null) main.removeCallbacks(timerEnd);
        timerFade = null;
        timerEnd = null;
    }

    /**
     * The timer ran out. With no scheduled run in force this is the same
     * event as the listener's pause: the output, silent by now, is paused,
     * and play carries on from there. A run in force takes over instead and
     * regular mode stops: the run has already been crossfaded in and carries
     * on, or, begun since the fade, rises from silence.
     */
    private void timerExpired() {
        if (!manualPlaying()) return;
        main.post(() -> MusicSession.get(context).timerExpired());
        if (regular != Regular.PLAYING) {
            // Music alone: it pauses (above), and the countdown with it.
            timerLeftMs = -1;
            musicPlaying = false;
            reportCountdown();
            return;
        }
        Entry handedTo = timerHandover;
        timerHandover = null;
        if (handedTo != null) {
            // Already crossfaded into the run: it simply goes on, unless the
            // schedule has changed under the crossfade.
            setRegular(Regular.STOPPED);
            SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
            followSchedule(schedule);
            // Heard already: the phone stays where it is, and the run's gain is set for that.
            SoundscapeSchedule.Event current = scheduled == null ? null : schedule.current();
            if (current != null && current.entryId != null) DeviceVolume.holdAsIs(context, current.entryId);
            // Or the channel was switched out during it, which held it unfinished: the run then starts afresh.
            if (scheduled == null || !scheduled.id.equals(handedTo.id) || !output.audibleNow()) settle(Fades.SHORT_SEC, Fades.INSTANT_SEC);
            else output.setVolume(outputVolume(), VOLUME_TIME_CONSTANT_SEC);
            refreshService();
            report();
            return;
        }
        // Its fade-out is complete, not one to be undone when the countdown ends.
        timerFading = false;
        SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
        if (output != null && !schedule.runInForce()) {
            pause();
            report();
            return;
        }
        if (output != null) output.pause();
        setRegular(Regular.STOPPED);
        SoundscapeSchedule.Event current = schedule.current();
        double fade = current != null ? current.fadeSec : Fades.INSTANT_SEC;
        settle(fade, 0);
        report();
    }

    /** Follow the run `schedule` is in at this moment: its soundscape and the gain its entry plays it at. */
    private void followSchedule(SoundscapeSchedule schedule) {
        scheduled = scheduledNow(schedule);
        SoundscapeSchedule.Event current = scheduled == null ? null : schedule.current();
        scheduledVolume = current == null ? 1f : current.volume;
        scheduledDevice = current == null ? -1f : current.deviceVolume;
    }

    /** The soundscape of the run the stored schedule is in at this moment, or null. */
    private static Entry scheduledNow(SoundscapeSchedule schedule) {
        SoundscapeSchedule.Event current = schedule.enabled ? schedule.current() : null;
        return current == null || "stop".equals(current.kind) ? null : schedule.entry(current.presetId);
    }

    /**
     * Make what is heard follow regular mode and the schedule, after either
     * changed: with regular mode STOPPED, play the schedule's run -- fading
     * in from silence, or transitioning from whatever was heard -- or, with
     * no run, fade out and end: over `fadeSec` into the run, over
     * `endSec` into silence. Regular mode PLAYING or PAUSED is already what
     * is heard, and the schedule changes nothing.
     */
    private void settle(double fadeSec, double endSec) {
        settle(fadeSec, endSec, false);
    }

    /** settle(), the schedule's own change (`entryToEntry`, its alarm) crossfading a run from entry to entry. */
    private void settle(double fadeSec, double endSec, boolean entryToEntry) {
        // What the run heard so far plays at, at the phone's volume as it now stands (DeviceVolume.prepare may have raised it).
        Entry before = scheduled;
        float beforeGain = scheduledVolume * DeviceVolume.trim(context, scheduledDevice);
        followSchedule(SoundscapeSchedule.load(context));
        PlaybackLog.add("soundscape settle: scheduled " + (scheduled == null ? "none" : scheduled.id) + ", regular " + regular
            + ", output " + (output != null) + ", paused " + (output != null && output.isPaused()) + ", auditioning " + auditioning
            + ", fade " + fadeSec + " s");
        // The audition is heard until it ends, which settles again.
        if (auditioning) return;
        if (regular != Regular.STOPPED) {
            refreshService();
            return;
        }
        if (scheduled == null) {
            endSession(endSec);
            return;
        }
        cancelPendingEnd();
        boolean alone = !AudioOutput.anyPlaying();
        if (output == null) {
            open(scheduled);
            output.fadeFrom(0f, 1f, fadeSec);
            DeviceVolume.runEntered(context, false, alone);
        } else if (entryToEntry && before != null && output.audibleNow() && !output.isPaused()) {
            // ENTRY TO ENTRY (docs/fades.md): one run moving on is a crossfade
            // over the whole fade, finished at the new entry's start (the event
            // fires `fadeSec` early), the renderer crossing the voices and the
            // gain moving from the old entry's to the new one's over the same
            // span. The old entry's gain is first brought to what it is at the
            // phone's volume now, as the phone steps up under it.
            inForce = scheduled.configuration;
            renderer.transition(scheduled.configuration, fadeSec);
            output.setVolume(beforeGain, 0);
            output.setVolume(outputVolume(), fadeSec / 3);
        } else {
            // An entry following one at volume 0 has nothing to cross from: it rises alone over the whole fade.
            boolean follows = entryToEntry && before != null && !output.isPaused();
            change(scheduled.configuration, Fades.INSTANT_SEC, follows ? fadeSec : Fades.SHORT_SEC, false);
            DeviceVolume.runEntered(context, false, alone);
        }
        refreshService();
    }

    /** End the session: at once if nothing is heard, after a fade-out if something is. */
    private void endSession(double fadeSec) {
        if (output == null) return;
        if (output.isPaused()) {
            close();
            return;
        }
        if (pendingEnd != null) return;
        output.setFade(0f, fadeSec);
        pendingEnd = () -> {
            synchronized (SoundscapeSession.this) {
                pendingEnd = null;
                close();
                report();
            }
        };
        main.postDelayed(pendingEnd, Math.round(fadeSec * 1000));
        refreshService();
    }

    /** Resume a paused output, faded in from silence over `seconds`. */
    /**
     * THE ONE TRANSITION PATH of the soundscape (MusicSession.change is the
     * music's, by the same rule): something heard is crossed from by the
     * renderer over `seconds`, from its splice, the lane's gain only brought
     * back to full; nothing heard (paused, faded out) or `fromSilence`, the
     * lane is held silent and the new soundscape, started afresh, rises from
     * its own first frame (OutputLane.enter). Every change of what the
     * soundscape plays goes through here: a pick, the schedule, an audition.
     * Every one fades by docs/fades.md: what is heard fades out over
     * `outSec` (OutputLane.fadeOutThen; instant for every change but the
     * schedule's), and in the silence the volume is set and the new
     * soundscape rises over `inSec` from its own first frame, so the volume
     * never moves under audio that is heard.
     */
    private void change(String configuration, double outSec, double inSec, boolean fromSilence) {
        inForce = configuration;
        Runnable enter = () -> {
            DeviceVolume.atSilence();
            output.enter(outputVolume(), inSec, () -> renderer.restart(configuration));
        };
        if (fromSilence || !output.audibleNow()) {
            enter.run();
            return;
        }
        OutputLane lane = output;
        lane.fadeOutThen(outSec, () -> {
            synchronized (SoundscapeSession.this) {
                if (output == lane) enter.run();
                else DeviceVolume.atSilence();
            }
        });
    }

    /**
     * Regular mode's soundscape `configuration` becomes what is heard: a new
     * output rises from silence, a paused one is entered from silence with
     * it, and one heard (the schedule's) is crossed from, instant out and
     * short in (docs/fades.md).
     */
    private void enter(String configuration) {
        if (output == null) {
            open(new Entry(regularId, regularName, configuration));
            output.fadeFrom(0f, 1f, Fades.SHORT_SEC);
        } else {
            change(configuration, Fades.INSTANT_SEC, Fades.SHORT_SEC, output.isPaused());
        }
        refreshService();
    }

    private void fadeIn(double seconds) {
        output.enter(seconds, null);
    }

    /** An ending abandoned: something is to be heard after all. */
    private void cancelPendingEnd() {
        if (pendingEnd == null) return;
        main.removeCallbacks(pendingEnd);
        pendingEnd = null;
        if (output != null) output.setFade(1f, Fades.SHORT_SEC);
    }

    // --- Internals ---

    /** Move regular mode; leaving PLAYING ends the countdown. */
    private void setRegular(Regular next) {
        // Whatever moves regular mode ends a wait for the page's entry; play sets it again after this.
        awaitingEntry = false;
        if (pauseStop != null) {
            main.removeCallbacks(pauseStop);
            pauseStop = null;
        }
        if (next == Regular.PAUSED) {
            pauseStop = () -> {
                synchronized (SoundscapeSession.this) {
                    pauseStop = null;
                    if (regular != Regular.PAUSED) return;
                    setRegular(Regular.STOPPED);
                    settle(HANDOVER_FADE_SEC, Fades.INSTANT_SEC);
                    report();
                }
            };
            main.postDelayed(pauseStop, PAUSE_STOP_MS);
        }
        // The countdown runs while anything the listener started plays: the
        // listener's music, playing on, keeps it.
        boolean ends = next != Regular.PLAYING && !musicPlaying && timerLeftMs >= 0;
        if (ends) {
            clearCountdownCallbacks();
            timerLeftMs = -1;
        }
        regular = next;
        if (ends) reportCountdown();
    }

    private void open(Entry entry) {
        // The renderer reads the output's playhead and the output wakes the
        // renderer as it plays: each needs the other, so the output's
        // listener reaches the renderer through the field.
        output = AudioOutput.openLane(() -> {
            SoundscapeRenderer current = renderer;
            if (current != null) current.wake();
        });
        output.setEntrant(() -> {
            SoundscapeRenderer current = renderer;
            if (current != null) current.reEnter();
        });
        output.refillInBursts(true);
        output.holdWhileUnheard();
        // A new lane plays at volume 0 until told otherwise, and the page's
        // own volume message may already have come and gone (dropped while
        // there was no output), so every output opens at the gain it is to
        // be heard at. Callers once each set it after opening; the
        // listener's play (enter) did not, and a first play was silent
        // until a pause and play went through `change`, which does.
        output.setVolume(outputVolume(), 0);
        // A renderer's failure counts only while it is the current one: one
        // being closed can fail on its way out and must not end its successor.
        final SoundscapeRenderer[] self = new SoundscapeRenderer[1];
        renderer = self[0] = new SoundscapeRenderer(context, output, message -> failed(self[0], message));
        if (spectrumBands > 0 || signals) renderer.setVisuals(spectrumBands, signals, this::visuals);
        inForce = entry == null ? null : entry.configuration;
        if (entry != null) renderer.configure(entry.configuration);
    }

    private void failed(SoundscapeRenderer from, String message) {
        Listener current;
        synchronized (this) {
            if (renderer != from) return;
            setRegular(Regular.STOPPED);
            close();
            current = listener;
        }
        if (current != null) current.onFailure(message);
    }

    /** Close the output and the renderer and stop the service. */
    private void close() {
        inForce = null;
        if (renderer != null) {
            renderer.close();
            renderer = null;
        }
        if (output != null) {
            output.close();
            output = null;
        }
        // The service ends unless the music still plays; Android Auto may
        // keep it bound past the stop, and it leaves the foreground instead.
        SoundscapePlaybackService.sourceChanged(context, false);
    }

    private static final java.util.concurrent.ExecutorService WRITER = java.util.concurrent.Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "soundscape-state-writer");
        thread.setDaemon(true);
        thread.setPriority(Thread.MIN_PRIORITY);
        return thread;
    });
    /** A save is queued on WRITER and has not read the state yet: it will store this change too. */
    private boolean saveQueued = false;

    /**
     * Store the list and the soundscape last chosen, for a client that asks
     * before the page has run. Behind whatever changed, and once for changes
     * made together: the list holds every soundscape's whole configuration,
     * and building its text took longer than the change it followed.
     */
    private synchronized void saveLibrary() {
        if (saveQueued) return;
        saveQueued = true;
        WRITER.execute(this::storeLibrary);
    }

    private void storeLibrary() {
        List<Entry> entries;
        String regularId;
        String regularName;
        float masterVolume;
        double timerSec;
        double timerFadeSec;
        // The list is replaced, never changed in place, so the text is built outside the lock.
        synchronized (this) {
            saveQueued = false;
            entries = this.entries;
            regularId = this.regularId;
            regularName = this.regularName;
            masterVolume = this.masterVolume;
            timerSec = this.timerSec;
            timerFadeSec = this.timerFadeSec;
        }
        try {
            JSONArray array = new JSONArray();
            for (Entry entry : entries) {
                array.put(new JSONObject().put("id", entry.id).put("name", entry.name).put("icon", entry.icon).put("configuration", entry.configuration));
            }
            JSONObject json = new JSONObject().put("entries", array).put("masterVolume", (double) masterVolume);
            if (regularId != null) json.put("currentId", regularId);
            if (regularName != null) json.put("currentName", regularName);
            json.put("timerSec", timerSec).put("timerFadeSec", timerFadeSec);
            preferences().edit().putString(LIBRARY_KEY, json.toString()).apply();
        } catch (Exception ignored) {
            // JSONObject.put throws only for a non-finite number, which a volume is not.
        }
    }

    private void loadLibrary() {
        String stored = preferences().getString(LIBRARY_KEY, null);
        try {
            // Nothing published yet (a fresh install, or opened from Android
            // Auto before the app has run): the factory soundscapes, written
            // into the assets at build time by scripts/writeFactoryLibrary.ts.
            JSONObject json = new JSONObject(stored != null ? stored : factoryLibrary());
            JSONArray array = json.getJSONArray("entries");
            // Older builds could save an empty library before the first page publish.
            if (array.length() == 0) array = new JSONObject(factoryLibrary()).getJSONArray("entries");
            List<Entry> loaded = new ArrayList<>();
            for (int index = 0; index < array.length(); index += 1) {
                JSONObject entry = array.getJSONObject(index);
                loaded.add(new Entry(entry.getString("id"), entry.getString("name"), entry.getString("configuration"), entry.optString("icon", "")));
            }
            entries = loaded;
            regularId = json.optString("currentId", null);
            regularName = json.optString("currentName", null);
            masterVolume = (float) json.optDouble("masterVolume", masterVolume);
            timerSec = json.optDouble("timerSec", 0);
            timerFadeSec = json.optDouble("timerFadeSec", 0);
        } catch (Exception corrupt) {
            // Unreadable: as if never stored; the page's next publish replaces it.
        }
    }

    private String factoryLibrary() throws java.io.IOException {
        try (java.io.InputStream in = context.getAssets().open("factory-soundscapes.json")) {
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int read; (read = in.read(buffer)) > 0; ) bytes.write(buffer, 0, read);
            return bytes.toString("UTF-8");
        }
    }

    private SharedPreferences preferences() {
        return context.getSharedPreferences(LIBRARY_PREFERENCES, Context.MODE_PRIVATE);
    }

    private void report() {
        if (listener != null) listener.onChanged(state());
    }

    /**
     * Have the service redraw (it reads this state itself), starting it if
     * it is not running. Only starting it goes through the system: a
     * foreground service may not be STARTED from the background, except from
     * an exact alarm, and it is already running when the media controls are
     * pressed.
     */
    private void refreshService() {
        HomeWidget.changed();
        if (output == null) return;
        if (!SoundscapePlaybackService.sourceChanged(context, true)) {
            PlaybackLog.add("soundscape: the system refused the playback service");
            // Refused a start from the background: end rather than play with
            // no service to keep the process, or the listener, informed.
            setRegular(Regular.STOPPED);
            close();
            Listener current = listener;
            if (current != null) current.onFailure("Soundscape could not start in the background");
        }
    }

    /** An entry of the published list, or failing that of the schedule, which may name soundscapes outside it. */
    private Entry find(String id) {
        int index = indexOf(id);
        if (index >= 0) return entries.get(index);
        if (id == null) return null;
        if (scheduled != null && scheduled.id.equals(id)) return scheduled;
        return SoundscapeSchedule.load(context).entry(id);
    }

    private int indexOf(String id) {
        if (id == null) return -1;
        for (int index = 0; index < entries.size(); index += 1) {
            if (entries.get(index).id.equals(id)) return index;
        }
        return -1;
    }
}
