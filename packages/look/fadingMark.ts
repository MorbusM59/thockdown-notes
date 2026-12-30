/**
 * A MARK THAT FADES AWAY WHERE SOMETHING WAS TYPED: the typing trail's boxes in
 * the text (packages/notes/editor/typingTrail.ts) and the phone keyboard's tap
 * marks. The colour is the layout's trail colour, `--color-typing-trail`
 * (trailColor.ts); how strong a mark starts and what it looks like is its
 * owner's.
 */

/** Samples per curve: the curve is not one CSS can name, so it becomes a linear keyframe list. */
const SAMPLES = 32

/** `((maxTime - t) / maxTime) ^ (2 ^ shape)`: 1 at t = 0, 0 at t = maxTime; a shape of 0 is linear, above it drops early, below it holds late. */
export function fadeCurve(t: number, maxTime: number, shape: number): number {
  const left = Math.max(0, Math.min(1, (maxTime - t) / maxTime))
  return left ** (2 ** shape)
}

/** Fades a mark from `strength` (0..1) to nothing in `seconds`, then removes it. One animation of its opacity: no frame of it is the page's work. */
export function fadeMark(el: HTMLElement, strength: number, seconds: number, shape: number): void {
  const keyframes = Array.from({ length: SAMPLES + 1 }, (_, i): Keyframe => ({ opacity: strength * fadeCurve(i, SAMPLES, shape), offset: i / SAMPLES }))
  el.animate(keyframes, { duration: seconds * 1000, fill: 'forwards' }).onfinish = () => el.remove()
}
