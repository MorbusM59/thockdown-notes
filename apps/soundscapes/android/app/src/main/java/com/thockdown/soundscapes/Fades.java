package com.thockdown.soundscapes;

/**
 * THE NAMED FADES (docs/fades.md): every change of what is heard fades by
 * one of these, and by nothing else. The same numbers as
 * packages/audio/fades.ts, held equal by its test.
 */
final class Fades {
    /** Streams chained seamlessly: one song's last sample, then the next song's first. */
    static final double NONE_SEC = 0;
    /** As snappy as possible, only long enough not to click. */
    static final double INSTANT_SEC = 0.05;
    /** A camera pan from one sound scene to the next. */
    static final double SHORT_SEC = 0.25;
    /** A gentle ease between two states that should not be noticed. */
    static final double LONG_SEC = 15;

    /** The level counted as silence: -80 dB. */
    private static final double SILENCE_RATIO = 1e4;

    /** The time constant of an exponential glide that reaches silence (or its target, from silence) in `seconds`. */
    static double timeConstantFor(double seconds) {
        return seconds / Math.log(SILENCE_RATIO);
    }

    /*
     * THE FADE CURVE (docs/fades.md, "The curve"), the same functions as
     * packages/audio/fades.ts. A fade moves LINEARLY IN THE CUBE ROOT of the
     * gain: from full to nothing it is (1 - t)^3, from nothing to full t^3.
     * The level then falls about evenly in loudness and is at -60 dB with a
     * tenth of the fade left, so its end is never heard as a cut (a linear
     * gain spends its last tenth falling from -20 dB to nothing). A fade
     * started mid-fade begins at the level reached, on the same rule.
     */

    /** Exact sample count, starting at the actual gain even during a settings glide. */
    static final class Silence {
        private final int frames;
        private int remaining;
        private float origin;

        Silence(int sampleRate) { frames = Math.max(1, (int) Math.round(INSTANT_SEC * sampleRate)); }

        void start(float gain) {
            origin = gain;
            remaining = frames;
        }

        boolean active() { return remaining > 0; }
        void cancel() { remaining = 0; }

        float next() {
            remaining--;
            return level(origin, 0f, (double) (frames - remaining) / frames);
        }
    }

    /** The gain `t` (0..1) of the way through a fade from `from` to `to`. */
    static float level(float from, float to, double t) {
        double c = Math.cbrt(from) + ((Math.cbrt(to) - Math.cbrt(from)) * t);
        return (float) (c * c * c);
    }

    /**
     * The RISING side of a crossfade between two unrelated streams, `t` of
     * the way through: the falling side is the ordinary fade, (1 - t)^3, and
     * this is its equal-power partner, sqrt(1 - (1 - t)^6), so the two
     * together keep the loudness even (a t^3 rise against a (1 - t)^3 fall
     * would dip 15 dB in the middle).
     */
    static float crossfadeIn(double t) {
        double out = Math.pow(1 - t, 3);
        return (float) Math.sqrt(Math.max(0, 1 - (out * out)));
    }

    private Fades() {}
}
