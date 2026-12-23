/**
 * The longest the app goes without looking at the clock while it waits for a
 * time of day. A timeout counts time the computer was awake, and knows nothing
 * of a clock that was set, so one long timeout for a moment hours away comes
 * late by as long as the computer slept.
 */
export const CLOCK_CHECK_MS = 30_000

/**
 * Runs `callback` once the computer's clock reads `at` (ms since epoch) or
 * later: at that moment, or within CLOCK_CHECK_MS of waking or of a change of
 * the clock past it. Returns the cancel.
 */
export function setWallClockTimeout(callback: () => void, at: number): () => void {
  let handle: ReturnType<typeof setTimeout>
  const waitOn = () => { handle = setTimeout(check, Math.min(Math.max(0, at - Date.now()), CLOCK_CHECK_MS)) }
  const check = () => {
    if (Date.now() >= at) callback()
    else waitOn()
  }
  waitOn()
  return () => clearTimeout(handle)
}
