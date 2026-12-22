// The opt-in pool trace: what decides which song plays and what happens to
// the pool, for a pool that loses songs or a playback that skips through it
// in a real session (Joe, 2026-12-21: picking a song under an artist made
// the list lose songs one by one).
//
// The Debugging section's Pool log: switch on, reproduce, hold the bottom
// half to copy. Read live, so it can be switched on with the symptom on
// screen. Builds nothing while off.
//
// The lines, each stamped with milliseconds since the page loaded:
// - `pick`: a song chosen from the pool (a card), with the song playing.
// - `next`: NEXT asked of the pool (who asked, the song left, the answer).
// - `play`: the player starting a file (audible, crossfading, resuming),
//   `play ok` when it started, `play FAIL` with the error's name and message.
// - `element error` / `ended`: the media element's own events.
// - `purge`: a song that failed, and whether the main process removed it.
// - `follow`: the pool-following rule found the playing song outside the
//   pool, with the query, the pool's size and what it did.
// - `choice`: the library choice set, cleared or dropped (and why).
// - `pool`: the pool list's read, with its size.

import { createTraceLog } from '@thockdown/interaction/debugLogs'

/** The pool trace, a log of the desktop's Debugging section. */
export const poolTraceLog = createTraceLog({ id: 'pool', label: 'Pool', icon: 'fa-list-ol', flag: 'thockdown:debug-pool', consolePrefix: '[pool]' })

/** Appends `line()` while the trace is on; builds nothing while off. */
export function tracePool(line: () => string): void {
  if (!poolTraceLog.isOn()) return
  poolTraceLog.append(`${Math.round(performance.now())} ${line()}`)
}

/** A song as a trace names it: id and file name. */
export function songLabel(song: { id: number; filePath: string } | null | undefined): string {
  if (!song) return 'none'
  return `#${song.id} ${song.filePath.split(/[\\/]/).pop() ?? ''}`
}

/** An error as a trace names it. */
export function errorLabel(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}${error.cause instanceof Error ? ` (${error.cause.name}: ${error.cause.message})` : ''}`
  return String(error)
}
