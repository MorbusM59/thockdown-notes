package com.thockdown.soundscapes;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioManager;

/**
 * THE PHONE'S OWN VOLUME (Android's media stream) while scheduled playback
 * or an audition plays: set to the entry's, so a run is heard at the
 * loudness it was mixed at whatever the phone was left at, and put back
 * when it ends -- unless the listener moved it during the run, in which case
 * their choice stands. Never changed on a re-sent schedule, so the
 * listener's own change during a run is not undone by an unrelated edit.
 *
 * WITHIN A RUN THE PHONE ONLY STEPS UP (docs/fades.md, "Phone volume"):
 * the run's first entry sets it; a later entry that wants it louder raises
 * it at the START of the crossfade into that entry, and one that wants it
 * quieter leaves it where it is. Every scheduled lane then plays at its
 * entry's gain times `trim` -- the difference between the phone volume
 * its entry wants and the one the phone holds, never above 1, so nothing
 * is boosted toward clipping. A raise is decided BEFORE the sessions make
 * their change (`prepare`, from the schedule's alarm), so the lanes' gains
 * already reflect it, and the phone itself steps when the audio mixed with
 * those gains reaches the ear (AudioOutput.mixLeadSec): the outgoing entry
 * is turned down in the mix by exactly what the phone turns it up, so a
 * chain of entries is heard at each entry's own loudness throughout.
 *
 * ONLY A RUN THAT IS HEARD, AND HEARD ALONE, MOVES THE PHONE (`runHeard`):
 * while the listener's own music or soundscape plays the schedule is held
 * back, or plays beside it, and the phone stays at their volume. When their
 * playback ends and the run takes over from silence, the phone is set then
 * (`runEntered`); when it is CROSSFADED into the run (the timer's end) there
 * is no silence to set it in, so the run takes the phone where it stands and
 * is trimmed for it (`holdAsIs`).
 *
 * Kept in SharedPreferences, because a run can begin and end with the app
 * closed and the process restarted between the two.
 */
final class DeviceVolume {
    private static final String PREFERENCES = "device-volume";
    /** The stream's index before the first entry set it; absent while nothing is set. */
    private static final String BEFORE = "before";
    /** The index this module last set, to tell the listener's own change from ours. */
    private static final String SET = "set";
    /** The entry it was last set for. */
    private static final String ENTRY = "entry";
    /** What ENTRY starts with when an audition set it. */
    private static final String AUDITION = "audition:";

    private DeviceVolume() {}

    /** Set the stream to `position` (a slider position, 0..1) for entry `entryId`, unless it was already set for it. */
    static synchronized void apply(Context context, String entryId, float position) {
        // None set yet (the page fills it from the phone at once): the phone is left as it is.
        if (position < 0) return;
        SharedPreferences prefs = preferences(context);
        if (entryId.equals(prefs.getString(ENTRY, null))) return;
        AudioManager audio = context.getSystemService(AudioManager.class);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int index = indexOf(position, max);
        SharedPreferences.Editor edit = prefs.edit().putString(ENTRY, entryId).putInt(SET, index);
        if (!prefs.contains(BEFORE)) edit.putInt(BEFORE, audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        edit.apply();
        try {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0);
        } catch (SecurityException doNotDisturb) {
            // Refused while Do Not Disturb holds the stream: it plays at the phone's volume.
        }
    }

