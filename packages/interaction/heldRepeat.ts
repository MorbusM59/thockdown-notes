import { HOLD_CONFIRM_MS } from './holdTiming'

/**
 * Repeats `repeat` every `intervalMs` while something is held, returning the
 * function that ends it. The caller has already acted on the press itself.
 *
 * The first repeat waits at least `HOLD_CONFIRM_MS`, however short the
 * interval: a key released before that was tapped, not held, and a tap acts
 * once. An interval longer than that is kept as it is.
 *
 * `repeat` may end the repetition from inside its own call.
 */
export function startHeldRepeat(repeat: () => void, intervalMs: number): () => void {
  const everyMs = Math.max(1, intervalMs)
  let interval: ReturnType<typeof setInterval> | undefined
  const first = setTimeout(() => {
    interval = setInterval(repeat, everyMs)
    repeat()
  }, Math.max(HOLD_CONFIRM_MS, everyMs))
  return () => {
    clearTimeout(first)
    clearInterval(interval)
  }
}
