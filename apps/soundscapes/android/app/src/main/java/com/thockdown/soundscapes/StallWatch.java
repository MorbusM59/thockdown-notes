package com.thockdown.soundscapes;

import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

/**
 * Says in the log what the main thread was doing when it stood still after a
 * press on the thumb keyboard: every touch waits for it, the page's included.
 */
final class StallWatch {
    private static final int STALL_MS = 250;

    private final String log;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Handler watch;
    /** Main thread only: whether a press is being watched already. */
    private boolean watching = false;

    StallWatch(String log) {
        this.log = log;
        HandlerThread thread = new HandlerThread("StallWatch");
        thread.start();
        watch = new Handler(thread.getLooper());
    }

    /** On the main thread, as it takes a press. */
    void pressed() {
        if (watching) return;
        watching = true;
        long from = SystemClock.uptimeMillis();
        Runnable stalled = () -> {
            Thread thread = Looper.getMainLooper().getThread();
            StringBuilder where = new StringBuilder();
            for (StackTraceElement at : thread.getStackTrace()) where.append("\n  at ").append(at);
            Log.w(log, "main thread standing still (" + thread.getState() + ")" + where);
        };
        watch.postDelayed(stalled, STALL_MS);
        main.post(() -> {
            watching = false;
            watch.removeCallbacks(stalled);
            long took = SystemClock.uptimeMillis() - from;
            if (took >= STALL_MS) Log.w(log, "main thread moving again after " + took + " ms");
        });
    }
}
