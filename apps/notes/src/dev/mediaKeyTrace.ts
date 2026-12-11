// The opt-in media-key trace: what a press of the keyboard's play/pause key
// reaches in the window and what the transport did with it, for a key that
// does nothing in a real session.
//
// Options > Debugging, Media keys: switch on, press the key, show or copy
// the log. The key listener is attached the first time it is on.
//
// The lines, each stamped with milliseconds since the page loaded:
// - `key`: a media key's keydown as the window saw it (only while focused).
// - `action`: the media session's handler ran, with the mix's state then.
// - `tap`: which branch the transport's tap took (schedule off, library, mix).
// - `state`: the playbackState the app told the OS.

import { createTraceLog } from '@thockdown/interaction/debugLogs'

const MEDIA_KEYS = new Set(['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaTrackNext', 'MediaTrackPrevious'])

let keyListenerAttached = false

/** Attaches the window's media-key listener, once, the first time the trace is on (at start or when switched on). */
function attachKeyListener(): void {
  if (keyListenerAttached) return
  keyListenerAttached = true
  window.addEventListener('keydown', (event) => {
    if (MEDIA_KEYS.has(event.key)) traceMediaKey(() => `key ${event.key} (code ${event.code}, defaultPrevented ${event.defaultPrevented})`)
  }, true)
}

/** The media-key trace, a log of Options > Debugging. */
export const mediaKeyTraceLog = createTraceLog({
  id: 'media-keys',
  label: 'Media keys',
  icon: 'fa-play',
  flag: 'thockdown:debug-media-keys',
  consolePrefix: '[media-keys]',
  onToggle: (on) => { if (on) attachKeyListener() },
})

export const isMediaKeyTraceOn = mediaKeyTraceLog.isOn

export function traceMediaKey(line: () => string): void {
  if (!isMediaKeyTraceOn()) return
  mediaKeyTraceLog.append(`${performance.now().toFixed(0)} ${line()}`)
}

/** At start: attaches the key listener when the trace was left on. */
export function installMediaKeyTrace(): void {
  if (isMediaKeyTraceOn()) attachKeyListener()
}
