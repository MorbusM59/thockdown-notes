/**
 * THE DESKTOP'S SOUNDKEEPER SESSION: regular mode, the timer and the schedule,
 * by the rules of docs/soundkeeper-session.md (the phone's SoundscapeSession.java
 * is the reference and is not shared: Joe, 2026-12-06). Pure: every function
 * takes the moment it happens at, so the rules are tested without clocks
 * (soundkeeperSession.test.ts, named by rule).
 */

export type Regular = 'playing' | 'paused' | 'stopped'
export type Source = 'regular' | 'schedule' | 'none'

/** P4: a pause left this long becomes a stop, handing back to the schedule. */
export const PAUSE_STOP_MS = 30 * 60 * 1000

export interface SessionState {
  regular: Regular
  /** When regular mode was paused (P4), else null. */
  pausedAt: number | null
  /** When the timer's countdown ends (T1-T3), else null: no countdown runs. */
  timerEndsAt: number | null
  /** The schedule's switch. */
  scheduleEnabled: boolean
  /** The entry the schedule's run is in at the last moment seen (null: no run), so a run BEGINNING is told apart (P6). */
  scheduledId: string | null
}

export const INITIAL_SESSION: SessionState = { regular: 'stopped', pausedAt: null, timerEndsAt: null, scheduleEnabled: false, scheduledId: null }

/** S1/S2: where what is heard comes from. A scheduled run counts only with the schedule switched on. */
export function sourceOf(state: SessionState): Source {
  if (state.regular !== 'stopped') return 'regular'
  return state.scheduleEnabled && state.scheduledId !== null ? 'schedule' : 'none'
}

/** P1, T2: play starts regular mode and the whole timer again (`timerSec` null: no timer). */
export function play(state: SessionState, now: number, timerSec: number | null): SessionState {
  return { ...state, regular: 'playing', pausedAt: null, timerEndsAt: timerSec === null ? null : now + timerSec * 1000 }
}

/** T2: a change of soundscape while playing restarts the countdown. */
export function soundscapeChanged(state: SessionState, now: number, timerSec: number | null): SessionState {
  return state.regular === 'playing' ? play(state, now, timerSec) : state
}

/**
 * P2, P3, T2: pause. Regular play pauses and its countdown ends; a scheduled
 * run heard (regular mode stopped) switches the schedule off instead.
 */
export function pause(state: SessionState, now: number): SessionState {
  if (state.regular === 'playing') return { ...state, regular: 'paused', pausedAt: now, timerEndsAt: null }
  if (sourceOf(state) === 'schedule') return { ...state, scheduleEnabled: false }
  return state
}

/** P5: stop. */
export function stop(state: SessionState): SessionState {
  return { ...state, regular: 'stopped', pausedAt: null, timerEndsAt: null }
}

export function setScheduleEnabled(state: SessionState, on: boolean): SessionState {
  return { ...state, scheduleEnabled: on }
}

/**
 * Time passing, with the schedule's run at `now` (`scheduledId`, from
 * scheduleClock.ts): T3, the timer's end stops regular mode; P4, a long pause
 * becomes a stop; P6, a run beginning while paused takes over.
 */
export function advance(state: SessionState, now: number, scheduledId: string | null): SessionState {
  let next = state
  if (next.timerEndsAt !== null && now >= next.timerEndsAt) next = stop(next)
  if (next.regular === 'paused' && next.pausedAt !== null && now - next.pausedAt >= PAUSE_STOP_MS) next = stop(next)
  const runBegins = scheduledId !== null && scheduledId !== state.scheduledId && next.scheduleEnabled
  if (next.regular === 'paused' && runBegins) next = stop(next)
  return next.scheduledId === scheduledId ? next : { ...next, scheduledId }
}

/** The next moment `advance` could change something, for one timer rather than a poll; null when nothing is pending. */
export function nextDeadline(state: SessionState): number | null {
  const candidates = [state.timerEndsAt, state.regular === 'paused' && state.pausedAt !== null ? state.pausedAt + PAUSE_STOP_MS : null]
    .filter((at): at is number => at !== null)
  return candidates.length === 0 ? null : Math.min(...candidates)
}
