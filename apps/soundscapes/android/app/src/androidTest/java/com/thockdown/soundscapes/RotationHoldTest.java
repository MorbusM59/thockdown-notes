package com.thockdown.soundscapes;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.pm.ActivityInfo;
import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A rotation holds the window's draws (MainActivity.holdForRotation) and the
 * PAGE ends the hold by reporting it has rendered at the new size
 * (useDisplayMode's rotation reveal: two animation frames, then
 * Display.ready). That only works if the WebView goes on laying out the
 * page and running its animation frames while the window declines to
 * draw, which is Chromium's and no reading of our code can check: if it
 * does not, the hold ends on its one-second bound instead, a frozen second
 * on every rotation. So the hold must end well inside the bound, both ways.
 */
@RunWith(AndroidJUnit4.class)
public class RotationHoldTest {
    /** Under the 1000 ms bound by a margin a bound-released hold cannot reach. */
    private static final long RELEASED_BY_PAGE_MS = 850;

    @Test(timeout = 60000)
    public void thePageEndsTheRotationHoldInsideTheBound() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            // The page's code is loaded and its listeners are up.
            SystemClock.sleep(8000);
            turn(scenario, ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            turn(scenario, ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }
    }

    private static void turn(ActivityScenario<MainActivity> scenario, int orientation) {
        AtomicBoolean held = new AtomicBoolean(false);
        AtomicInteger heldFor = new AtomicInteger(-1);
        scenario.onActivity((activity) -> activity.setRequestedOrientation(orientation));
        long start = SystemClock.uptimeMillis();
        long heldAt = -1;
        while (SystemClock.uptimeMillis() - start < 3000) {
            scenario.onActivity((activity) -> held.set(activity.rotationHeld()));
            long now = SystemClock.uptimeMillis();
            if (held.get() && heldAt < 0) heldAt = now;
            if (!held.get() && heldAt >= 0) {
                heldFor.set((int) (now - heldAt));
                break;
            }
            SystemClock.sleep(5);
        }
        assertTrue("the rotation was never held", heldAt >= 0);
        assertFalse("the hold never ended", heldFor.get() < 0);
        assertTrue("the hold ended on its bound, not by the page (" + heldFor.get() + " ms)",
            heldFor.get() < RELEASED_BY_PAGE_MS);
    }
}
