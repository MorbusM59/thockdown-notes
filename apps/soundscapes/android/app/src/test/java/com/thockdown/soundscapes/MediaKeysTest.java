package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.KeyEvent;
import org.junit.Test;

/** What each hardware media key does, held and pressed twice included (MediaKeys). */
public class MediaKeysTest {
    private final StringBuilder done = new StringBuilder();
    private Runnable pending = null;
    private final MediaKeys keys = new MediaKeys(new MediaKeys.Actions() {
        @Override public void next() { done.append("next "); }
        @Override public void previous() { done.append("previous "); }
        @Override public void playPause() { done.append("toggle "); }
    }, new MediaKeys.Timer() {
        @Override public void start(Runnable task) { pending = task; }
        @Override public void cancel(Runnable task) { if (pending == task) pending = null; }
    });

    private boolean tap(int code) {
        boolean taken = keys.press(code, true, 0);
        assertEquals(taken, keys.press(code, false, 0));
        return taken;
    }

    private void doublePressTimePasses() {
        Runnable task = pending;
        pending = null;
        if (task != null) task.run();
    }

    private void did(String expected) {
        assertEquals(expected, done.toString().trim());
    }

    @Test public void aSkipKeyStepsOncePerPressHoweverLongItIsHeld() {
        assertTrue(tap(KeyEvent.KEYCODE_MEDIA_NEXT));
        assertTrue(tap(KeyEvent.KEYCODE_MEDIA_PREVIOUS));
        keys.press(KeyEvent.KEYCODE_MEDIA_NEXT, true, 0);
        keys.press(KeyEvent.KEYCODE_MEDIA_NEXT, true, 1);
        keys.press(KeyEvent.KEYCODE_MEDIA_NEXT, true, 2);
        keys.press(KeyEvent.KEYCODE_MEDIA_NEXT, false, 0);
        did("next previous next");
    }

    @Test public void playPauseTogglesOnceAndTwoPressesAreNext() {
        for (int code : new int[] { KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK }) {
            done.setLength(0);
            assertTrue(tap(code));
            did("");
            doublePressTimePasses();
            did("toggle");
            tap(code);
            tap(code);
            doublePressTimePasses();
            did("toggle next");
        }
    }

    @Test public void aHeldPlayPauseIsOnePress() {
        keys.press(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, true, 0);
        keys.press(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, true, 1);
        keys.press(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, true, 2);
        keys.press(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, false, 0);
        doublePressTimePasses();
        did("toggle");
    }

    @Test public void keysActInTheOrderPressedAndTheRestGoToThePlatform() {
        tap(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
        tap(KeyEvent.KEYCODE_MEDIA_NEXT);
        did("toggle next");
        tap(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
        assertFalse(tap(KeyEvent.KEYCODE_MEDIA_PLAY));
        doublePressTimePasses();
        did("toggle next toggle");
    }
}
