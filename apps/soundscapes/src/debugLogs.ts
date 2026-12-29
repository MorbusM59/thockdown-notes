/**
 * THE PHONE'S DEBUGGING LOGS (MusicDiagnostics.tsx), registered with the
 * shared Debugging section (`@thockdown/interaction/debugLogs`). Each costs
 * nothing while off.
 */
import { PLAYBACK_LOG_FLAG, setPlaybackLogOn } from './playbackLog'
import { readFlag as flagOn, registerDebugLogs, writeFlag as setFlag, type DebugLog } from '@thockdown/interaction/debugLogs'
import { failuresDebugLog } from '@thockdown/interaction/failuresDebugLog'
import { beatTraceLog } from '@thockdown/visualizer/sound/beatTrace'
import { keySoundsLog } from './nativeKeySounds'
import { nativeMusic } from './nativeMusic'
import { clearFrameLog, frameLogOn, frameLogText, resumeFrameLog, setFrameLog, subscribeFrameLog } from './frameLog'
import { displayTraceLog } from './useDisplayMode'
import { layerTestOn, layerTrace, setLayerTest, subscribeLayerTrace } from './visualizerLayerTest'

const SONG_FLAG = PLAYBACK_LOG_FLAG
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

const DEBUG_LOGS: readonly DebugLog[] = [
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
  keySoundsLog,
  beatTraceLog,
  displayTraceLog,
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
  failuresDebugLog,
]

/** Resumes the logs left on at the last run (the native side forgets its switch with the process). */
export function resumeDebugLogs(): void {
  registerDebugLogs(DEBUG_LOGS)
  if (flagOn(SONG_FLAG)) void nativeMusic?.setPlaybackLog({ on: true })
  if (flagOn(OUTPUT_FLAG)) runOutputLog(true)
  resumeFrameLog()
}
