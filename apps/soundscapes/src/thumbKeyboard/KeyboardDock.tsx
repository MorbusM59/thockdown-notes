/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): a row of buttons, and the thumb keyboard over the whole width, typing into the note
 * by the door a connected keyboard uses (editorActions.ts's `typeKey`), and
 * in the Keyboard tab, under its settings (KeyboardSettings.tsx), into the
 * typing strip.
 */
import { paste, readTextOnScreen, typeKey, typeLetter, undo, useEditorActions } from '../editorActions'
import { NotesNotice } from '../NotesTab'
import { hapticTap } from '../haptics'
import { pickAccent, readNotes, setKeyboardShown, useNotes } from '../noteStore'
import { TypingStrip } from '../TypingStrip'
import { pressFeedback, useKeyFeedback } from './keyFeedback'
import { KeyboardButtonRow } from './KeyboardButtonRow'
import { ThumbKeyboard, type KeyPress, type TypedKey } from './ThumbKeyboard'

const press = (pressed: KeyPress): TypedKey | null => {
  if (pressed.isRepeat) {
    // Backspace held on is heard for as long as there is something to delete.
    const { length } = readTextOnScreen()
    typeKey('Backspace')
    if (readTextOnScreen().length !== length) pressFeedback(pressed)
    return null
  }
  // Heard before the note takes the key in, which can cost a moment.
  pressFeedback(pressed)
  if (pressed.key === null) return null
  if (pressed.key.length > 1 || pressed.key === ' ') {
    typeKey(pressed.key)
    return null
  }
  const letter = typeLetter(pressed.key)
  return letter && {
    ...letter,
    // Felt, since the thumb is on what would show it.
    amend: (to) => {
      if (letter.amend(to) && to.kind !== 'as typed') hapticTap(readNotes().haptics)
    },
  }
}

interface KeyboardDockProps {
  /** Whether nothing is drawn over it, as the visualizer is. */
  shown: boolean
  /** Whether it stands in the Keyboard tab, with the strip to type in, rather than under a note. */
  inSettings: boolean
  /** To the Keyboard tab, and from there back to the open note; null with none open. */
  onSettingsToggle: (() => void) | null
}

export function KeyboardDock({ shown, inSettings, onSettingsToggle }: KeyboardDockProps) {
  const { keyboardShape, slantedLetters, keyTouchShown, tapMarks, pickedAccents } = useNotes()
  const { canUndo } = useEditorActions()
  const takeKeys = useKeyFeedback(shown)
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {inSettings ? <TypingStrip /> : null}
      <KeyboardButtonRow
        buttons={[
          inSettings ? null : { label: 'Editing buttons', icon: 'fa-table-cells', onTap: () => setKeyboardShown(false) },
          { label: 'Undo', icon: 'fa-rotate-left', dimmed: !canUndo, onTap: undo },
          { label: 'Paste', icon: 'fa-paste', onTap: () => { void paste() } },
          onSettingsToggle && { label: 'Keyboard settings', icon: 'fa-sliders', active: inSettings, onTap: onSettingsToggle },
        ]}
      />
      <ThumbKeyboard
        shape={keyboardShape}
        slantedLetters={slantedLetters}
        showsTouch={keyTouchShown}
        tapMarks={tapMarks}
        pickedAccents={pickedAccents}
        onAccentPicked={pickAccent}
        onPress={press}
        onKeys={takeKeys}
      />
    </div>
  )
}
