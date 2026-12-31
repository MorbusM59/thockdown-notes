/**
 * THE THUMB KEYBOARD AT WORK: with the reader's settings, heard and felt, and
 * typing into the text field that has the focus (typedField.ts) or else into
 * the Editor's text (editorActions.ts). Under the Editor and its settings it
 * is KeyboardDock.tsx's, everywhere else FieldKeyboard.tsx's.
 */
import { readTextOnScreen, typeKey, typeLetter } from '../editorActions'
import { hapticTap } from '../haptics'
import { pickAccent, readKeyboard, useKeyboard, useNotes } from '../noteStore'
import { isFieldTyped, readTypedField, typeKeyInField, typeLetterInField } from '../typedField'
import { pressFeedback, useKeyFeedback } from './keyFeedback'
import { ThumbKeyboard, type KeyPress, type TypedKey } from './ThumbKeyboard'

const TEXT = { read: readTextOnScreen, typeKey, typeLetter }
const FIELD = { read: readTypedField, typeKey: typeKeyInField, typeLetter: typeLetterInField }

const press = (pressed: KeyPress): TypedKey | null => {
  const into = isFieldTyped() ? FIELD : TEXT
  if (pressed.isRepeat) {
    // Backspace held on is heard for as long as there is something to delete.
    const { length } = into.read()
    into.typeKey('Backspace')
    if (into.read().length !== length) pressFeedback(pressed)
    return null
  }
  // Heard before the text takes the key in, which can cost a moment.
  pressFeedback(pressed)
  if (pressed.key === null) return null
  if (pressed.key.length > 1 || pressed.key === ' ') {
    into.typeKey(pressed.key)
    return null
  }
  const letter = into.typeLetter(pressed.key)
  return letter && {
    ...letter,
    // Felt, since the thumb is on what would show it.
    amend: (to) => {
      if (letter.amend(to) && to.kind !== 'as typed') hapticTap(readKeyboard().haptics)
    },
  }
}

/** `shown`: whether nothing is drawn over it, as the visualizer is. */
export function Keys({ shown }: { shown: boolean }) {
  const { keyTouchShown, pickedAccents } = useNotes()
  const { shape, slantedLetters, tapMarks } = useKeyboard()
  const takeKeys = useKeyFeedback(shown)
  return (
    <ThumbKeyboard
      shape={shape}
      slantedLetters={slantedLetters}
      showsTouch={keyTouchShown}
      tapMarks={tapMarks}
      pickedAccents={pickedAccents}
      onAccentPicked={pickAccent}
      onPress={press}
      onKeys={takeKeys}
    />
  )
}
