import { type CSSProperties, useEffect, useRef } from 'react'
import { startHeldRepeat } from './heldRepeat'
import { onPressLeave } from './holdTiming'
import type { NumberKeysField } from './numberKeysRegister'
import { ON_SCREEN_KEYS } from './onScreenKeys'
import type { NumberKey } from './numberText'

const REPEAT_MS = 50

/** Two rows of seven, with Enter after them. Where there is no sign, the point is as tall as both rows and takes its place. */
const SIGNED_KEYS: readonly NumberKey[] = ['1', '2', '3', '4', '5', 'sign', 'backspace', '6', '7', '8', '9', '0', '.']
const UNSIGNED_KEYS: readonly NumberKey[] = ['1', '2', '3', '4', '5', '.', 'backspace', '6', '7', '8', '9', '0']
const COLUMNS = 7

const FACES: Partial<Record<NumberKey, { label: string; icon: string }>> = {
  sign: { label: 'Plus or minus', icon: 'fa-plus-minus' },
  backspace: { label: 'Backspace', icon: 'fa-delete-left' },
}

/**
 * THE NUMBER KEYS: two rows of chips that type into a number field
 * (NumberField.tsx), for a `SectionRow`. A key types as the finger lands, as on
 * a keyboard, and Backspace repeats while it is held. The sign key is there
 * only for a number that may be negative. Enter ends the typing and keeps the
 * number, as a tap anywhere else does.
 */
export function NumberKeys({ field }: { field: NumberKeysField }) {
  const keys = field.signed ? SIGNED_KEYS : UNSIGNED_KEYS
  const endRepeatRef = useRef<(() => void) | null>(null)
  const endRepeat = () => {
    endRepeatRef.current?.()
    endRepeatRef.current = null
  }
  useEffect(() => () => endRepeatRef.current?.(), [])
  return (
    <div {...ON_SCREEN_KEYS} className="options-loadout-grid number-keys" role="group" aria-label="Number keys" style={{ '--section-row-cells': COLUMNS } as CSSProperties}>
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          className="btn-icon options-chip options-loadout-btn"
          style={key === '.' && !field.signed ? { gridRow: 'span 2' } : undefined}
          aria-label={FACES[key]?.label ?? key}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            endRepeat()
            field.press(key)
            if (key === 'backspace') endRepeatRef.current = startHeldRepeat(() => field.press(key), REPEAT_MS)
          }}
          onPointerUp={endRepeat}
          onPointerCancel={endRepeat}
          onPointerLeave={onPressLeave(endRepeat)}
          // A click with no press before it: a screen reader's, or a key's.
          onClick={(event) => { if (event.detail === 0) field.press(key) }}
        >
          {FACES[key] ? <span className={`fa-solid ${FACES[key].icon}`} aria-hidden="true" /> : key}
        </button>
      ))}
      {/* On the click, not the landing: it takes the keys away, and what is under them must not get the rest of the press. */}
      <button type="button" className="btn-icon options-chip options-loadout-btn" aria-label="Enter" onClick={field.leave}>
        <span className="fa-solid fa-arrow-turn-down fa-rotate-90" aria-hidden="true" />
      </button>
    </div>
  )
}