    /** Nothing scheduled or auditioned plays any more: back to the volume before, unless the listener changed it since. */
    static synchronized void restore(Context context) {
        SharedPreferences prefs = preferences(context);
        if (!prefs.contains(BEFORE)) return;
        AudioManager audio = context.getSystemService(AudioManager.class);
        int before = prefs.getInt(BEFORE, 0);
        int set = prefs.getInt(SET, -1);
        prefs.edit().clear().apply();
        // A raise still waiting for the mix never reached the phone: the phone is still ours.
        boolean stepWaiting = pendingStep != null;
        if (stepWaiting) {
            MAIN.removeCallbacks(pendingStep);
            pendingStep = null;
        }
        if (!stepWaiting && audio.getStreamVolume(AudioManager.STREAM_MUSIC) != set) return;
        try {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, before, 0);
        } catch (SecurityException doNotDisturb) {
            // As above.
        }
    }

    /**
     * Follow the stored schedule at this moment: a run in force sets the
     * volume for its entry (the first entry exactly, a later one only
     * upward: `raiseFor`), none puts it back, and one held back by the
     * listener's own playback leaves it alone. Called wherever the schedule
     * is applied (its alarm, its edits, switching it on or off); an audition
     * under way owns the volume until it ends.
     */
    static void followSchedule(Context context) {
        boolean runHeard = runHeard(context);
        if (runNow(context) == null) musicBeside = soundscapeBeside = false;
        else if (!runHeard) {
            musicBeside = musicRunPlays(context);
            soundscapeBeside = soundscapeRunPlays(context);
        }
        // It sounds since before the listener's own playback stopped, at the phone's volume as it
        // stands: there was no silence to set the phone in. It steps from there at its next entry (`prepare`).
        boolean beside = (musicBeside && musicRunPlays(context)) || (soundscapeBeside && soundscapeRunPlays(context));
        if (runHeard && beside && !held(context)) return;
        followSchedule(context, runHeard);
    }

    /** Whether each channel's run, last it was looked at, played beside the listener's own playback; a run entered from silence since (`runEntered`) does not. */
    private static volatile boolean musicBeside = false;
    private static volatile boolean soundscapeBeside = false;

    /** followSchedule, told whether the run in force is heard (`runHeard`). */
    static void followSchedule(Context context, boolean runHeard) {
        if (auditioning) return;
        SoundscapeSchedule.Event run = runNow(context);
        // Not heard: what an audition set goes back; what the run itself set before the listener took over stays to its end.
        if (run == null || (!runHeard && setByAudition(context))) {
            inSilence(() -> restore(context));
            return;
        }
        if (!runHeard) return;
        if (held(context)) raiseFor(context, run);
        else inSilence(() -> apply(context, run.entryId, run.deviceVolume));
    }

    /**
     * A session, the music's or else the soundscape's, began playing the run from silence (its lock may be held):
     * next on the main thread, the run asks for the audio focus lost since
     * something last played, and the phone's volume follows the schedule.
     * Only `alone`, with nothing playing before it, does it ask: beside
     * something another app has silenced, it leaves that app the focus.
     */
    static void runEntered(Context context, boolean music, boolean alone) {
        MAIN.post(() -> {
            if (music) musicBeside = false;
            else soundscapeBeside = false;
            if (alone && runHeard(context)) AudioConnection.get(context).runEntered();
            followSchedule(context);
        });
    }

    /** Whether a scheduled run is heard and nothing of the listener's is. Never called with a session's lock held, nor this class's. */
    private static boolean runHeard(Context context) {
        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        if (music.listenerPlays() || soundscape.listenerPlays()) return false;
        return runSounds(context);
    }

    /** Whether a scheduled run plays, whatever plays beside it. Called as `runHeard` is. */
    private static boolean runSounds(Context context) {
        return musicRunPlays(context) || soundscapeRunPlays(context);
    }

    private static boolean musicRunPlays(Context context) {
        return MusicSession.get(context).runPlays();
    }

    private static boolean soundscapeRunPlays(Context context) {
        return SoundscapeSession.get(context).source() == SoundscapeSession.Source.SCHEDULE;
    }

    private static synchronized boolean setByAudition(Context context) {
        String entry = preferences(context).getString(ENTRY, null);
        return entry != null && entry.startsWith(AUDITION);
    }

    /**
     * The run's entry `entryId` takes the phone at the volume it has now,
     * unless a run holds it already: `trim` then turns the entry down for a
     * phone louder than it wants, later entries step it as within any run
     * (`raiseFor`), and the run's end finds nothing to put back.
     */
    static synchronized void holdAsIs(Context context, String entryId) {
        if (held(context)) return;
        int index = context.getSystemService(AudioManager.class).getStreamVolume(AudioManager.STREAM_MUSIC);
        preferences(context).edit().putInt(BEFORE, index).putInt(SET, index).putString(ENTRY, entryId).apply();
    }

    /** The crossfade into the run was undone before it was over: the phone, never moved, is the listener's again. */
    static synchronized void releaseAsIs(Context context) {
        SharedPreferences prefs = preferences(context);
        if (prefs.contains(BEFORE) && prefs.getInt(BEFORE, -1) == prefs.getInt(SET, -2)) prefs.edit().clear().apply();
    }

    /**
     * Before the sessions follow the schedule's alarm: a run already heard
     * that moves to an entry wanting the phone louder raises it now, so
     * the gains the sessions set for the crossfade (`trim`) are already the
     * ones that go with the phone's new volume.
     */
    static void prepare(Context context) {
        prepare(context, runHeard(context));
    }

    /** prepare, told whether a run is heard (`runHeard`). */
    static void prepare(Context context, boolean runHeard) {
        if (auditioning || !runHeard) return;
        SoundscapeSchedule.Event run = runNow(context);
        if (run == null) return;
        // Heard without holding the phone (it began beside the listener's music): it steps from where it stands.
        holdAsIs(context, "");
        raiseFor(context, run);
    }

    /**
     * The gain a scheduled lane whose entry wants the phone at `position`
     * plays at on top of its own: 1 when the phone holds that volume (or
     * nothing is held, or `position` is unset), less when the phone was
     * raised for a louder entry. Never above 1: the phone is never below
     * what an entry of the run wants once its change has landed.
     */
    static synchronized float trim(Context context, float position) {
        if (position < 0) return 1f;
        SharedPreferences prefs = preferences(context);
        if (!prefs.contains(BEFORE)) return 1f;
        AudioManager audio = context.getSystemService(AudioManager.class);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int want = indexOf(position, max);
        int set = prefs.getInt(SET, want);
        if (want >= set) return 1f;
        float db = streamDb(audio, want, max) - streamDb(audio, set, max);
        return (float) Math.min(1.0, Math.pow(10, db / 20.0));
    }

    private static SoundscapeSchedule.Event runNow(Context context) {
        SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
        SoundscapeSchedule.Event run = schedule.enabled ? schedule.runEvent(System.currentTimeMillis()) : null;
        return run == null || run.entryId == null ? null : run;
    }

    private static synchronized boolean held(Context context) {
        return preferences(context).contains(BEFORE);
    }

    /** The step of the phone's volume waiting for the mix to reach the ear; null for none. */
    private static Runnable pendingStep = null;

    /** Within a run: raise the phone for `run`'s entry if it wants it louder than it is held at; never lower it. Once per entry. */
    private static synchronized void raiseFor(Context context, SoundscapeSchedule.Event run) {
        if (run.deviceVolume < 0) return;
        SharedPreferences prefs = preferences(context);
        if (run.entryId.equals(prefs.getString(ENTRY, null))) return;
        AudioManager audio = context.getSystemService(AudioManager.class);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int want = indexOf(run.deviceVolume, max);
        int set = prefs.getInt(SET, -1);
        SharedPreferences.Editor edit = prefs.edit().putString(ENTRY, run.entryId);
        if (want <= set) {
            edit.apply();
            return;
        }
        edit.putInt(SET, want).apply();
        if (pendingStep != null) MAIN.removeCallbacks(pendingStep);
        final int index = want;
        pendingStep = () -> {
            synchronized (DeviceVolume.class) {
                pendingStep = null;
                if (preferences(context).getInt(SET, -1) != index) return;
                try {
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0);
                } catch (SecurityException doNotDisturb) {
                    // Refused while Do Not Disturb holds the stream: it plays at the phone's volume.
                }
            }
        };
        MAIN.postDelayed(pendingStep, Math.round(AudioOutput.mixLeadSec() * 1000));
    }

    private static int indexOf(float position, int max) {
        return Math.round(Math.max(0f, Math.min(1f, position)) * max);
    }

    /**
     * The media stream's level at `index`, in dB, on the device it plays to
     * (Android 9+); before that, the stream's curve taken as an even dB
     * spread over its steps (Android's default curve is close to it over
     * the upper half, where schedules sit).
     */
    private static float streamDb(AudioManager audio, int index, int max) {
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            try {
                return audio.getStreamVolumeDb(AudioManager.STREAM_MUSIC, index, outputType(audio));
            } catch (RuntimeException unsupported) {
                // Falls through to the estimate.
            }
        }
        return max <= 0 ? 0f : -60f * (1f - (float) index / max);
    }

    /** The kind of device media plays to now: a headset or Bluetooth when one is connected, else the speaker. */
    private static int outputType(AudioManager audio) {
        int type = android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
        for (android.media.AudioDeviceInfo device : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            switch (device.getType()) {
                case android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                case android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
                case android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET:
                case android.media.AudioDeviceInfo.TYPE_USB_HEADSET:
                    return device.getType();
                default:
                    break;
            }
        }
        return type;
    }

    /** The change of phone volume waiting for silence; null for none. */
    private static Runnable pending = null;
    /** A change is waiting (read by the audio thread without the lock). */
    private static volatile boolean waiting = false;
    private static volatile boolean checkPosted = false;
    private static final android.os.Handler MAIN = new android.os.Handler(android.os.Looper.getMainLooper());

    /**
     * Change the phone's volume where the change of sound it goes with is
     * made: while a lane fades out (an audition or a run ending, a
     * transition's first half) it waits for that fade's silence -- the
     * silence of a transition (OutputLane.fadeOutThen, which calls
     * atSilence), the end of a fade-out, a pause, a lane closed; with
     * nothing fading out (a run entering, which rises from silence, or an
     * edit of the volume while it plays) it changes at once. Restoring a
     * louder phone volume under an audition still fading out was a spike;
     * waiting for NO AUDIO AT ALL never applied it while an entry played.
     * Called after the sessions were given their change, so a fade they
     * started is seen.
     */
    static synchronized void inSilence(Runnable change) {
        pending = change;
        waiting = true;
        if (!AudioOutput.anyFadingOut()) check();
    }

    /** A lane fell silent (OutputLane, on the audio thread): look again on the main thread, once. */
    static void laneSilent() {
        if (!waiting || checkPosted) return;
        checkPosted = true;
        MAIN.post(() -> {
            checkPosted = false;
            check();
        });
    }

    private static synchronized void check() {
        if (waiting && !AudioOutput.anyFadingOut()) atSilence();
    }

    /** A session reached the silence of its transition: the phone's volume changes now, if a change waits. */
    static synchronized void atSilence() {
        Runnable change = pending;
        pending = null;
        waiting = false;
        if (change != null) change.run();
    }

    private static volatile boolean auditioning = false;

    /** An audition plays `entryId`, at `position`; set again whenever its volume is edited. */
    static void audition(Context context, String entryId, float position) {
        auditioning = true;
        // Keyed by the volume too: an edit of it is heard at once, an edit of anything else leaves the phone alone.
        String key = AUDITION + entryId + ":" + position;
        inSilence(() -> apply(context, key, position));
    }

    /** The audition ended: the schedule's run, if one is in force, or the volume before. */
    static void endAudition(Context context) {
        if (!auditioning) return;
        auditioning = false;
        followSchedule(context);
    }

    /** The media volume now, as a slider position 0..1. */
    static float position(Context context) {
        AudioManager audio = context.getSystemService(AudioManager.class);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        return max <= 0 ? 1f : (float) audio.getStreamVolume(AudioManager.STREAM_MUSIC) / max;
    }

    private static SharedPreferences preferences(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }
}
