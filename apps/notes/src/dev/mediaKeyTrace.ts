// The opt-in media-key trace: what a press of the keyboard's play/pause key
// reaches in the window and what the transport did with it, for a key that
// does nothing in a real session.
//
// `localStorage['thockdown:debug-media-keys'] = '1'`, reload (the key
// listener is attached at start only while the flag is set), press the key, then `copy(window.__mediaKeyTrace.join('\n'))`. Attaches nothing when unset.
//
// The lines, each stamped with milliseconds since the page loaded:
// - `key`: a media key's keydown as the window saw it (only while focused).
// - `action`: the media session's handler ran, with the mix's state then.
// - `tap`: which branch the transport's tap took (schedule off, library, mix).
// - `state`: the playbackState the app told the OS.

const FLAG = 'thockdown:debug-media-keys'
const LIMIT = 400

interface MediaKeyTraceHost {
  __mediaKeyTrace?: string[]
}

export function isMediaKeyTraceOn(): boolean {
  try {
    return window.localStorage.getItem(FLAG) === '1'
  } catch {
    return false
  }
}

export function traceMediaKey(line: () => string): void {
  if (!isMediaKeyTraceOn()) return
  const host = window as MediaKeyTraceHost
  const buffer = host.__mediaKeyTrace ?? (host.__mediaKeyTrace = [])
  const text = `${performance.now().toFixed(0)} ${line()}`
  buffer.push(text)
  if (buffer.length > LIMIT) buffer.splice(0, buffer.length - LIMIT)
  console.log(`[media-keys] ${text}`)
}

const MEDIA_KEYS = new Set(['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaTrackNext', 'MediaTrackPrevious'])

/** Logs media keys the window sees, in the capture phase so nothing in the app can hide them first. */
export function installMediaKeyTrace(): void {
  if (!isMediaKeyTraceOn()) return
  window.addEventListener('keydown', (event) => {
    if (MEDIA_KEYS.has(event.key)) traceMediaKey(() => `key ${event.key} (code ${event.code}, defaultPrevented ${event.defaultPrevented})`)
  }, true)
}
