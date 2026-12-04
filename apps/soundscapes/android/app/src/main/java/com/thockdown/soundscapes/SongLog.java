package com.thockdown.soundscapes;

/**
 * The SONG CHANGES log for the Debugging section: MusicRenderer's start
 * trace (`ThockdownMusicStart`, every step from the ask until its song is
 * heard), kept in memory while the section switches it on, since a phone
 * has no logcat at hand. A line per milestone, never per block, and at most
 * LIMIT lines, the oldest dropped first.
 */
final class SongLog {
    private static final int LIMIT = 400;
    private static final java.util.ArrayDeque<String> LINES = new java.util.ArrayDeque<>();
    private static volatile boolean on = false;

    private SongLog() {}

    static void setOn(boolean value) {
        on = value;
    }

    static void add(String line) {
        if (!on) return;
        String stamped = new java.text.SimpleDateFormat("HH:mm:ss.SSS", java.util.Locale.ROOT).format(new java.util.Date()) + " " + line;
        synchronized (LINES) {
            LINES.addLast(stamped);
            while (LINES.size() > LIMIT) LINES.removeFirst();
        }
    }

    static String text() {
        synchronized (LINES) {
            return String.join("\n", LINES);
        }
    }

    static void clear() {
        synchronized (LINES) {
            LINES.clear();
        }
    }
}
