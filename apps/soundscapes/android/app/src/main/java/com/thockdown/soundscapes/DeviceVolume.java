package com.thockdown.soundscapes;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioManager;

/**
 * THE PHONE'S OWN VOLUME (Android's media stream) while scheduled playback
 * or an audition plays: set to the entry's, so a run is heard at the
 * loudness it was mixed at whatever the phone was left at, and put back
 * when it ends -- unless the listener moved it during the run, in which case
 * their choice stands. Set once per entry (a run's change of entry sets it
 * again), never on a re-sent schedule, so the listener's own change during a
 * run is not undone by an unrelated edit.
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

    private DeviceVolume() {}

    /** Set the stream to `position` (a slider position, 0..1) for entry `entryId`, unless it was already set for it. */
    static synchronized void apply(Context context, String entryId, float position) {
        // None set yet (the page fills it from the phone at once): the phone is left as it is.
        if (position < 0) return;
        SharedPreferences prefs = preferences(context);
        if (entryId.equals(prefs.getString(ENTRY, null))) return;
        AudioManager audio = context.getSystemService(AudioManager.class);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int index = Math.round(Math.max(0f, Math.min(1f, position)) * max);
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
        if (audio.getStreamVolume(AudioManager.STREAM_MUSIC) != set) return;
        try {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, before, 0);
        } catch (SecurityException doNotDisturb) {
            // As above.
        }
    }

    /**
     * Follow the stored schedule at this moment: a run in force sets the
     * volume for its entry, none puts it back. Called wherever the schedule
     * is applied (its alarm, its edits, switching it on or off); an audition
     * under way owns the volume until it ends.
     */
    static void followSchedule(Context context) {
        if (auditioning) return;
        SoundscapeSchedule schedule = SoundscapeSchedule.load(context);
        SoundscapeSchedule.Event run = schedule.enabled ? schedule.runEvent(System.currentTimeMillis()) : null;
        if (run == null || run.entryId == null) inSilence(() -> restore(context));
        else inSilence(() -> apply(context, run.entryId, run.deviceVolume));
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
        String key = "audition:" + entryId + ":" + position;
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
