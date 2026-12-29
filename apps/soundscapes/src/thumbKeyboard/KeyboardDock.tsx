/**
 * THE EDITOR'S DOCK AS A KEYBOARD, in place of its buttons (NotesTab.tsx's
 * EditorDock): the thumb keyboard over the whole width, typing into the note
 * by the door a connected keyboard uses (editorActions.ts's `typeKey`), and
 * the sliders for its shape, folded out above it.
 */
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { paste, typeKey, undo, useEditorActions } from '../editorActions'
import { NotesNotice } from '../NotesTab'
import { setKeyboardShape, setKeyboardShown, useNotes } from '../noteStore'
import { KEYBOARD_MEASURES, type KeyboardShape } from './keyboardShape'
import { ThumbKeyboard } from './ThumbKeyboard'

const percent = (value: number) => `${Math.round(value * 100)}%`
const SLIDER_ROWS: readonly (readonly { name: keyof KeyboardShape; trackLabel: string; ariaLabel: string; formatValue?: (value: number) => string }[])[] = [
  [
    { name: 'pitch', trackLabel: 'keys', ariaLabel: 'Distance between the keys of a line' },
    { name: 'lineGap', trackLabel: 'lines', ariaLabel: 'Distance between the lines' },
    { name: 'edgeGap', trackLabel: 'edge', ariaLabel: "Distance from the screen's sides" },
  ],
  [
    { name: 'bend', trackLabel: 'bend', ariaLabel: 'Bend of the lines', formatValue: percent },
    { name: 'angle', trackLabel: 'slope', ariaLabel: 'Slope of the lines in degrees' },
  ],
]

function ShapeSliders() {
  const { keyboardShape } = useNotes()
  return (
    <div className="mobile-keyboard-shape">
      {SLIDER_ROWS.map((row) => (
        <div key={row[0].name} className="typography-sliders">
          {row.map(({ name, ...slider }) => {
            const { min, max, step, initial, fit } = KEYBOARD_MEASURES[name]
            return (
              <div key={name} className="typography-slider">
                <CompactScrollbarSlider {...slider} id={`keyboard-${name}`} min={min} max={max} step={step} value={keyboardShape[name]} defaultValue={initial} onCommit={(value) => setKeyboardShape({ [name]: fit(value) })} />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export function KeyboardDock({ shapeOpen, onShapeToggle }: { shapeOpen: boolean; onShapeToggle: () => void }) {
  const { keyboardShape } = useNotes()
  const { canUndo } = useEditorActions()
  return (
    <div className="mobile-keyboard-dock">
      <NotesNotice />
      {shapeOpen ? <ShapeSliders /> : null}
      <ThumbKeyboard
        shape={keyboardShape}
        onKey={typeKey}
        tools={[
          { label: 'Editing buttons', icon: 'fa-table-cells', onTap: () => setKeyboardShown(false) },
          { label: 'Undo', icon: 'fa-rotate-left', dimmed: !canUndo, onTap: undo },
          { label: 'Paste', icon: 'fa-paste', onTap: () => { void paste() } },
          { label: 'Shape of the keyboard', icon: 'fa-sliders', active: shapeOpen, onTap: onShapeToggle },
        ]}
      />
    </div>
  )
}
