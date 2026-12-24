/**
 * A button whose tap does one thing and whose hold another; the click after a
 * hold is swallowed. A right click does what the hold does at once, so a
 * mouse need not wait out the hold; a finger always holds. The same meaning
 * under both gestures, which is the mapping a later universal gesture table
 * will state for every control rather than this one.
 *
 * `hold` says which of the two hold thresholds the hold is (holdTiming.ts):
 * `confirm` for "this one, not the one beside it", `commit` for a hold that
 * cannot be undone (saving over a play preset). Required, so a control
 * cannot inherit a threshold it never chose.
 *
 * `active` is the pressed look (a menu open, the schedule playing); `dimmed`
 * fades the icon (a switch that is off, a log with no lines not yet shown).
 */
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react'
import { armHold, HOLD_COMMIT_MS, HOLD_CONFIRM_MS, onPressLeave } from './holdTiming'

export function TapHoldButton({ hold, label, active, dimmed = false, className = '', style, onTap, onHold, children }: { hold: 'confirm' | 'commit'; label: string; active: boolean; dimmed?: boolean; className?: string; style?: CSSProperties; onTap: () => void; onHold: () => void; children: ReactNode }) {
  const holdRef = useRef<(() => void) | null>(null)
  const swallowRef = useRef(false)
  useEffect(() => () => holdRef.current?.(), [])
  const end = () => {
    holdRef.current?.()
    holdRef.current = null
  }
  return (
    <button
      type="button"
      className={`btn-icon options-chip options-loadout-btn${className ? ` ${className}` : ''}${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`}
      style={style}
      aria-label={label}
      aria-pressed={active}
      data-secondary-press="action"
      onClick={() => {
        if (swallowRef.current) {
          swallowRef.current = false
          return
        }
        onTap()
      }}
      onPointerDown={(event) => {
        swallowRef.current = false
        end()
        if (event.button === 2) {
          onHold()
          return
        }
        if (event.button !== 0) return
        holdRef.current = armHold(() => {
          holdRef.current = null
          swallowRef.current = true
          onHold()
        }, hold === 'commit' ? HOLD_COMMIT_MS : HOLD_CONFIRM_MS)
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={onPressLeave(end)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
    </button>
  )
}
