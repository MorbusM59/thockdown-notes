/**
 * The timer's picker (timer.ts), the dashboard's content page while the
 * Timer button is open (DashboardToggleRow.tsx): TIMER_GRID, four rows of
 * six. A tap on a duration sets it and switches the timer on, 'off' switches
 * it off; either returns to the dashboard.
 */
import { TIMER_GRID, durationLabel, type TimerSettings } from './timer'

export function TimerPicker({ timer, onChange, onPicked }: {
  timer: TimerSettings
  onChange: (update: (timer: TimerSettings) => TimerSettings) => void
  onPicked: () => void
}) {
  return TIMER_GRID.map((cell) => {
    const label = cell === 'off' ? 'off' : durationLabel(cell)
    const selected = cell === 'off' ? !timer.enabled : timer.enabled && timer.seconds === cell
    return (
      <button
        key={cell}
        type="button"
        className={`btn-icon options-color-swatch options-loadout-btn mobile-timer-btn${selected ? ' is-active' : ''}`}
        aria-pressed={selected}
        aria-label={cell === 'off' ? 'Timer off' : `Timer ${label}`}
        onClick={() => {
          onChange((current) => (cell === 'off' ? { ...current, enabled: false } : { seconds: cell, enabled: true }))
          onPicked()
        }}
      >
        {label}
      </button>
    )
  })
}
