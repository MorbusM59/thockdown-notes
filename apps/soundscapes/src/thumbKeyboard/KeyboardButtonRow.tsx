/**
 * THE ROW OF EIGHT BUTTONS ABOVE THE THUMB KEYBOARD, a section row as the one
 * under the tabs. Cells nothing has been given to yet, or `null` was, are drawn blank.
 *
 * A finger's tap is read from its own pointer rather than from a click, which
 * a browser gives only to the first finger down: a button works while the
 * other thumb is still on a key. It acts at the lift, since it may take the
 * keyboard away.
 */
import { useRef, type CSSProperties, type PointerEvent } from 'react'
import { SectionRow, SectionRowBlanks } from '@thockdown/interaction/SectionSelector'
import { hapticTap } from '../haptics'
import { readNotes } from '../noteStore'
import { useTakesTouch } from './takeTouch'

const CELLS = 8

export interface KeyboardButton {
  label: string
  icon: string
  active?: boolean
  dimmed?: boolean
  onTap: () => void
}

const isInside = ({ currentTarget, clientX, clientY }: PointerEvent) => {
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect()
  return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
}

export function KeyboardButtonRow({ buttons }: { buttons: readonly (KeyboardButton | null)[] }) {
  const rowRef = useRef<HTMLDivElement | null>(null)
  useTakesTouch(rowRef)
  return (
    <SectionRow>
      <div ref={rowRef} className="options-loadout-grid" style={{ '--section-row-cells': CELLS } as CSSProperties} role="group" aria-label="Keyboard buttons">
        {buttons.map((button, index) => {
          if (button === null) return <SectionRowBlanks key={index} filled={0} cells={1} />
          const { label, icon, active, dimmed, onTap } = button
          return <button
            key={label}
            type="button"
            className={`btn-icon options-chip options-loadout-btn${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`}
            aria-label={label}
            aria-pressed={active}
            aria-disabled={dimmed}
            // Felt as the keys are.
            onPointerDown={() => hapticTap(readNotes().haptics)}
            onPointerUp={(event) => { if (event.pointerType === 'touch' && isInside(event)) onTap() }}
            // A mouse's, or a screen reader's.
            onClick={onTap}
          >
            <span className={`fa-solid ${icon}`} aria-hidden="true" />
          </button>
        })}
        <SectionRowBlanks filled={buttons.length} cells={CELLS} />
      </div>
    </SectionRow>
  )
}
