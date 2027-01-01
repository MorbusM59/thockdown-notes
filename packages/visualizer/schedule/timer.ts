/**
 * The TIMER: how long a soundscape the listener plays (not one the schedule
 * plays) runs before it stops, and the one rule every end in the app fades
 * by.
 *
 * - One DURATION, any whole number of seconds up to MAX_TIMER_SECONDS, set
 *   in the picker (TimerPicker.tsx: hours, minutes and seconds dragged out,
 *   or a QUICK ACCESS entry), and the timer ENABLED or not (a hold on the
 *   dock's timer button): disabled plays until stopped, and keeps the
 *   duration for when it is enabled again (`activeTimerSeconds`).
 * - The QUICK ACCESS entries are the listener's own list of durations,
 *   stored with the timer (`presets`), starting empty. On the phone the
 *   picker leads with the AUTO entry, the duration the timer shares with
 *   Android Auto, which cycles through FACTORY_DURATIONS_SEC; it is set and
 *   edited like any entry but cannot be deleted.
 * - The countdown runs in the native session (SoundscapeSession.java), which
 *   is handed the active duration and its fade: it starts when a soundscape
 *   is started or switched to, stops while paused, and ends in a STOP, which
 *   hands back to the schedule.
 * - Its end fades by docs/fades.md (packages/audio/fades.ts's
 *   timerEndFadeSec): silent when it runs out, instantly for a timer of ten
 *   minutes or less, over the long fade for a longer one.
 */
import { DRAG_FIRST_STEP_PX } from '@thockdown/interaction/holdTiming'

const H = 3600
const M = 60

/** What each of the picker's three fields accepts at most (Joe, 2026-12-20). */
export const TIMER_PART_MAX = { hours: 99, minutes: 59, seconds: 59 } as const
export const MAX_TIMER_SECONDS = TIMER_PART_MAX.hours * H + TIMER_PART_MAX.minutes * M + TIMER_PART_MAX.seconds

/** The factory durations: Android Auto's list (writeFactoryLibrary.ts). */
export const FACTORY_DURATIONS_SEC: readonly number[] = [
  10, 15, 20, 30, 45, 60, 90, 2 * M, 3 * M, 5 * M, 10 * M, 15 * M,
  30 * M, 45 * M, 60 * M, 90 * M, 2 * H, 3 * H, 4 * H, 6 * H, 8 * H, 10 * H, 12 * H, 24 * H,
]

export interface TimerSettings {
  /** The duration, in seconds: 1 to MAX_TIMER_SECONDS. */
  seconds: number
  /** The timer runs; off, a soundscape plays until stopped. */
  enabled: boolean
  /** The quick access durations, in seconds, shortest first, no repeats. */
  presets: number[]
}

export const DEFAULT_TIMER: TimerSettings = { seconds: 15 * M, enabled: false, presets: [] }

/** How long the timer runs, in seconds, or 0 when it is off. */
export function activeTimerSeconds(timer: TimerSettings): number {
  return timer.enabled ? timer.seconds : 0
}

function validDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_TIMER_SECONDS
}

/** A list of durations made safe: valid ones only, shortest first, each once. */
export function normalizeQuick(list: readonly number[]): number[] {
  return [...new Set(list.filter(validDuration))].sort((a, b) => a - b)
}

export function sanitizeTimer(input: unknown): TimerSettings {
  const record = (input ?? {}) as { seconds?: unknown; enabled?: unknown; presets?: unknown }
  return {
    seconds: validDuration(record.seconds) ? record.seconds : DEFAULT_TIMER.seconds,
    enabled: record.enabled === true,
    presets: Array.isArray(record.presets) ? normalizeQuick(record.presets) : [],
  }
}

/** Seconds split into the picker's three fields. */
export function splitDuration(sec: number): { hours: number; minutes: number; seconds: number } {
  return { hours: Math.floor(sec / H), minutes: Math.floor((sec % H) / M), seconds: sec % M }
}

/** A duration as text: "2h 25m 21s", a part that is zero left out ("2h 2s"). */
export function durationText(sec: number): string {
  const { hours, minutes, seconds } = splitDuration(sec)
  const parts = [hours ? `${hours}h` : '', minutes ? `${minutes}m` : '', seconds ? `${seconds}s` : ''].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : '0s'
}

/**
 * A field's value from how far the finger is from where the press began:
 * 0 inside the first DRAG_FIRST_STEP_PX, then one more every FIELD_STEP_PX
 * (times `stepScale`: the hours field takes twice the distance),
 * up to the field's maximum.
 */
export const FIELD_STEP_PX = 5
export function fieldValueAtDistance(distancePx: number, max: number, stepScale = 1): number {
  if (distancePx < DRAG_FIRST_STEP_PX) return 0
  return Math.min(max, 1 + Math.floor((distancePx - DRAG_FIRST_STEP_PX) / (FIELD_STEP_PX * stepScale)))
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
 * Time left as the play button shows it: a number over its unit, rounded
 * DOWN so it reads as "at least this much left". Seconds below 100 s
 * ("99" secs), whole minutes below 100 min ("99" mins), hours to one
 * decimal below 10 h ("9.1" hours), whole hours from there ("12" hours).
 */
export function compactRemaining(ms: number): { value: string; unit: 'hours' | 'mins' | 'secs' } {
  const total = Math.max(0, Math.floor(ms / 1000))
  if (total < 100) return { value: `${total}`, unit: 'secs' }
  const minutes = Math.floor(total / M)
  if (minutes < 100) return { value: `${minutes}`, unit: 'mins' }
  const tenths = Math.floor(total / (H / 10))
  return { value: tenths < 100 ? `${Math.floor(tenths / 10)}.${tenths % 10}` : `${Math.floor(total / H)}`, unit: 'hours' }
}
