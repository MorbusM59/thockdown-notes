package com.thockdown.soundscapes;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * WHERE THE LISTENER IS IN THEIR MUSIC, on disk: the song and how far into
 * it, so that a new process (after an update, a crash, a phone restart) shows
 * that song paused there and plays on from it (MusicSession's `released`).
 * The listener's own music only, never a scheduled run's or an audition's.
 */
final class MusicPlace {
    /**
     * How far a song plays between two writes, in seconds. A pause, another
     * song and a seek are written at once; in between, a process that is
     * killed loses at most this much, for one small write each time.
     */
    static final double WRITE_EVERY_SEC = 15;

    final int songId;
    final double seconds;

    MusicPlace(int songId, double seconds) {
        this.songId = songId;
        this.seconds = seconds;
    }

    /** Whether being at `seconds` in `songId` is worth a write, `written` being the place on disk (null for none). */
    static boolean isDue(MusicPlace written, int songId, double seconds) {
        return written == null || written.songId != songId || Math.abs(seconds - written.seconds) >= WRITE_EVERY_SEC;
    }

    /** The place on disk, or null. */
    static MusicPlace read(Context context) {
        SharedPreferences stored = file(context);
        if (!stored.contains("songId")) return null;
        return new MusicPlace(stored.getInt("songId", 0), Math.max(0, stored.getFloat("seconds", 0)));
    }

    /** Written behind the caller; null for no place. */
    static void write(Context context, MusicPlace place) {
        SharedPreferences.Editor edit = file(context).edit();
        if (place == null) edit.clear();
        else edit.putInt("songId", place.songId).putFloat("seconds", (float) place.seconds);
        edit.apply();
    }

    private static SharedPreferences file(Context context) {
        return context.getSharedPreferences("music-place", Context.MODE_PRIVATE);
    }
}
