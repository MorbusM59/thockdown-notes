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
}
