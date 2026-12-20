/**
 * The timer's picker (timer.ts), the dashboard's content page while the
 * Timer button is open (Dashboard.tsx), in both apps. A six-column grid
 * sitting at the bottom of the page, top to bottom:
 *
 * - on the phone, the AUTO entry first (timer.ts: editable, never deleted), then
 * - the QUICK ACCESS entries, two columns and half a row each. A tap sets
 *   the timer to the entry and closes the page. A hold EDITS the entry: its
 *   duration is loaded into the three fields and it shows pressed; a tap or
 *   hold on it again stops editing without saving.
 * - the labels hours / minutes / seconds, half a row, over
 * - the three FIELDS, two columns and a whole row each. A field is set by
 *   dragging away from it: its value is the distance from where the press
 *   began (`fieldValueAtDistance`), so a tap alone sets it to 0. Each starts
 *   at 0 when the page opens.
 * - half a row: one column SAVES the fields as a new quick access entry
 *   (DELETES the entry while one is edited), five columns SET THE TIMER to
 *   the fields and close the page (SAVE the edited entry while one is).
 *
 * The fields keep the finger on touch (`data-touch-handle`, touchScroll.ts):
 * a drag in any direction is the gesture, never a swipe of the page.
 */
import { useRef, useState, type PointerEvent } from 'react'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { durationText, fieldValueAtDistance, normalizeQuick, splitDuration, TIMER_PART_MAX, type TimerSettings } from './timer'

type Part = keyof typeof TIMER_PART_MAX
const PARTS: readonly { part: Part; label: string; unit: string }[] = [
  { part: 'hours', label: 'hours', unit: 'h' },
  { part: 'minutes', label: 'minutes', unit: 'm' },
  { part: 'seconds', label: 'seconds', unit: 's' },
]
const BUTTON = 'btn-icon options-chip options-loadout-btn timer-picker-btn'
/** How many FIELD_STEP_PX one step of a field takes: hours step at half the rate (Joe, 2026-12-20). */
const FIELD_STEP_SCALE: Record<Part, number> = { hours: 2, minutes: 1, seconds: 1 }
const ZERO = { hours: 0, minutes: 0, seconds: 0 }

function DragField({ part, label, unit, value, onValue }: { part: Part; label: string; unit: string; value: number; onValue: (value: number) => void }) {
  const startRef = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const fromPress = (event: PointerEvent<HTMLButtonElement>) => {
    const start = startRef.current
    if (!start || start.pointerId !== event.pointerId) return
    onValue(fieldValueAtDistance(Math.hypot(event.clientX - start.x, event.clientY - start.y), TIMER_PART_MAX[part], FIELD_STEP_SCALE[part]))
  }
  return (
    <button
      type="button"
      className={`${BUTTON} timer-picker-field`}
      aria-label={`${label}: ${value}. Drag away from it to set, tap for 0`}
      data-touch-handle=""
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        startRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
        onValue(0)
      }}
      onPointerMove={fromPress}
      onPointerUp={(event) => { fromPress(event); startRef.current = null }}
      onPointerCancel={() => { startRef.current = null }}
    >
      {value}{unit}
    </button>
  )
}

