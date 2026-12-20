/**
 * The timer's picker (timer.ts), the dashboard's content page while the
 * Timer button is open (Dashboard.tsx): TIMER_GRID, four rows of six. A tap
 * on a duration sets it and switches the timer on, then returns to the
 * dashboard. Switching it off is a hold on the dock's timer button.
 */
import { TIMER_GRID, durationLabel, type TimerSettings } from './timer'

export function TimerPicker({ timer, onChange, onPicked }: {
  timer: TimerSettings
  onChange: (update: (timer: TimerSettings) => TimerSettings) => void
  onPicked: () => void
}) {
  return TIMER_GRID.map((cell) => {
    const label = durationLabel(cell)
    const selected = timer.enabled && timer.seconds === cell
    return (
      <button
        key={cell}
        type="button"
        className={`btn-icon options-chip options-loadout-btn timer-btn${selected ? ' is-active' : ''}`}
        aria-pressed={selected}
        aria-label={`Timer ${label}`}
        onClick={() => {
          onChange(() => ({ seconds: cell, enabled: true }))
          onPicked()
        }}
      >
        {label}
      </button>
    )
  })
}
