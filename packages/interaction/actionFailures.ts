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

/**
 * `what` was not done (`PDF not exported`), because of `error`: what was
 * thrown, or a reason in the reader's words as `{ reason }`.
 */
export function reportActionFailure(what: string, error: unknown): void {
  const told = typeof error === 'object' && error !== null && 'reason' in error ? String(error.reason) : null
  const detail = told ?? describeFailure(error)
  const reason = told ?? REASONS.find(([code]) => code.test(detail))?.[1]
  reportFailure('app', `${what}: ${detail}`)
  publish(reason ? `${what}: ${reason}` : what)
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