export function TimerPicker({ timer, onChange, onPicked, autoEntry = false, className = '' }: {
  timer: TimerSettings
  onChange: (update: (timer: TimerSettings) => TimerSettings) => void
  /** The page is done with: back to the dashboard. */
  onPicked: () => void
  /** Lead with the AUTO entry (the phone): the timer's duration, which Android Auto shares; set and edited like any entry, never deleted. */
  autoEntry?: boolean
  className?: string
}) {
  const [fields, setFields] = useState(ZERO)
  /** The entry being edited: a quick access entry by its duration (entries are unique), or the AUTO entry. */
  const [editing, setEditing] = useState<number | 'auto' | null>(null)
  const total = fields.hours * 3600 + fields.minutes * 60 + fields.seconds
  const setTimerTo = (seconds: number) => {
    onChange((current) => ({ ...current, seconds, enabled: true }))
    onPicked()
  }
  const replaceQuick = (remove: number | null, add: number | null) => {
    onChange((current) => ({
      ...current,
      presets: normalizeQuick([...current.presets.filter((entry) => entry !== remove), ...(add === null ? [] : [add])]),
    }))
  }
  const toggleEditing = (entry: number | 'auto') => {
    if (editing === entry) {
      setEditing(null)
      return
    }
    setEditing(entry)
    setFields(splitDuration(entry === 'auto' ? timer.seconds : entry))
  }
  return (
    <div className={`timer-picker ${className}`} role="group" aria-label="Timer">
      <div className="timer-picker-grid">
        {autoEntry ? (
          <TapHoldButton
            className="timer-picker-btn timer-picker-half timer-picker-wide"
            active={editing === 'auto'}
            label={editing === 'auto'
              ? `${durationText(timer.seconds)}, shared with Android Auto, being edited: tap or hold to stop editing`
              : `${durationText(timer.seconds)}, shared with Android Auto: tap to set the timer, hold to edit`}
            onTap={() => { if (editing === 'auto') setEditing(null); else setTimerTo(timer.seconds) }}
            onHold={() => toggleEditing('auto')}
          >
            <span className="fa-solid fa-car timer-picker-auto-icon" aria-hidden="true" />{durationText(timer.seconds)}
          </TapHoldButton>
        ) : null}
        {timer.presets.map((entry) => (
          <TapHoldButton
            key={entry}
            className="timer-picker-btn timer-picker-half timer-picker-wide"
            active={editing === entry}
            label={editing === entry
              ? `${durationText(entry)}, being edited: tap or hold to stop editing`
              : `${durationText(entry)}: tap to set the timer, hold to edit`}
            onTap={() => { if (editing === entry) setEditing(null); else setTimerTo(entry) }}
            onHold={() => toggleEditing(entry)}
          >
            {durationText(entry)}
          </TapHoldButton>
        ))}
      </div>
      <div className="timer-picker-grid">
        {PARTS.map(({ part, label }) => (
          <span key={part} className="timer-picker-label timer-picker-half timer-picker-wide" aria-hidden="true">{label}</span>
        ))}
        {PARTS.map(({ part, label, unit }) => (
          <DragField key={part} part={part} label={label} unit={unit} value={fields[part]} onValue={(value) => setFields((current) => ({ ...current, [part]: value }))} />
        ))}
        {editing === null ? (
          <button
            type="button"
            className={`${BUTTON} timer-picker-half${total > 0 ? '' : ' is-dimmed'}`}
            aria-label="Save as a quick access entry"
            disabled={total === 0}
            onClick={() => replaceQuick(null, total)}
          >
            <span className="fa-solid fa-floppy-disk" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className={`${BUTTON} timer-picker-half${editing === 'auto' ? ' is-dimmed' : ''}`}
            aria-label={editing === 'auto' ? 'The Android Auto entry cannot be deleted' : `Delete the quick access entry ${durationText(editing)}`}
            disabled={editing === 'auto'}
            onClick={() => {
              if (editing === 'auto') return
              replaceQuick(editing, null)
              setEditing(null)
            }}
          >
            <span className="fa-solid fa-trash-can" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className={`${BUTTON} timer-picker-half timer-picker-action${total > 0 ? '' : ' is-dimmed'}`}
          disabled={total === 0}
          onClick={() => {
            if (editing === null) {
              setTimerTo(total)
              return
            }
            if (editing === 'auto') onChange((current) => ({ ...current, seconds: total }))
            else replaceQuick(editing, total)
            setEditing(null)
          }}
        >
          {editing === null ? 'Set timer!' : 'Save timer!'}
        </button>
      </div>
    </div>
  )
}
