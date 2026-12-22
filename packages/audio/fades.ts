/**
 * THE NAMED FADES (docs/fades.md): every change of what is heard, on the
 * phone and the desktop, fades by one of these, on THE FADE CURVE below,
 * and by nothing else. The Android side reads
 * the same numbers from Fades.java, held equal to these by fades.test.ts.
 */

/** Streams chained seamlessly: one song's last sample, then the next song's first. */
export const FADE_NONE_SEC = 0
/** As snappy as possible, only long enough not to click. */
export const FADE_INSTANT_SEC = 0.05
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

/*
 * THE FADE CURVE (docs/fades.md, "The curve"), the same functions as
 * Fades.java. A fade moves LINEARLY IN THE CUBE ROOT of the gain: from full
 * to nothing it is (1 - t)^3, from nothing to full t^3. The level then falls
 * about evenly in loudness and is at -60 dB with a tenth of the fade left,
 * so its end is never heard as a cut (a linear gain spends its last tenth
 * falling from -20 dB to nothing). A fade started mid-fade begins at the
 * level reached, on the same rule.
 */

/** The gain `t` (0..1) of the way through a fade from `from` to `to`. */
export function fadeLevel(from: number, to: number, t: number): number {
  const c = Math.cbrt(from) + ((Math.cbrt(to) - Math.cbrt(from)) * t)
  return c * c * c
}

/**
 * The RISING side of a crossfade between two unrelated streams, `t` of the
 * way through: the falling side is the ordinary fade, (1 - t)^3, and this is
 * its equal-power partner, sqrt(1 - (1 - t)^6), so the two together keep the
 * loudness even (a t^3 rise against a (1 - t)^3 fall would dip 15 dB in the
 * middle).
 */
export function crossfadeIn(t: number): number {
  const out = (1 - t) ** 3
  return Math.sqrt(Math.max(0, 1 - (out * out)))
}

/** Points per curve handed to Web Audio, which interpolates linearly between them. */
const CURVE_POINTS = 256

/** A fade from `from` to `to` as a Web Audio value curve; `crossfade` for the rising side of a crossfade. */
export function fadeCurve(from: number, to: number, crossfade = false): Float32Array {
  const curve = new Float32Array(CURVE_POINTS)
  for (let index = 0; index < CURVE_POINTS; index += 1) {
    const t = index / (CURVE_POINTS - 1)
    curve[index] = crossfade ? from + ((to - from) * crossfadeIn(t)) : fadeLevel(from, to, t)
  }
  return curve
}

/** The one parameter surface `fadeParam` needs (a Web Audio AudioParam). */
interface FadeableParam {
  value: number
  cancelAndHoldAtTime(time: number): unknown
  cancelScheduledValues(time: number): unknown
  setValueAtTime(value: number, time: number): unknown
  setValueCurveAtTime(values: Float32Array, time: number, duration: number): unknown
}

/**
 * Fade a Web Audio gain to `to` over `seconds` from `now`, on the fade
 * curve, from `from` (by default the level it has reached, so a fade over a
 * fade carries on from where it got to). Every desktop fade goes through
 * this; a linear ramp is never a fade.
 */
export function fadeParam(param: FadeableParam, to: number, seconds: number, now: number, options: { from?: number, crossfade?: boolean } = {}): void {
  const from = options.from ?? param.value
  // Held rather than cancelled: cancelling a curve under way snaps the gain back to an earlier event for a render quantum.
  param.cancelAndHoldAtTime(now)
  const schedule = seconds > 0
    ? () => { param.setValueCurveAtTime(fadeCurve(from, to, options.crossfade), now, seconds) }
    : () => { param.setValueAtTime(to, now) }
  try {
    schedule()
  } catch {
    // A fade over a fade Chromium's hold did not clear (seen in the real app:
    // two fades in one render quantum): an event may not fall inside a curve,
    // and the throw left a song half started. The old automation is dropped
    // whole; the new fade starts at the level reached (`from`), so nothing jumps.
    param.cancelScheduledValues(0)
    schedule()
  }
}
