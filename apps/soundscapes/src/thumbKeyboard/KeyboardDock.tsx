/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): the thumb keyboard over the whole width, typing into the note
 * by the door a connected keyboard uses (editorActions.ts's `typeKey`), and
 * its settings, folded out above it.
 */
import { paste, typeKey, undo, useEditorActions } from '../editorActions'
import { NotesNotice } from '../NotesTab'
import { setKeyboardShown, useNotes } from '../noteStore'
import { KeyboardSettings } from './KeyboardSettings'
import { pressFeedback, useKeySounds } from './keyFeedback'
import { ThumbKeyboard, type KeyPress } from './ThumbKeyboard'

/** Heard and felt first: the note may take a moment to take the key in. */
const press = (pressed: KeyPress) => {
  pressFeedback(pressed)
  if (pressed.key !== null) typeKey(pressed.key)
}

export function KeyboardDock({ settingsOpen, onSettingsToggle }: { settingsOpen: boolean; onSettingsToggle: () => void }) {
  const { keyboardShape } = useNotes()
  const { canUndo } = useEditorActions()
  useKeySounds()
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {settingsOpen ? <KeyboardSettings /> : null}
      <ThumbKeyboard
        shape={keyboardShape}
        onPress={press}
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
