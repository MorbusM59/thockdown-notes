/**
 * The timer's picker (timer.ts), shown as the dashboard's content page when
 * the Timer toggle is swiped up (DashboardToggleRow.tsx): every duration in
 * DURATIONS_SEC, four rows of six. A tap sets that duration, switches the
 * timer on and returns to the dashboard.
 */
import { DURATIONS_SEC, durationLabel, type TimerSettings } from './timer'

export function TimerPicker({ timer, onChange, onPicked }: {
  timer: TimerSettings
  onChange: (update: (timer: TimerSettings) => TimerSettings) => void
  onPicked: () => void
}) {
  return DURATIONS_SEC.map((seconds) => {
    const label = durationLabel(seconds)
    const selected = timer.seconds === seconds
    return (
      <button
        key={seconds}
        type="button"
        className={`btn-icon options-color-swatch options-loadout-btn mobile-timer-btn${selected ? ' is-active' : ''}`}
        aria-pressed={selected}
        aria-label={`Timer ${label}`}
        onClick={() => {
          onChange(() => ({ seconds, enabled: true }))
          onPicked()
        }}
      >
        {label}
      </button>
    )
  })
}
