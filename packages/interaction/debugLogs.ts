/**
 * THE DEBUGGING SECTION'S LOGS, for both apps. Every diagnostic log is one
 * `DebugLog` with the same four operations, so a section draws one split
 * button per log (`DebugLogPanel.tsx`) and nothing per log type: switched on
 * or off (`setOn`; a log that is always kept reports `isOn() === null`), read
 * as text, cleared, and told when a line is added, so nothing polls it.
 *
 * Each app REGISTERS its own list once at start (`registerDebugLogs`): the
 * phone's native logs and the desktop's traces differ, the panel and the
 * bookkeeping of what is unseen do not.
 *
 * Most logs are a TRACE: an opt-in buffer of the last lines, switched by a
 * `localStorage` flag so a log left on survives a restart, costing one
 * storage read per would-be line while off. `createTraceLog` is that, once.
 */

export interface DebugLog {
  id: string
  label: string
  icon: string
  /** Whether it records; null for a log that is always kept. */
  isOn: () => boolean | null
  setOn: (on: boolean) => void
  read: () => Promise<string>
  clear: () => void
  /** Told when a line is added; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void
}

export function readFlag(flag: string): boolean {
  if (typeof window === 'undefined') return false
  try { return window.localStorage.getItem(flag) === '1' } catch { return false }
}

export function writeFlag(flag: string, on: boolean): void {
  try {
    if (on) window.localStorage.setItem(flag, '1')
    else window.localStorage.removeItem(flag)
  } catch { /* storage unavailable: the switch stays as it was */ }
}

/** A trace: a `DebugLog` whose lines are written by `append`. */
export interface TraceLog extends DebugLog {
  isOn: () => boolean
  /** Adds a line (no check of `isOn`: callers skip building a line while off). */
  append: (line: string) => void
  /** Replaces the last line (a repeat collapsed into a count). */
  replaceLast: (line: string) => void
  lines: () => readonly string[]
}

export interface TraceLogOptions {
  id: string
  label: string
  icon: string
  /** The `localStorage` key that switches it. */
  flag: string
  /** Lines kept, the oldest dropped first. */
  limit?: number
  /** Also written to the console with this prefix; none for no console line. */
  consolePrefix?: string
  /** Run after the switch changes (a trace that attaches listeners only while on). */
  onToggle?: (on: boolean) => void
}

export function createTraceLog({ id, label, icon, flag, limit = 400, consolePrefix, onToggle }: TraceLogOptions): TraceLog {
  let buffer: string[] = []
  const listeners = new Set<() => void>()
  const notify = () => { for (const listener of listeners) listener() }
  return {
    id,
    label,
    icon,
    isOn: () => readFlag(flag),
    setOn: (on) => { writeFlag(flag, on); onToggle?.(on) },
    read: async () => buffer.join('\n'),
    clear: () => { buffer = [] },
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    append: (line) => {
      buffer.push(line)
      if (buffer.length > limit) buffer.splice(0, buffer.length - limit)
      if (consolePrefix !== undefined) console.log(consolePrefix ? `${consolePrefix} ${line}` : line)
      notify()
    },
    replaceLast: (line) => {
      if (buffer.length === 0) buffer.push(line)
      else buffer[buffer.length - 1] = line
      notify()
    },
    lines: () => buffer,
  }
}

/**
 * WHICH LOGS HOLD LINES NOT YET SHOWN: followed from registration through
 * each log's own `subscribe`, so the section's dashed marks are right whenever
 * it is opened and nothing polls. `revision` moves on every change, for
 * useSyncExternalStore.
 */
let registered: readonly DebugLog[] = []
const unseen = new Set<string>()
let shownId: string | null = null
let revision = 0
const stateListeners = new Set<() => void>()

function changed(): void {
  revision += 1
  for (const listener of stateListeners) listener()
}

/** The app's logs, in the order its section shows them. Called once, at start. */
export function registerDebugLogs(logs: readonly DebugLog[]): void {
  registered = logs
  for (const log of logs) {
    log.subscribe(() => {
      if (log.id !== shownId) unseen.add(log.id)
      changed()
    })
  }
}

export function registeredDebugLogs(): readonly DebugLog[] {
  return registered
}

export function debugLogsRevision(): number {
  return revision
}

export function subscribeDebugLogs(listener: () => void): () => void {
  stateListeners.add(listener)
  return () => { stateListeners.delete(listener) }
}

export function hasUnseenLines(id: string): boolean {
  return unseen.has(id)
}

/** The log shown in the section, or none: a shown log has nothing unseen. */
export function setShownDebugLog(id: string | null): void {
  shownId = id
  if (id) unseen.delete(id)
  changed()
}

export function clearDebugLog(log: DebugLog): void {
  log.clear()
  unseen.delete(log.id)
  changed()
}

/** A switch changed outside the log's own lines (redraws the section). */
export function debugLogSwitched(): void {
  changed()
}
