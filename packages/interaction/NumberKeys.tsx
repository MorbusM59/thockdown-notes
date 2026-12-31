import { type CSSProperties, useEffect, useRef } from 'react'
import { startHeldRepeat } from './heldRepeat'
import { onPressLeave } from './holdTiming'
import type { NumberKeysField } from './numberKeysRegister'
import type { NumberKey } from './numberText'

const REPEAT_MS = 50

const DIGITS_AND_POINT: readonly NumberKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.']

const FACES: Partial<Record<NumberKey, { label: string; icon: string }>> = {
  sign: { label: 'Plus or minus', icon: 'fa-plus-minus' },
  backspace: { label: 'Backspace', icon: 'fa-delete-left' },
}

/**
 * THE NUMBER KEYS: one row of chips that types into a number field
 * (NumberField.tsx), for a `SectionRow`. A key types as the finger lands, as on
 * a keyboard, and Backspace repeats while it is held. The sign key is there
 * only for a number that may be negative.
 */
export function NumberKeys({ field }: { field: NumberKeysField }) {
  const keys: readonly NumberKey[] = [...DIGITS_AND_POINT, ...(field.signed ? ['sign' as const] : []), 'backspace']
  const endRepeatRef = useRef<(() => void) | null>(null)
  const endRepeat = () => {
    endRepeatRef.current?.()
    endRepeatRef.current = null
  }
  useEffect(() => () => endRepeatRef.current?.(), [])
  return (
    <div className="options-loadout-grid number-keys" role="group" aria-label="Number keys" style={{ '--section-row-cells': keys.length } as CSSProperties}>
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          className="btn-icon options-chip options-loadout-btn"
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
    </div>
  )
}
