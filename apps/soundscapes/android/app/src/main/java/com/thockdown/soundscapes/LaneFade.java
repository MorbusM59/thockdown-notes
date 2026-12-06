package com.thockdown.soundscapes;

/**
 * A lane's FADE (OutputLane): a second gain, linear over a set time, for a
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
    private float target = 1f;
    private float step = 1f;
    /** A value the fade must start from, taken at the next block; NaN for none. */
    private float start = Float.NaN;
    private boolean held = false;
    private boolean armed = false;
    /** The frame the entry's audio begins at, once written; -1 before. */
    private long entryFrame = -1;
    private double entrySec = 0;
    /** Faded out by `starving` (the queue running dry), to rise again when `fed`. */
    private boolean starved = false;

    LaneFade(int sampleRate) {
        this.sampleRate = sampleRate;
    }

    /** Move linearly to `to` (0..1) over `seconds`, from where it is; an entry still waiting is abandoned. */
    void set(float to, double seconds) {
        starved = false;
        held = false;
        armed = false;
        entryFrame = -1;
        step = (float) (1 / Math.max(1, seconds * sampleRate));
        target = to;
    }

    /** Jump to `from` at the next block, then move to `to` over `seconds`. */
    void from(float from, float to, double seconds) {
        start = from;
        set(to, seconds);
    }

    /** Silent from the next block until the renderer's change is written, then rise over `seconds` from its first frame. */
    void holdSilent(double seconds) {
        starved = false;
        start = 0f;
        target = 0f;
        step = 1f;
        held = true;
        armed = false;
        entryFrame = -1;
        entrySec = seconds;
    }

    /**
     * Held silent unless already held: a cut that follows a session's
     * transition keeps that transition's entry time; a listener's own cut,
     * already faded out, holds with `seconds`.
     */
    void holdSilentUnlessHeld(double seconds) {
        if (!held) holdSilent(seconds);
    }

    boolean held() {
        return held;
    }

    /**
     * THE GUARD AGAINST RUNNING DRY: the queue will end within `seconds`
     * with nothing written past it. Fade out over `seconds` so the end is
     * a fade, never the hard stop of a waveform (heard as a crack), unless
     * the fade is held or already going to silence. A correct change never
     * reaches this: it is what keeps a fault quiet.
     */
    void starving(double seconds) {
        if (held || starved || target <= 0f) return;
        step = (float) (1 / Math.max(1, seconds * sampleRate));
        target = 0f;
        starved = true;
    }

    /** Audio written again from frame `from` after `starving`: rise over the instant fade from that frame, as an entry does. */
    private void fed(long from) {
        if (!starved) return;
        starved = false;
        entryFrame = from;
        entrySec = Fades.INSTANT_SEC;
    }

    /** The renderer made its change: if held for it, the next frame written begins the entry. */
    void armEntry() {
        if (held) armed = true;
    }

    /** Audio was written from frame `from` (the queue replaced from there on). */
    void written(long from) {
        if (!armed) {
            fed(from);
            return;
        }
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
            target = 1f;
            step = (float) (1 / Math.max(1, entrySec * sampleRate));
        }
        if (moving) fade = fade < target ? Math.min(target, fade + step) : Math.max(target, fade - step);
        return fade;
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
