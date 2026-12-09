package com.thockdown.soundscapes;

import android.os.Looper;
import android.os.SystemClock;
import android.util.Printer;

/**
 * THE MAIN THREAD WATCH, for the page's Frames log (Settings > Debugging):
 * every message the app's Android main thread takes longer than SLOW_MS to
 * run, with what ran it. The WebView draws through that thread, so while it
 * is busy the page's frames are late with nothing on the page to show for
 * it. Uses the looper's message logging (Looper.setMessageLogging), which
 * prints ">>>>> Dispatching to <handler> <callback>" before a message and
 * "<<<<< Finished" after it; nothing is installed while off.
 */
final class MainThreadWatch {
    interface Listener {
        void onSlow(long millis, String what);
    }

    private static final long SLOW_MS = 32;

    private MainThreadWatch() {}

    static void set(boolean on, Listener listener) {
        Looper looper = Looper.getMainLooper();
        if (!on) {
            looper.setMessageLogging(null);
            return;
        }
        looper.setMessageLogging(new Printer() {
            private long began = 0;
            private String what = "";

            @Override
            public void println(String line) {
                if (line.startsWith(">>>>>")) {
                    began = SystemClock.uptimeMillis();
                    what = line;
                } else if (line.startsWith("<<<<<") && began > 0) {
                    long took = SystemClock.uptimeMillis() - began;
                    began = 0;
                    if (took >= SLOW_MS) listener.onSlow(took, what.replace(">>>>> Dispatching to ", ""));
                }
            }
        });
    }
}
