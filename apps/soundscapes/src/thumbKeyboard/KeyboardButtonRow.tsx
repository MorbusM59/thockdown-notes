/**
 * THE CONTEXT BAR ABOVE THE THUMB KEYBOARD: eight buttons, a section row as the
 * one under the tabs. Cells nothing has been given to yet are drawn blank. More
 * buttons than eight stand in rows above, so that the last cell keeps its place.
 *
 * A finger's tap is read from its own pointer rather than from a click, which
 * a browser gives only to the first finger down: a button works while the
 * other thumb is still on a key. It acts at the lift, since it may take the
 * keyboard away.
 */
import { useRef, type CSSProperties, type PointerEvent } from 'react'
import { SectionRow, SectionRowBlanks } from '@thockdown/interaction/SectionSelector'
import { ON_SCREEN_KEYS } from '@thockdown/interaction/onScreenKeys'
import { hapticTap } from '../haptics'
import { readKeyboard } from '../noteStore'
import { useTakesTouch } from './takeTouch'

const CELLS = 8

export interface KeyboardButton {
  label: string
  icon?: string
  /** Written on it in the place of an icon. */
  face?: string
  active?: boolean
  dimmed?: boolean
  onTap: () => void
}

const isInside = ({ currentTarget, clientX, clientY }: PointerEvent) => {
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect()
  return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
}

/** `last` is in the last cell, whatever the others are; blank without one. */
export function KeyboardButtonRow({ buttons, last }: { buttons: readonly KeyboardButton[]; last?: KeyboardButton }) {
  const rowRef = useRef<HTMLDivElement | null>(null)
  useTakesTouch(rowRef)
  return (
    <SectionRow>
      <div ref={rowRef} className={`options-loadout-grid${buttons.length >= CELLS ? ' has-rows' : ''}`} style={{ '--section-row-cells': CELLS } as CSSProperties} role="group" aria-label="Keyboard buttons" {...ON_SCREEN_KEYS}>
        {buttons.map((button) => <RowButton key={button.label} {...button} />)}
        <SectionRowBlanks filled={buttons.length + (last ? 1 : 0)} cells={CELLS} />
        {last ? <RowButton {...last} /> : null}
      </div>
    </SectionRow>
  )
}

/** One of them. What holds it must take its touch (takeTouch.ts). */
export function RowButton({ label, icon, face, active, dimmed, onTap }: KeyboardButton) {
  return (
    <button
      type="button"
      className={`btn-icon options-chip options-loadout-btn${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`}
      aria-label={label}
      aria-disabled={dimmed}
      aria-pressed={active}
      // Felt as the keys are.
      onPointerDown={() => hapticTap(readKeyboard().haptics)}
      onPointerUp={(event) => { if (event.pointerType === 'touch' && isInside(event)) onTap() }}
      // A mouse's, or a screen reader's.
      onClick={onTap}
    >
      {icon ? <span className={`fa-solid ${icon}`} aria-hidden="true" /> : <span className="mobile-bar-key-face" aria-hidden="true">{face}</span>}
    </button>
  )
}
