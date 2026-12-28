package com.thockdown.soundscapes;

import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Consumer;

/**
 * Puts together characters typed with two keys: ´ and then e is é. Android
 * does it for text fields; for anything else a page sees a dead key and a
 * plain e. The dead key and the one after it are taken here, and what comes
 * of them goes to `typed`; every other key is left alone.
 */
final class DeadKeys {
    /** What two keys make, 0 for nothing (KeyCharacterMap.getDeadChar). */
    interface Combining {
        int combine(int accent, int character);
    }

    private final Consumer<String> typed;
    private final Combining combining;
    /** The accent waiting for its letter; 0 for none. */
    private int accent = 0;
    /** The keys held whose press was taken: their release is too. */
    private final Set<Integer> taken = new HashSet<>();

    DeadKeys(Consumer<String> typed) {
        this(typed, KeyCharacterMap::getDeadChar);
    }

    DeadKeys(Consumer<String> typed, Combining combining) {
        this.typed = typed;
        this.combining = combining;
    }

    /** Whether the key is taken, and goes no further. */
    boolean take(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_UP) return taken.remove(event.getKeyCode());
        if (event.getAction() != KeyEvent.ACTION_DOWN || KeyEvent.isModifierKey(event.getKeyCode())) return false;
        boolean take = press(event.getUnicodeChar(), event.isCtrlPressed() || event.isMetaPressed());
        if (take) taken.add(event.getKeyCode());
        return take;
    }

    /** A key that makes `character` (KeyEvent.getUnicodeChar; 0 for none) is pressed, perhaps as a shortcut. */
    boolean press(int character, boolean shortcut) {
        // Enter and Tab are characters to Android.
        if (shortcut || (character >= 0 && character < ' ')) {
            accent = 0;
            return false;
        }
        boolean dead = (character & KeyCharacterMap.COMBINING_ACCENT) != 0;
        int pressed = character & KeyCharacterMap.COMBINING_ACCENT_MASK;
        int waiting = accent;
        if (waiting == 0) {
            accent = dead ? pressed : 0;
            return dead;
        }
        accent = 0;
        // The accent twice, or with a space, is the accent itself.
        boolean alone = pressed == waiting || pressed == ' ';
        int made = alone ? 0 : combining.combine(waiting, pressed);
        typed.accept(made != 0 ? text(made) : alone ? spacing(waiting) : spacing(waiting) + (dead ? spacing(pressed) : text(pressed)));
        return true;
    }

    private static String text(int character) {
        return new String(Character.toChars(character));
    }

    /** Android names the circumflex and the tilde by their accents; the keys have the signs on them. */
    private static String spacing(int accent) {
        if (accent == '\u02C6') return "^";
        if (accent == '\u02DC') return "~";
        return text(accent);
    }
}
