package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class DeadKeysTest {
    private static final int DEAD = 0x80000000;
    private static final int ACUTE = 0xB4;
    private static final int CIRCUMFLEX = 0x2C6;

    private final StringBuilder typed = new StringBuilder();
    private final DeadKeys keys = new DeadKeys(typed::append, (accent, character) -> accent == ACUTE && character == 'e' ? 0xE9 : 0);

    @Test
    public void putsAnAccentOnItsLetter() {
        assertTrue(keys.press(DEAD | ACUTE, false));
        assertTrue(keys.press('e', false));
        assertFalse(keys.press('e', false));
        assertEquals("\u00E9", typed.toString());
    }

    @Test
    public void writesTheAccentThatFitsNoLetter() {
        keys.press(DEAD | CIRCUMFLEX, false);
        keys.press('x', false);
        assertEquals("^x", typed.toString());
    }

    @Test
    public void writesTheAccentAloneOnceForTwoPressesOrASpace() {
        keys.press(DEAD | CIRCUMFLEX, false);
        keys.press(DEAD | CIRCUMFLEX, false);
        keys.press(DEAD | ACUTE, false);
        keys.press(' ', false);
        assertEquals("^\u00B4", typed.toString());
    }

    @Test
    public void forgetsTheAccentAtAnyOtherKey() {
        keys.press(DEAD | ACUTE, false);
        assertFalse(keys.press(0, false));
        assertFalse(keys.press('e', false));
        keys.press(DEAD | ACUTE, false);
        assertFalse(keys.press('c', true));
        assertFalse(keys.press('e', false));
        keys.press(DEAD | ACUTE, false);
        assertFalse(keys.press('\n', false));
        assertEquals("", typed.toString());
    }
}
