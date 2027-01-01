/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): the context bar, and the thumb keyboard over the whole width,
 * typing into the note by the door a connected keyboard uses (editorActions.ts's
 * `typeKey`), and in the Keyboard tab, under its settings (KeyboardSettings.tsx), into the
 * typing strip, which stands right above the keys, below the active preset's bar in the buttons' place.
 */
import { useState } from 'react'
import { applyFormat, paste, undo, useEditorActions, useSelectionFormats } from '../editorActions'
import { FORMAT_BUTTONS } from '../formatButtons'
import { NotesNotice } from '../noteDock'
import { TypingStrip } from '../TypingStrip'
import { barKey } from './keyBar'
import { KeyboardButtonRow, type KeyboardButton } from './KeyboardButtonRow'
import { KeyboardPresetBar } from './KeyboardPresetBars'
import { useKeyPageButton } from './keyPage'
import { Keys } from './Keys'

interface NoteActions {
  /** To the Keyboard tab. */
  onSettings: () => void
  landscape: boolean
  onLandscape: () => void
  /** Puts the Editor's buttons back in the keyboard's place. */
  onPutAway: () => void
}

interface KeyboardDockProps {
  /** Whether nothing is drawn over it, as the visualizer is. */
  shown: boolean
  /** What the note it is under gives it to do; null in the Keyboard tab. */
  note: NoteActions | null
  /** On a screen on its side: a half in each lower corner, the note between them. */
  split?: boolean
}

/** The bar under a note. Its last button puts the text formats in the other buttons' place and takes them away again. */
function KeyboardContextBar(note: NoteActions) {
  const [formatsShown, setFormatsShown] = useState(false)
  const last: KeyboardButton = { label: 'Text formats', icon: 'fa-paragraph', active: formatsShown, onTap: () => setFormatsShown(!formatsShown) }
  return formatsShown ? <FormatBar last={last} /> : <UsualBar {...note} last={last} />
}

function UsualBar({ onSettings, landscape, onLandscape, onPutAway, last }: NoteActions & { last: KeyboardButton }) {
  const { canUndo } = useEditorActions()
  const keyPage = useKeyPageButton()
  return (
    <KeyboardButtonRow
      buttons={[
        keyPage,
        { label: 'Undo', icon: 'fa-rotate-left', dimmed: !canUndo, onTap: undo },
        { label: 'Paste', icon: 'fa-paste', onTap: () => { void paste() } },
        { label: 'Keyboard settings', icon: 'fa-sliders', onTap: onSettings },
        { label: 'Landscape', icon: 'fa-mobile-screen mobile-landscape-glyph', active: landscape, onTap: onLandscape },
        { label: 'Keyboard', icon: 'fa-keyboard', active: true, onTap: onPutAway },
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

export function KeyboardDock({ shown, note, split = false }: KeyboardDockProps) {
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {note === null ? <><KeyboardPresetBar /><TypingStrip /></> : <KeyboardContextBar {...note} />}
      <Keys shown={shown} split={split} />
    </div>
  )
}
