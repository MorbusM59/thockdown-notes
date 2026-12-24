/**
 * WHAT THE READER ASKED FOR AND DID NOT GET: an export, a backup or an import
 * that failed. Each is written to the health log (Debugging, Failures) with
 * the error as it came, and said in a few words by a NOTICE, which the
 * desktop app shows in the middle of the escape menu it raises for it
 * (App.tsx, EscapeHoldPanel.tsx). There is one notice, the latest.
 */
import { useSyncExternalStore } from 'react'
import { describeFailure, reportFailure } from '@thockdown/audio/healthLog'

let notice: string | null = null
const listeners = new Set<() => void>()

function publish(next: string | null): void {
  if (next === notice) return
  notice = next
  for (const listener of listeners) listener()
}

/** The system's reasons a reader can do something about; any other is left to the log. */
const REASONS: ReadonlyArray<[RegExp, string]> = [
  [/\bENOSPC\b/, 'the disk is full'],
  [/\b(?:EACCES|EPERM|EROFS)\b/, 'no permission'],
  [/\bENOENT\b/, 'not found'],
  [/\bEBUSY\b/, 'in use by another program'],
]

/** A file name short enough for the notice, its end kept, which tells files of one folder apart. */
function shortName(name: string): string {
  return name.length <= 32 ? name : `${name.slice(0, 15).trimEnd()}…${name.slice(-16).trimStart()}`
}

/**
 * `what` was not done (`PDF not exported`), because of `error`: what was
 * thrown, or a reason in the reader's words as `{ reason }`. `name` is the
 * file it was about, said in front of it (`a.png` `not stored`).
 */
export function reportActionFailure(what: string, error: unknown, name?: string): void {
  const given = typeof error === 'object' && error !== null && 'reason' in error ? String(error.reason) : null
  const detail = given ?? describeFailure(error)
  const reason = given ?? REASONS.find(([code]) => code.test(detail))?.[1]
  reportFailure('app', `${name === undefined ? '' : `${name} `}${what}: ${detail}`)
  const said = name === undefined ? what : `${shortName(name)} ${what}`
  publish(reason ? `${said}: ${reason}` : said)
}

export const readActionFailure = (): string | null => notice

/** The reader has seen it. */
export function dismissActionFailure(): void {
  publish(null)
}

export function subscribeActionFailure(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useActionFailure(): string | null {
  return useSyncExternalStore(subscribeActionFailure, readActionFailure, readActionFailure)
}
