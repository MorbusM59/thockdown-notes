import { DRAG_FIRST_STEP_PX, DRAG_STEP_PX } from './holdTiming'

/**
 * STEPPING THROUGH A LIST BY DRAGGING AWAY FROM A BUTTON, one drag at a time.
 *
 * The drag starts on the entry that is chosen. Nothing moves until the finger
 * is DRAG_FIRST_STEP_PX from where it pressed, which is the first step; from
 * there every DRAG_STEP_PX further away is the next entry, and coming closer
 * goes back. Past the last or the first entry the travel is not banked, so
 * turning round answers at once.
 *
 * COMING ALL THE WAY BACK ALWAYS REACHES THE FIRST ENTRY, wherever the drag
 * began: with more entries before this one than the way back has room for,
 * the steps inward are shortened to fit it, down to MIN_BACK_STEP_PX.
 */
export interface StepDrag {
  readonly index: number
  /** The distance the last step was taken at. */
  readonly from: number
  /** The first step has been taken: this press is a drag, not a tap. */
  readonly started: boolean
}

/** The way back ends this far from the press, since a finger rarely returns to the pixel it left. */
const HOME_PX = 5
const MIN_BACK_STEP_PX = 5

export function beginStepDrag(index: number): StepDrag {
  return { index, from: DRAG_FIRST_STEP_PX - DRAG_STEP_PX, started: false }
}

/** The drag with the finger `distancePx` from where it pressed, over a list of `count` entries. */
export function stepDragTo(drag: StepDrag, distancePx: number, count: number): StepDrag {
  if (!drag.started && distancePx < DRAG_FIRST_STEP_PX) return drag
  let { index, from } = drag
  while (distancePx >= from + DRAG_STEP_PX && index < count - 1) {
    from += DRAG_STEP_PX
    index += 1
  }
  while (index > 0) {
    const back = Math.max(MIN_BACK_STEP_PX, Math.min(DRAG_STEP_PX, (from - HOME_PX) / index))
    if (distancePx > from - back) break
    from -= back
    index -= 1
  }
  if (index >= count - 1) from = Math.max(from, distancePx)
  if (index === 0) from = Math.min(from, distancePx)
  return { index, from, started: true }
}
