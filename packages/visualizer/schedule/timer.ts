/**
 * The TIMER: how long a soundscape the listener plays (not one the schedule
 * plays) runs before it stops, and the one rule every end in the app fades
 * by.
 *
 * - One DURATION, picked from the fixed DURATIONS_SEC (10 seconds to 24
 *   hours, TimerPicker.tsx's TIMER_GRID), and the timer ENABLED or not
 *   (a hold on the dock's timer button): disabled plays until stopped, and keeps the duration for when it is
 *   enabled again (`activeTimerSeconds`).
 * - The countdown runs in the native session (SoundscapeSession.java), which
 *   is handed the active duration and its fade: it starts when a soundscape
 *   is started or switched to, stops while paused, and ends in a STOP, which
 *   hands back to the schedule.
 * - Its end fades by docs/fades.md (packages/audio/fades.ts's
 *   timerEndFadeSec): silent when it runs out, instantly for a timer of ten
 *   minutes or less, over the long fade for a longer one.
 */
const H = 3600
const M = 60
/** The timer picker's grid (TimerPicker.tsx), four rows of six: every duration, in seconds. */
export const TIMER_GRID: readonly number[] = [
  90, 10 * M, 60 * M, 4 * H, 10 * H, 24 * H,
  30, 2 * M, 15 * M, 90 * M, 6 * H, 12 * H,
  15, 45, 3 * M, 30 * M, 2 * H, 8 * H,
  10, 20, 60, 5 * M, 45 * M, 3 * H,
]
/** The durations a timer may be, in seconds. */
export const DURATIONS_SEC: readonly number[] = TIMER_GRID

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

/**
 * Time left as the play button shows it: short, and rounded DOWN so it
 * reads as "at least this much left". Seconds below 100 s ("99s"), whole
 * minutes below 100 min ("99m"), hours to one decimal below 10 h ("9.1h"),
 * whole hours from there ("12h").
 */
export function compactRemainingText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  if (total < 100) return `${total}s`
  const minutes = Math.floor(total / M)
  if (minutes < 100) return `${minutes}m`
  const tenths = Math.floor(total / (H / 10))
  return tenths < 100 ? `${Math.floor(tenths / 10)}.${tenths % 10}h` : `${Math.floor(total / H)}h`
}
