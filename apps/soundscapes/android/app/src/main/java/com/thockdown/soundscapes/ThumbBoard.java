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
        final double halfHeight;
        /** How much further than `halfHeight` a key wider than it is high goes to either side. */
        final double stretch;
        /** The direction it runs in, turned clockwise about its middle. */
        final double cos;
        final double sin;

        Key(double x, double y, double halfHeight, double stretch, double turnDegrees) {
            this.x = x;
            this.y = y;
            this.halfHeight = halfHeight;
            this.stretch = stretch;
            this.cos = Math.cos(Math.toRadians(turnDegrees));
            this.sin = Math.sin(Math.toRadians(turnDegrees));
        }
    }

    private final Key[] keys;
    /** How far beyond its edge a key still takes a touch. */
    private final double reach;
    /** Each key's next voice (KeySounds.play); null for a silent one. */
    final AtomicReferenceArray<float[]> voices;
    /** What a press feels like; null for nothing. */
    final VibrationEffect feel;

    // In the page's pixels.
    private final double left;
    private final double top;
    private final double width;
    private final double height;

    ThumbBoard(double left, double top, double width, double height, Key[] keys, double reach, float[][] voices, VibrationEffect feel) {
        this.left = left;
        this.top = top;
        this.width = width;
        this.height = height;
        this.keys = keys;
        this.reach = reach;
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
        double nearest = reach;
        for (int i = 0; i < keys.length; i++) {
            Key key = keys[i];
            double along = (x - key.x) * key.cos + (y - key.y) * key.sin;
            double down = (y - key.y) * key.cos - (x - key.x) * key.sin;
            double off = Math.hypot(Math.max(0, Math.abs(along) - key.stretch - key.halfHeight), Math.max(0, Math.abs(down) - key.halfHeight));
            if (off < nearest) {
                nearest = off;
                found = i;
            }
        }
        return found;
    }
}
