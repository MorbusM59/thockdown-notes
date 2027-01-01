package com.thockdown.soundscapes;

import android.view.KeyEvent;

/**
 * HARDWARE MEDIA KEYS (a car's steering wheel, a headset, a keyboard), read
 * here rather than by MediaSession.Callback's default onMediaButtonEvent.
 *
 * Why: the platform's default drops NEXT and PREVIOUS (and the double press
 * of a headset's play/pause, which means next) while the published
 * PlaybackState lacks ACTION_SKIP_TO_NEXT/PREVIOUS. This app leaves those
 * two out while music plays, on purpose: Android Auto then draws the custom
 * actions of PlaybackMenu in the places beside Play. Those flags therefore
 * say which buttons are DRAWN, and must not decide which keys WORK.
 *
 * One press is one step: a held key's repeats do nothing. PLAY_PAUSE and
 * HEADSETHOOK wait for a possible second press, as the platform does. Every
 * other key is left to the platform (`press` returns false), after a
 * waiting single press is carried out, so keys act in the order pressed.
 *
 * All calls come on one thread, the one the callback and the timer run on.
 */
final class MediaKeys {
    interface Actions {
        void next();
        void previous();
        void playPause();
    }

    /** Runs a task after the double-press time, unless it is cancelled first. */
    interface Timer {
        void start(Runnable task);
        void cancel(Runnable task);
    }

    private final Actions actions;
    private final Timer timer;
    private boolean waiting = false;
    private final Runnable singlePress = this::finishSinglePress;

    MediaKeys(Actions actions, Timer timer) {
        this.actions = actions;
        this.timer = timer;
    }

    private void finishSinglePress() {
        if (!waiting) return;
        waiting = false;
        timer.cancel(singlePress);
        actions.playPause();
    }

    /** Whether the key was taken; one not taken goes to the platform's default. */
    boolean press(int keyCode, boolean down, int repeatCount) {
        boolean firstDown = down && repeatCount == 0;
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                if (firstDown) {
                    finishSinglePress();
                    if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) actions.next();
                    else actions.previous();
                }
                return true;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                if (firstDown && waiting) {
                    waiting = false;
                    timer.cancel(singlePress);
                    actions.next();
                } else if (firstDown) {
                    waiting = true;
                    timer.start(singlePress);
                } else if (down) {
                    finishSinglePress(); // Held: one press, with nothing more to wait for.
                }
                return true;
            default:
                if (firstDown) finishSinglePress();
                return false;
        }
    }
}
