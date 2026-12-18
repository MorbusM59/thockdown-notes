package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * LaneFade's entry from silence, the rule every transition from nothing
 * heard goes through: the old audio is never heard again once a change is
 * asked for, and the new audio rises from its OWN first frame however long
 * the renderer takes to write it.
 */
public class LaneFadeTest {
    private static final int RATE = 1000;

    @Test
    public void heldSilentUntilTheChangeIsWrittenThenRisesFromItsFirstFrame() {
        LaneFade fade = new LaneFade(RATE);
        fade.holdSilent(0.5);
        fade.beginBlock();
        // The renderer writes old audio before its change: still silent, and not taken for the entry.
        fade.written(10);
        for (long frame = 0; frame < 300; frame += 1) assertEquals(0f, fade.at(frame, true), 0f);
        fade.armEntry();
        fade.written(400);
        // Up to the change's first frame, silence; from it, a rise over half a second.
        for (long frame = 300; frame < 400; frame += 1) assertEquals(0f, fade.at(frame, true), 0f);
        float previous = 0f;
        for (long frame = 400; frame < 900; frame += 1) {
            float gain = fade.at(frame, true);
            assertTrue("never falls while entering", gain >= previous);
            previous = gain;
        }
        assertEquals(1f, previous, 1e-3f);
        assertTrue(fade.audible(1e-4f));
    }

    @Test
    public void anArmWithoutAHoldChangesNothing() {
        LaneFade fade = new LaneFade(RATE);
        fade.armEntry();
        fade.written(5);
        for (long frame = 0; frame < 20; frame += 1) assertEquals(1f, fade.at(frame, true), 0f);
    }

    @Test
    public void anExplicitFadeAbandonsAWaitingEntry() {
        LaneFade fade = new LaneFade(RATE);
        fade.holdSilent(0.5);
        fade.beginBlock();
        assertFalse(fade.audible(1e-4f));
        fade.armEntry();
        fade.set(0f, 0.1);
        fade.written(0);
        for (long frame = 0; frame < 200; frame += 1) assertEquals(0f, fade.at(frame, true), 0f);
    }

    /**
     * A change while audio is heard (OutputLane.fadeOutThen): the gain falls
     * to exactly zero over the first half, stays there over the old audio
     * still queued, and rises from the change's first frame over the second,
     * never above full: one V, so nothing is heard of the change until it is
     * all made.
     */
    @Test
    public void outThenInIsOneVee() {
        LaneFade fade = new LaneFade(RATE);
        fade.set(0f, 0.5);
        float previous = 1f;
        long frame = 0;
        for (; fade.value() > 0f || frame == 0; frame += 1) {
            float gain = fade.at(frame, true);
            assertTrue("never rises while fading out", gain <= previous);
            previous = gain;
        }
        assertEquals(500, frame, 2);
        fade.holdSilent(0.5);
        fade.beginBlock();
        for (long end = frame + 50; frame < end; frame += 1) assertEquals(0f, fade.at(frame, true), 0f);
        fade.armEntry();
        fade.written(frame + 30);
        for (long end = frame + 30; frame < end; frame += 1) assertEquals(0f, fade.at(frame, true), 0f);
        for (long end = frame + 600; frame < end; frame += 1) {
            float gain = fade.at(frame, true);
            assertTrue("never falls while entering", gain >= previous);
            assertTrue("never above full", gain <= 1f);
            previous = gain;
        }
        assertEquals(1f, previous, 0f);
    }

    /**
     * THE FADE CURVE (Fades.level, docs/fades.md): a fade-out is (1 - t)^3,
     * at -60 dB with a tenth of it left and on zero at its end; a fade asked
     * for mid-fade carries on from the level reached.
     */
    @Test
    public void fadesOutOnTheCurveAndCarriesOnFromTheLevelReached() {
        LaneFade fade = new LaneFade(RATE);
        fade.set(0f, 1.0);
        float gain = 1f;
        for (long frame = 0; frame < 900; frame += 1) gain = fade.at(frame, true);
        assertEquals(1e-3f, gain, 1e-5f);
        fade.set(1f, 0.1);
        float reached = fade.value();
        assertEquals(gain, reached, 0f);
        float next = fade.at(900, true);
        assertTrue("carries on from the level reached, no jump", next >= reached && next - reached < 0.05f);
        for (long frame = 901; frame < 1000; frame += 1) gain = fade.at(frame, true);
        assertEquals(1f, gain, 0f);
    }

    /** The two sides of a crossfade keep the power even: the falling side's square plus the rising side's is one. */
    @Test
    public void aCrossfadeKeepsThePowerEven() {
        LaneFade out = new LaneFade(RATE);
        LaneFade in = new LaneFade(RATE);
        out.set(0f, 0.5);
        in.crossfadeIn(0.5);
        in.beginBlock();
        for (long frame = 0; frame < 500; frame += 1) {
            float a = out.at(frame, true);
            float b = in.at(frame, true);
            assertEquals(1f, (a * a) + (b * b), 1e-4f);
        }
        assertEquals(0f, out.value(), 0f);
        assertEquals(1f, in.value(), 0f);
    }
}
