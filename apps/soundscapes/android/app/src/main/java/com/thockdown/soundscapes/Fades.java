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

    private Fades() {}
}
