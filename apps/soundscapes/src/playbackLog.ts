/**
 * The page's half of the Debugging section's PLAYBACK log (PlaybackLog.java):
 * each transport, channel and song action the page takes, written into the
 * native log so it sits in one timeline with what the sessions then did.
 * Costs nothing while the log is off: the switch is read before anything is built.
 */
import { nativeMusic } from './nativeMusic'

export const PLAYBACK_LOG_FLAG = 'thockdown:debug-songs'

let on = (() => {
  try { return localStorage.getItem(PLAYBACK_LOG_FLAG) === '1' } catch { return false }
})()

export function setPlaybackLogOn(value: boolean): void {
  on = value
}

/** Write `describe()` into the log, if it is on. */
export function logPlayback(describe: () => string): void {
  if (on) void nativeMusic?.addLogLine({ line: describe() })
}
