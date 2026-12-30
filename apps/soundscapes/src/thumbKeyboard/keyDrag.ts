/**
 * WHAT A THUMB THAT SLIDES ON ITS KEY MEANS. The directions are the key's own:
 * along the line it stands in, to the middle of the keyboard or to the screen's
 * side, and up or down across that line; each has the quarter around it. The
 * right half mirrors the left. Lengths are the page's pixels, since a thumb is
 * as large on every keyboard.
 */
import type { PlacedKey } from './keyboardLayout'

export type DragDirection = 'up' | 'down' | 'center' | 'side'

export interface KeyDrag {
  readonly direction: DragDirection
  /** How many steps past its beginning the thumb has gone on to the middle; the other ways have none. */
  readonly step: number
}

/** How far a thumb slides before it means something, and how near to where it landed it must come back to mean nothing. */
export const DRAG_START_PX = 18
const DRAG_END_PX = 10
const STEP_PX = 22
/** How far into the next step the thumb must be, so that lifting it does not change the step. */
const STEP_HOLD = 0.2

/** Across to the middle and down, for a way along the line to the middle and one across it upwards. */
function axesOf({ slot, turn }: Pick<PlacedKey, 'slot' | 'turn'>) {
  const mirror = 'side' in slot && slot.side === 'right' ? -1 : 1
  // A bent line may turn past upright, where up would point down.
  const angle = (Math.max(-90, Math.min(90, mirror * turn)) * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return { mirror, along: { x: cos, y: sin }, up: { x: sin, y: -cos } }
}

/** How long a step to the middle is for `count` of them to end on the board, `below` being what is left of it under the key. */
export function stepLength(key: Pick<PlacedKey, 'slot' | 'turn'>, count: number, below: number): number {
  const { along } = axesOf(key)
  if (count < 2 || along.y <= 0) return STEP_PX
  return Math.max(8, Math.min(STEP_PX, (below / along.y - DRAG_START_PX) / count))
}

/** The drag of a thumb that is now `dx` to the right and `dy` down from where it landed, after `before`. */
export function followDrag(before: KeyDrag | null, key: Pick<PlacedKey, 'slot' | 'turn'>, dx: number, dy: number, stepPx = STEP_PX): KeyDrag | null {
  const axes = axesOf(key)
  const along = axes.mirror * dx * axes.along.x + dy * axes.along.y
  const up = axes.mirror * dx * axes.up.x + dy * axes.up.y
  const reach: Record<DragDirection, number> = { up, down: -up, center: along, side: -along }
  if (before && reach[before.direction] >= DRAG_END_PX) {
    if (before.direction !== 'center') return before
    const steps = (reach[before.direction] - DRAG_START_PX) / stepPx
    if (steps < before.step + 1 + STEP_HOLD && steps >= before.step - STEP_HOLD) return before
    const step = Math.max(0, Math.floor(steps))
    return step === before.step ? before : { ...before, step }
  }
  if (Math.hypot(dx, dy) < DRAG_START_PX) return null
  const direction = Math.abs(along) > Math.abs(up) ? (along > 0 ? 'center' : 'side') : up > 0 ? 'up' : 'down'
  return { direction, step: direction === 'center' ? Math.max(0, Math.floor((along - DRAG_START_PX) / stepPx)) : 0 }
}
