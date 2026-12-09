/**
 * THE DEBUGGING SECTION'S LOGS (MusicDiagnostics.tsx): every log a phone can
 * keep, each with the same four operations, so the section draws one split
 * button per log and nothing per log type. A log is switched on or off
 * (`setOn`; a log that is always kept has none), read as text and cleared,
 * and tells its subscribers when a line is added, so nothing polls it.
 * Each costs nothing while off.
 */
import { PLAYBACK_LOG_FLAG, setPlaybackLogOn } from './playbackLog'
import { clearHealthLog, healthLogText, subscribeHealthLog } from '@thockdown/audio/healthLog'
import { subscribeBeatTrace } from '@thockdown/visualizer/sound/beatTrace'
import { nativeMusic } from './nativeMusic'
import { clearFrameLog, frameLogOn, frameLogText, resumeFrameLog, setFrameLog, subscribeFrameLog } from './frameLog'
import { layerTestOn, layerTrace, setLayerTest, subscribeLayerTrace } from './visualizerLayerTest'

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

function flagOn(flag: string): boolean {
  try { return localStorage.getItem(flag) === '1' } catch { return false }
}

function setFlag(flag: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(flag, '1')
    else localStorage.removeItem(flag)
  } catch { /* storage unavailable: the switch stays as it was */ }
}

function windowLines(name: '__beatTrace' | '__layerTrace'): string[] {
  const store = window as unknown as Record<string, string[] | undefined>
  return store[name] ?? []
}

const SONG_FLAG = PLAYBACK_LOG_FLAG
const BEAT_FLAG = 'thockdown:debug-beat'
const OUTPUT_FLAG = 'thockdown:debug-output'

/**
 * THE OUTPUT LOG: what the native music's output reports (MusicSession's
 * `diagnostics`), sampled every OUTPUT_READ_MS while on and written only
 * when it changed, at most OUTPUT_LIMIT lines.
 */
const OUTPUT_READ_MS = 500
const OUTPUT_LIMIT = 400
let outputLines: string[] = []
let outputLast = ''
let outputTimer: number | null = null
const outputListeners = new Set<() => void>()

function stamp(): string {
  return new Date().toTimeString().slice(0, 8)
}

function runOutputLog(on: boolean): void {
  if (outputTimer !== null) window.clearInterval(outputTimer)
  outputTimer = null
  if (!on || !nativeMusic) return
  const plugin = nativeMusic
  outputTimer = window.setInterval(() => {
    void plugin.getDiagnostics().then(({ text }) => {
      if (text === outputLast) return
      outputLast = text
      outputLines.push(`${stamp()} ${text}`)
      if (outputLines.length > OUTPUT_LIMIT) outputLines = outputLines.slice(-OUTPUT_LIMIT)
      for (const listener of outputListeners) listener()
    })
  }, OUTPUT_READ_MS)
}

export const DEBUG_LOGS: readonly DebugLog[] = [
  {
    id: 'songs',
    label: 'Playback',
    icon: 'fa-forward-step',
    isOn: () => flagOn(SONG_FLAG),
    setOn: (on) => { setFlag(SONG_FLAG, on); setPlaybackLogOn(on); void nativeMusic?.setPlaybackLog({ on }) },
    read: async () => (nativeMusic ? (await nativeMusic.getPlaybackLog()).text : ''),
    clear: () => { void nativeMusic?.clearPlaybackLog() },
    subscribe: (listener) => {
      const handle = nativeMusic?.addListener('playbackLogged', listener)
      return () => { void handle?.then((registered) => registered.remove()) }
    },
  },
  {
    id: 'output',
    label: 'Output',
    icon: 'fa-volume-high',
    isOn: () => flagOn(OUTPUT_FLAG),
    setOn: (on) => { setFlag(OUTPUT_FLAG, on); runOutputLog(on) },
    read: async () => outputLines.join('\n'),
    clear: () => { outputLines = []; outputLast = '' },
    subscribe: (listener) => { outputListeners.add(listener); return () => { outputListeners.delete(listener) } },
  },
  {
    id: 'beat',
    label: 'Beat trace',
    icon: 'fa-wave-square',
    isOn: () => flagOn(BEAT_FLAG),
    setOn: (on) => setFlag(BEAT_FLAG, on),
    read: async () => windowLines('__beatTrace').join('\n'),
    clear: () => { windowLines('__beatTrace').length = 0 },
    subscribe: subscribeBeatTrace,
  },
  {
    id: 'frames',
    label: 'Frames',
    icon: 'fa-film',
    isOn: frameLogOn,
    setOn: setFrameLog,
    read: async () => frameLogText(),
    clear: clearFrameLog,
    subscribe: subscribeFrameLog,
  },
  {
    id: 'layers',
    label: 'Layer test (next visualizer visit)',
    icon: 'fa-layer-group',
    isOn: layerTestOn,
    setOn: setLayerTest,
    read: async () => layerTrace().join('\n'),
    clear: () => { layerTrace().length = 0 },
    subscribe: subscribeLayerTrace,
  },
  {
    id: 'failures',
    label: 'Failures',
    icon: 'fa-triangle-exclamation',
    isOn: () => null,
    setOn: () => {},
    read: async () => healthLogText(),
    clear: clearHealthLog,
    subscribe: subscribeHealthLog,
  },
]

/** Resumes the logs left on at the last run (the native side forgets its switch with the process). */
export function resumeDebugLogs(): void {
  followLogs()
  if (flagOn(SONG_FLAG)) void nativeMusic?.setPlaybackLog({ on: true })
  if (flagOn(OUTPUT_FLAG)) runOutputLog(true)
  resumeFrameLog()
}

/**
 * WHICH LOGS HOLD LINES NOT YET SHOWN: followed from start-up (`resumeDebugLogs`)
 * through each log's own `subscribe`, so the section's dashed marks are right
 * whenever it is opened and nothing polls. `revision` moves on every change,
 * for useSyncExternalStore.
 */
const unseen = new Set<string>()
let shownId: string | null = null
let revision = 0
const stateListeners = new Set<() => void>()

function changed(): void {
  revision += 1
  for (const listener of stateListeners) listener()
}

function followLogs(): void {
  for (const log of DEBUG_LOGS) {
    log.subscribe(() => {
      if (log.id !== shownId) unseen.add(log.id)
      changed()
    })
  }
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
