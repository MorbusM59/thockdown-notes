/**
 * THE NAMED FADES (docs/fades.md): every change of what is heard on the
 * phone fades by one of these, and by nothing else. The Android side reads
 * the same numbers from Fades.java, held equal to these by fades.test.ts.
 */

/** Streams chained seamlessly: one song's last sample, then the next song's first. */
export const FADE_NONE_SEC = 0
/** As snappy as possible, only long enough not to click. */
export const FADE_INSTANT_SEC = 0.01
/** A camera pan from one sound scene to the next. */
export const FADE_SHORT_SEC = 0.25
/** A gentle ease between two states that should not be noticed. */
export const FADE_LONG_SEC = 15

/** A timer of this length or less ends with an instant fade-out; a longer one with a long one, ending as it runs out. */
export const TIMER_SHORT_MAX_SEC = 10 * 60

/** How a timer of `timerSec` fades out at its end. */
export function timerEndFadeSec(timerSec: number): number {
  return timerSec <= TIMER_SHORT_MAX_SEC ? FADE_INSTANT_SEC : FADE_LONG_SEC
}
