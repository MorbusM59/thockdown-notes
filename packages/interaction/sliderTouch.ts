/**
 * What a finger does to a slider's value (CompactScrollbarSlider.tsx), as pure
 * rules. A finger is too wide to point at one value on a short track, so it
 * has three ways of setting it: a TAP on either half of the track steps the
 * value, a HOLD sets it to the place held, and a DRAG follows the finger but
 * catches the default. A mouse points exactly and uses none of these.
 */

/** The width of the part of the track, centred on the default, on which a drag gives the default: a share of the track's width. */
export const DEFAULT_SNAP_SHARE = 0.1

/** Whether a drag at `x` is on the part of the track that gives the default, which lies at `defaultX` (all in the same px). */
export function isOnDefault(x: number, defaultX: number, trackWidth: number): boolean {
  return Math.abs(x - defaultX) <= (trackWidth * DEFAULT_SNAP_SHARE) / 2
}

/**
 * The value one tap away from `value`: one `step`, or the fewest steps after
 * which the slider READS differently. Some sliders step finer than they show
 * (a logarithmic track whose value is rounded to a whole number), and a tap
 * that shows no change looks like a tap that was missed. Where nothing further
 * on reads differently, it is the single step.
 */
export function steppedByTap(
  value: number,
  direction: -1 | 1,
  { step, snap, read }: { step: number; snap: (value: number) => number; read: (value: number) => string },
): number {
  const single = snap(value + direction * step)
  const shown = read(value)
  let next = single
  while (read(next) === shown) {
    const further = snap(next + direction * step)
    if (further === next) return single
    next = further
  }
  return next
}

/** Which side of the default a value is on; less than half a step away is the default itself, whatever the host rounded. */
export function sideOfDefault(value: number, defaultValue: number | undefined, step: number): -1 | 0 | 1 {
  if (defaultValue === undefined || Math.abs(value - defaultValue) < step / 2) return 0
  return value > defaultValue ? 1 : -1
}
