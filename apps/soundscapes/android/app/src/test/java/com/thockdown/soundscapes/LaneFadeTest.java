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

    @Test
    public void runningDryFadesOutAndTheNextAudioRisesFromItsOwnFirstFrame() {
        LaneFade fade = new LaneFade(RATE);
        fade.beginBlock();
        fade.starving(0.01);
        float previous = 1f;
        for (long frame = 0; frame < 10; frame += 1) {
            float gain = fade.at(frame, true);
            assertTrue("falls to the end, never a hard stop", gain <= previous && gain > 0f || frame == 9);
            previous = gain;
        }
        assertEquals(0f, fade.at(10, true), 0f);
        // Audio arrives again at frame 50: silent until then, then one rise.
        fade.written(50);
        for (long frame = 11; frame < 50; frame += 1) assertEquals(0f, fade.at(frame, true), 0f);
        previous = 0f;
        for (long frame = 50; frame < 70; frame += 1) {
            float gain = fade.at(frame, true);
            assertTrue(gain >= previous);
            previous = gain;
        }
        assertEquals(1f, previous, 0f);
    }

    @Test
    public void aCutAfterATransitionsHoldKeepsTheTransitionsEntry() {
        LaneFade fade = new LaneFade(RATE);
        fade.holdSilent(0.25);
        fade.holdSilentUnlessHeld(0.01);
        fade.beginBlock();
        fade.armEntry();
        fade.written(0);
        fade.at(0, true);
        // A quarter second, not the cut's instant.
        assertEquals(1f / 250f * 2f, fade.at(1, true), 1e-4f);
    }

    @Test
    public void starvingNeverOverridesAHoldOrAFadeOut() {
        LaneFade fade = new LaneFade(RATE);
        fade.set(0f, 0.1);
        fade.starving(0.01);
        fade.written(5);
        for (long frame = 0; frame < 200; frame += 1) fade.at(frame, true);
        assertEquals(0f, fade.value(), 0f);
    }
}
