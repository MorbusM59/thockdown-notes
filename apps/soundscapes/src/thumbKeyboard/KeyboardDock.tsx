/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): the thumb keyboard over the whole width, typing into the note
 * by the door a connected keyboard uses (editorActions.ts's `typeKey`), and
 * while its settings have the note's place (KeyboardSettings.tsx) into the
 * typing strip.
 */
import { paste, readTextOnScreen, typeKey, undo, useEditorActions } from '../editorActions'
import { NotesNotice } from '../NotesTab'
import { setKeyboardShown, useNotes } from '../noteStore'
import { TypingStrip } from '../TypingStrip'
import { pressFeedback, useKeyFeedback } from './keyFeedback'
import { ThumbKeyboard, type KeyPress } from './ThumbKeyboard'

const press = (pressed: KeyPress) => {
  if (pressed.isRepeat) {
    // Backspace held on is heard for as long as there is something to delete.
    const { length } = readTextOnScreen()
    typeKey('Backspace')
    if (readTextOnScreen().length !== length) pressFeedback(pressed)
    return
  }
  // Heard before the note takes the key in, which can cost a moment.
  pressFeedback(pressed)
  if (pressed.key !== null) typeKey(pressed.key)
}

interface KeyboardDockProps {
  /** Whether nothing is drawn over it, as the visualizer is. */
  shown: boolean
  settingsOpen: boolean
  onSettingsToggle: () => void
}

export function KeyboardDock({ shown, settingsOpen, onSettingsToggle }: KeyboardDockProps) {
  const { keyboardShape, slantedLetters, keyTouchShown } = useNotes()
  const { canUndo } = useEditorActions()
  const takeKeys = useKeyFeedback(shown)
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {settingsOpen ? <TypingStrip /> : null}
      <ThumbKeyboard
        shape={keyboardShape}
        slantedLetters={slantedLetters}
        showsTouch={keyTouchShown}
        onPress={press}
        onKeys={takeKeys}
        tools={[
          { label: 'Editing buttons', icon: 'fa-table-cells', onTap: () => setKeyboardShown(false) },
          { label: 'Undo', icon: 'fa-rotate-left', dimmed: !canUndo, onTap: undo },
          { label: 'Paste', icon: 'fa-paste', onTap: () => { void paste() } },
          { label: 'Keyboard settings', icon: 'fa-sliders', active: settingsOpen, onTap: onSettingsToggle },
        ]}
      />
    </div>
  )
}
