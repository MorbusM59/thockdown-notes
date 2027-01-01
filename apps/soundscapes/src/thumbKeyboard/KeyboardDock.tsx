/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): the context bar, and the thumb keyboard over the whole width,
 * typing into the note by the door a connected keyboard uses (editorActions.ts's
 * `typeKey`), and in the Keyboard tab, under its settings (KeyboardSettings.tsx), into the
 * typing strip, with the active preset's bar in the buttons' place.
 */
import { useState } from 'react'
import { applyFormat, paste, undo, useEditorActions, useSelectionFormats } from '../editorActions'
import { FORMAT_BUTTONS } from '../formatButtons'
import { NotesNotice } from '../noteDock'
import { setKeyboardShown } from '../noteStore'
import { TypingStrip } from '../TypingStrip'
import { barKey } from './keyBar'
import { KeyboardButtonRow, type KeyboardButton } from './KeyboardButtonRow'
import { KeyboardPresetBar } from './KeyboardPresetBars'
import { Keys } from './Keys'

interface KeyboardDockProps {
  /** Whether nothing is drawn over it, as the visualizer is. */
  shown: boolean
  /** To the Keyboard tab; null where it stands in it, rather than under a note. */
  onSettings: (() => void) | null
  /** On a screen on its side: a half in each lower corner, the note between them. */
  split?: boolean
}

/** The bar under a note. Its last button puts the text formats in the other buttons' place and takes them away again. */
function KeyboardContextBar({ onSettings }: { onSettings: () => void }) {
  const [formatsShown, setFormatsShown] = useState(false)
  const last: KeyboardButton = { label: 'Text formats', icon: 'fa-paragraph', active: formatsShown, onTap: () => setFormatsShown(!formatsShown) }
  return formatsShown ? <FormatBar last={last} /> : <UsualBar onSettings={onSettings} last={last} />
}

function UsualBar({ onSettings, last }: { onSettings: () => void; last: KeyboardButton }) {
  const { canUndo } = useEditorActions()
  return (
    <KeyboardButtonRow
      buttons={[
        { label: 'Editing buttons', icon: 'fa-table-cells', onTap: () => setKeyboardShown(false) },
        { label: 'Undo', icon: 'fa-rotate-left', dimmed: !canUndo, onTap: undo },
        { label: 'Paste', icon: 'fa-paste', onTap: () => { void paste() } },
        { label: 'Keyboard settings', icon: 'fa-sliders', onTap: onSettings },
      ]}
      last={last}
    />
  )
}

function FormatBar({ last }: { last: KeyboardButton }) {
  const formats = useSelectionFormats()
  const buttons = FORMAT_BUTTONS.map(([name, label, , isOn]) => {
    const { icon, face } = barKey(name)
    return { label, icon, face, active: isOn && formats ? isOn(formats) : undefined, onTap: () => applyFormat(name) }
  })
  return <KeyboardButtonRow buttons={buttons} last={last} />
}

export function KeyboardDock({ shown, onSettings, split = false }: KeyboardDockProps) {
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {onSettings === null ? <><TypingStrip /><KeyboardPresetBar /></> : <KeyboardContextBar onSettings={onSettings} />}
      <Keys shown={shown} split={split} />
    </div>
  )
}
