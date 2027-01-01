/**
 * THE THUMB KEYBOARD AT WORK: with the reader's settings, heard and felt, and
 * typing into the text field that has the focus (typedField.ts) or else into
 * the Editor's text (editorActions.ts). Under the Editor and its settings it
 * is KeyboardDock.tsx's, everywhere else FieldKeyboard.tsx's.
 */
import { useEffect } from 'react'
import { applyFormat, readTextOnScreen, redo, typeKey, typeLetter, undo } from '../editorActions'
import { FORMAT_BUTTONS } from '../formatButtons'
import { hapticTap } from '../haptics'
import { pickAccent, readKeyboard, setBarEdit, useKeyboard, useNotes } from '../noteStore'
import { isFieldTyped, readTypedField, typeKeyInField, typeLetterInField, useTypedField } from '../typedField'
import { pressFeedback, useKeyFeedback } from './keyFeedback'
import { isForTextAlone, type SectionRange } from './keyBar'
import { showLetters } from './keyPage'
import { ThumbKeyboard, type KeyPress, type TypedKey } from './ThumbKeyboard'

const TEXT = { read: readTextOnScreen, typeKey, typeLetter }
const FIELD = { read: readTypedField, typeKey: typeKeyInField, typeLetter: typeLetterInField }

/** What the key bar's keys do that type nothing. */
const ACTIONS: ReadonlyMap<string, () => void> = new Map([
  ['undo', undo],
  ['redo', redo],
  ...FORMAT_BUTTONS.map(([name]): [string, () => void] => [name, () => applyFormat(name)]),
])

const chooseSections = (chosen: SectionRange) => setBarEdit({ chosen })

/** On keys that are there for a field alone, so a key hit as it is left types nothing: a note may stand open out of sight. */
const pressForField = (pressed: KeyPress) => press(pressed, FIELD)
const pressForAny = (pressed: KeyPress) => press(pressed, isFieldTyped() ? FIELD : TEXT)

function press(pressed: KeyPress, into: typeof TEXT): TypedKey | null {
  if (pressed.isRepeat) {
    if (pressed.key === null) return null
    // A held Backspace is heard for as long as there is something to delete.
    const { length } = into.read()
    into.typeKey(pressed.key)
    if (into.read().length !== length) pressFeedback(pressed)
    return null
  }
  // Heard before the text takes the key in, which can cost a moment.
  pressFeedback(pressed)
  if (pressed.key === null) return null
  if (pressed.key.length > 1 || pressed.key === ' ') {
    if (into === FIELD && isForTextAlone(pressed.key)) return null
    const act = ACTIONS.get(pressed.key)
    if (act) act()
    else into.typeKey(pressed.key)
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

/** What may differ from one keyboard to another: where its keys stand, and what its key bar holds. */
export type KeyboardSetup = Pick<ReturnType<typeof useKeyboard>, 'shape' | 'slantedLetters' | 'keyBar'>

/** `shown`: whether nothing is drawn over it, as the visualizer is. `forField`: the setup of keys that are there for a field alone and never type into the Editor; without it, the reader's. `split`: in two halves, for a screen on its side. */
export function Keys({ shown, forField, split = false }: { shown: boolean; forField?: KeyboardSetup; split?: boolean }) {
  const { keyTouchShown, barEdit, pickedAccents } = useNotes()
  const own = useKeyboard()
  const { shape, slantedLetters, keyBar } = forField ?? own
  const takeKeys = useKeyFeedback(shown)
  const isForField = useTypedField() !== null || forField !== undefined
  useEffect(() => { showLetters(); return showLetters }, [])
  return (
    <ThumbKeyboard
      shape={shape}
      slantedLetters={slantedLetters}
      bar={keyBar}
      split={split}
      // A field is typed into whatever the settings are at: its Space, Backspace and Enter stay keys.
      barEdit={isForField ? null : barEdit}
      onSectionsChosen={chooseSections}
      forField={isForField}
      showsTouch={keyTouchShown}
      tapMarks={own.tapMarks}
      pickedAccents={pickedAccents}
      onAccentPicked={pickAccent}
      onPress={forField ? pressForField : pressForAny}
      onKeys={takeKeys}
    />
  )
}
