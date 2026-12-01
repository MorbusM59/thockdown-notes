/**
 * The TIMER: how long a soundscape the listener plays (not one the schedule
 * plays) runs before it stops, and the one rule every end in the app fades
 * by.
 *
 * - One DURATION, picked from the fixed DURATIONS_SEC (10 seconds to 12
 *   hours, TimerPicker.tsx's TIMER_GRID), and the timer ENABLED or not:
 *   disabled plays until stopped, and keeps the duration for when it is
 *   enabled again (`activeTimerSeconds`).
 * - The countdown runs in the native session (SoundscapeSession.java), which
 *   is handed the active duration and its fade: it starts when a soundscape
 *   is started or switched to, stops while paused, and ends in a STOP, which
 *   hands back to the schedule.
 * - THE FADE RULE (`fadeSecFor`): whatever ends, a timed play or a
 *   scheduled entry, is silent at its end time, having faded out over 10%
 *   of the time it was set to play, at most five minutes. Written here
 *   only; the schedule's events and the timer both carry the number they
 *   came to, so the native side does not restate it.
 */
const H = 3600
const M = 60
/** The timer picker's grid (TimerPicker.tsx), four rows of six: every duration, in seconds, and 'off'. */
export const TIMER_GRID: readonly (number | 'off')[] = [
  90, 10 * M, 60 * M, 4 * H, 10 * H, 'off',
  30, 2 * M, 15 * M, 90 * M, 6 * H, 12 * H,
  15, 45, 3 * M, 30 * M, 2 * H, 8 * H,
  10, 20, 60, 5 * M, 45 * M, 3 * H,
]
/** The durations a timer may be, in seconds. */
export const DURATIONS_SEC: readonly number[] = TIMER_GRID.filter((cell): cell is number => cell !== 'off')
const MAX_FADE_SEC = 5 * 60
const FADE_SHARE = 0.1

export interface TimerSettings {
  /** The duration, in seconds: one of DURATIONS_SEC. */
  seconds: number
  /** The timer runs; off, a soundscape plays until stopped. */
  enabled: boolean
}

export const DEFAULT_TIMER: TimerSettings = { seconds: 15 * M, enabled: false }

/** How long the timer runs, in seconds, or 0 when it is off. */
export function activeTimerSeconds(timer: TimerSettings): number {
  return timer.enabled ? timer.seconds : 0
}

/** The fade an end takes, for something set to play `playSec`: 10% of it, at most five minutes. */
export function fadeSecFor(playSec: number): number {
  return Math.min(playSec * FADE_SHARE, MAX_FADE_SEC)
}

/** A stored duration made safe: the nearest of DURATIONS_SEC. */
function snapDuration(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return DURATIONS_SEC.reduce((best, candidate) => (Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best))
}

export function sanitizeTimer(input: unknown): TimerSettings {
  const record = (input ?? {}) as { seconds?: unknown; enabled?: unknown }
  return { seconds: snapDuration(record.seconds, DEFAULT_TIMER.seconds), enabled: record.enabled === true }
}

/** A duration as its button shows it: seconds up to 90, minutes up to 90, hours from 2. */
export function durationLabel(sec: number): string {
  return sec <= 90 ? `${sec} s` : sec < 2 * H ? `${Math.round(sec / M)} m` : `${Math.round(sec / H)} h`
}

/** Time left as h:mm:ss with no leading zeros: 1:05:09, 5:09, 0:09. */
export function remainingText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}
