package com.thockdown.soundscapes;

import android.os.VibrationEffect;
import java.util.concurrent.atomic.AtomicReferenceArray;

/**
 * THE THUMB KEYBOARD AS IT STANDS ON THE SCREEN, for a press to be heard and
 * felt before the page has it (KeySoundsPlugin): where each key is and what it
 * sounds like next. Everything about it is the page's; `keyAt` is
 * keyboardLayout.ts's rule, and both are held to src/thumbKeyboard/keyTouchCases.json.
 */
final class ThumbBoard {
    /** Lengths are percent of the board's width, from its top left corner. */
    static final class Key {
        final double x;
        final double y;
        /** How far to either side of `x` a wide key's middle goes on. */
        final double stretch;
        /** How far from its middle it takes a touch. */
        final double touch;

        Key(double x, double y, double stretch, double touch) {
            this.x = x;
            this.y = y;
            this.stretch = stretch;
            this.touch = touch;
        }
    }

    private final Key[] keys;
    /** Each key's next voice (KeySounds.play); null for a silent one. */
    final AtomicReferenceArray<float[]> voices;
    /** What a press feels like; null for nothing. */
    final VibrationEffect feel;

    // In the page's pixels.
    private final double left;
    private final double top;
    private final double width;
    private final double height;

    ThumbBoard(double left, double top, double width, double height, Key[] keys, float[][] voices, VibrationEffect feel) {
        this.left = left;
        this.top = top;
        this.width = width;
        this.height = height;
        this.keys = keys;
        this.voices = new AtomicReferenceArray<>(voices);
        this.feel = feel;
    }

    /** The key a touch at a point of the page lands on, or -1. */
    int keyAt(double pageX, double pageY) {
        // Beside the board the page gives a touch to whatever is there, however near a key.
        if (pageX < left || pageX > left + width || pageY < top || pageY > top + height) return -1;
        double x = (pageX - left) / width * 100;
        double y = (pageY - top) / width * 100;
        int found = -1;
        double nearest = Double.POSITIVE_INFINITY;
        for (int i = 0; i < keys.length; i++) {
            Key key = keys[i];
            double away = Math.hypot(Math.max(0, Math.abs(x - key.x) - key.stretch), y - key.y);
            if (away <= key.touch && away < nearest) {
                nearest = away;
                found = i;
            }
        }
        return found;
    }
}
