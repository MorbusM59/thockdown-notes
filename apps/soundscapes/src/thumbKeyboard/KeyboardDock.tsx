/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): the thumb keyboard over the whole width, typing into the note
 * by the door a connected keyboard uses (editorActions.ts's `typeKey`), and
 * its settings, folded out above it.
 */
import { paste, typeKey, undo, useEditorActions } from '../editorActions'
import { NotesNotice } from '../NotesTab'
import { readNoteText, setKeyboardShown, useNotes } from '../noteStore'
import { KeyboardSettings } from './KeyboardSettings'
import { pressFeedback, useKeyFeedback } from './keyFeedback'
import { ThumbKeyboard, type KeyPress } from './ThumbKeyboard'

const press = (pressed: KeyPress) => {
  if (pressed.isRepeat) {
    // Backspace held on is heard for as long as there is something to delete.
    const { length } = readNoteText()
    typeKey('Backspace')
    if (readNoteText().length !== length) pressFeedback(pressed)
    return
  }
  // Heard before the note takes the key in, which can cost a moment.
  pressFeedback(pressed)
  if (pressed.key !== null) typeKey(pressed.key)
}

export function KeyboardDock({ settingsOpen, onSettingsToggle }: { settingsOpen: boolean; onSettingsToggle: () => void }) {
  const { keyboardShape } = useNotes()
  const { canUndo } = useEditorActions()
  const takeKeys = useKeyFeedback()
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {settingsOpen ? <KeyboardSettings /> : null}
      <ThumbKeyboard
        shape={keyboardShape}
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
