package com.thockdown.soundscapes;

/**
 * A lane's FADE (OutputLane): a second gain, on THE FADE CURVE (Fades.level)
 * over a set time, for a
 * fade in or out and for ENTERING FROM SILENCE, kept apart from the lane so
 * its rules can be tested without an audio device. Not thread-safe: the lane
 * calls it under the output's lock.
 *
 * ENTERING FROM SILENCE is the one way new audio starts while nothing is
 * heard (MusicSession.change, SoundscapeSession.change): `holdSilent` holds
 * the gain at zero at once, `armEntry` marks the renderer's change as made,
 * the next `written` frame is where that change's audio begins, and the gain
 * rises from that frame over the entry's time. A fade started at the moment
 * of asking ran over the old audio still queued before the change, which
 * was then heard swelling back before the new arrived.
 */
final class LaneFade {
    private final int sampleRate;
    private float fade = 1f;
    /** Where the fade under way set off from, and where it goes. */
    private float origin = 1f;
    private float target = 1f;
    /** How far through the fade under way (0..1), and how far one frame moves it. */
    private double progress = 1;
    private double step = 1;
    /** The rising side of a crossfade (Fades.crossfadeIn) rather than the ordinary curve. */
    private boolean partner = false;
    /** A value the fade must start from, taken at the next block; NaN for none. */
    private float start = Float.NaN;
    private boolean held = false;
    private boolean armed = false;
    /** The frame the entry's audio begins at, once written; -1 before. */
    private long entryFrame = -1;
    private double entrySec = 0;

    LaneFade(int sampleRate) {
        this.sampleRate = sampleRate;
    }

    /** Move to `to` (0..1) over `seconds` on the fade curve, from where it is; an entry still waiting is abandoned. */
    void set(float to, double seconds) {
        held = false;
        armed = false;
        entryFrame = -1;
        begin(Float.isNaN(start) ? fade : start, to, seconds, false);
    }

    /** Jump to `from` at the next block, then move to `to` over `seconds`. */
    void from(float from, float to, double seconds) {
        start = from;
        set(to, seconds);
    }

    /** From silence at the next block, up to full over `seconds` as the rising side of a crossfade (Fades.crossfadeIn). */
    void crossfadeIn(double seconds) {
        from(0f, 1f, seconds);
        partner = true;
    }

    private void begin(float from, float to, double seconds, boolean crossfade) {
        origin = from;
        target = to;
        progress = 0;
        step = 1 / Math.max(1, seconds * sampleRate);
        partner = crossfade;
    }

    /** Silent from the next block until the renderer's change is written, then rise over `seconds` from its first frame. */
    void holdSilent(double seconds) {
        start = 0f;
        origin = 0f;
        target = 0f;
        progress = 1;
        partner = false;
        held = true;
        armed = false;
        entryFrame = -1;
        entrySec = seconds;
    }

    /** The renderer made its change: if held for it, the next frame written begins the entry. */
    void armEntry() {
        if (held) armed = true;
    }

    /** Audio was written from frame `from` (the queue replaced from there on). */
    void written(long from) {
        if (!armed) return;
        armed = false;
        entryFrame = from;
    }

    /** At the start of a block. */
    void beginBlock() {
        if (Float.isNaN(start)) return;
        fade = start;
        start = Float.NaN;
    }

    /** The gain for output frame `frame`, moving one sample on when `moving` (the lane has started). */
    float at(long frame, boolean moving) {
        if (entryFrame >= 0 && frame >= entryFrame) {
            entryFrame = -1;
            held = false;
            begin(0f, 1f, entrySec, false);
        }
        if (moving && progress < 1) {
            progress = Math.min(1, progress + step);
            fade = progress >= 1 ? target
                : partner ? origin + ((target - origin) * Fades.crossfadeIn(progress))
                : Fades.level(origin, target, progress);
        }
        return fade;
    }

    /** Held silent for an entry still to come (holdSilent, before its first frame). */
    boolean held() {
        return held;
    }

    /** Whether anything is heard through it: not held, and above silence or moving to above it. */
    boolean audible(float silent) {
        return !held && (target > 0f || fade > silent);
    }

    /** Moving to silence and not there yet: a fade-out under way. */
    boolean fadingOut(float silent) {
        return !held && target <= 0f && fade > silent;
    }

    float value() {
        return fade;
    }
}
