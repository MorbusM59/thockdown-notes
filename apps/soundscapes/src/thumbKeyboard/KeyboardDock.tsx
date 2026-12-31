/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): a row of buttons, and the thumb keyboard over the whole width, typing into the note
 * by the door a connected keyboard uses (editorActions.ts's `typeKey`), and
 * in the Keyboard tab, under its settings (KeyboardSettings.tsx), into the
 * typing strip, with the active preset's bar in the buttons' place.
 */
import { paste, undo, useEditorActions } from '../editorActions'
import { NotesNotice } from '../noteDock'
import { setKeyboardShown } from '../noteStore'
import { TypingStrip } from '../TypingStrip'
import { KeyboardButtonRow } from './KeyboardButtonRow'
import { KeyboardPresetBar } from './KeyboardPresetBars'
import { Keys } from './Keys'

interface KeyboardDockProps {
  /** Whether nothing is drawn over it, as the visualizer is. */
  shown: boolean
  /** To the Keyboard tab; null where it stands in it, rather than under a note. */
  onSettings: (() => void) | null
}

export function KeyboardDock({ shown, onSettings }: KeyboardDockProps) {
  const { canUndo } = useEditorActions()
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {onSettings === null ? <><TypingStrip /><KeyboardPresetBar /></> : <KeyboardButtonRow
        buttons={[
          { label: 'Editing buttons', icon: 'fa-table-cells', onTap: () => setKeyboardShown(false) },
          { label: 'Undo', icon: 'fa-rotate-left', dimmed: !canUndo, onTap: undo },
          { label: 'Paste', icon: 'fa-paste', onTap: () => { void paste() } },
          { label: 'Keyboard settings', icon: 'fa-sliders', onTap: onSettings },
        ]}
      />}
      <Keys shown={shown} />
    </div>
  )
}
