package com.thockdown.soundscapes;

/**
 * The PLAYBACK log for the Debugging section: in one timeline, what the page
 * asked for (its transport, channel and song actions, sent here by `add`),
 * what the music and soundscape sessions did with it, and MusicRenderer's
 * start trace (every step from the ask until its song is heard). Kept in
 * memory while the section switches it on, since a phone has no logcat at
 * hand. A line per action or milestone, never per block, and at most LIMIT
 * lines, the oldest dropped first.
 */
final class PlaybackLog {
    private static final int LIMIT = 400;
    private static final java.util.ArrayDeque<String> LINES = new java.util.ArrayDeque<>();
    private static volatile boolean on = false;
    /** Told after every line added (MusicPlugin's `playbackLogged` event), so the page never polls the log. */
    private static volatile Runnable listener = null;

    static void setListener(Runnable value) {
        listener = value;
    }

    private PlaybackLog() {}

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
        Runnable current = listener;
        if (current != null) current.run();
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
