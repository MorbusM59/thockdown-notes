/**
 * TWO FINGERS ON THE VISUALIZER: a TWIST, or else a PINCH
 * (`VisualizerScene`'s `twoFingers`, supplied by the phone).
 *
 * A twist turns the visualizer a quarter turn. A pinch is read when the
 * first of the two fingers lifts, unless a twist already fired: fingers that
 * both started inside the orb switch double size mode (apart on, together
 * off) once their gap changed by `TWIST_TRAVEL_SHARE` of the screen height;
 * any other pair scales the font by the ratio of the gaps, once the gap
 * moved beyond a finger's hold grace.
 *
 * THE TWIST:
 *
 * The geometry, taken when the second finger lands: the line through the two
 * fingers, and the perpendicular dropped onto it from the orb's centre. That
 * perpendicular splits the screen in two halves, one finger in each. A
 * finger's travel counts only along the perpendicular: UP is towards the
 * orb's side (away from the fingers' line), DOWN the other way. One finger
 * up and the other down, each by at least a tenth of the screen's height, is
 * a twist; its sense is the sense the fingers turn about the foot of the
 * perpendicular. It fires once, as soon as it qualifies, and nothing more
 * happens until every finger has lifted.
 *
 * Read from TOUCH events (every finger at once), not pointer events: the
 * touch layer (`touchInput.ts`) re-routes a second finger's pointer events
 * into the mouse vocabulary, and a twist is not a mouse gesture. While two
 * fingers are down the scene's one-finger gestures stand down: a press that
 * saw a second finger (`secondFingerMark`) means nothing.
 */
import { useEffect, useRef } from 'react'
import { HOLD_GRACE_TOUCH_PX } from '@thockdown/interaction/holdTiming'

export interface Point {
  x: number
  y: number
}

/** The share of the screen's height each finger must travel for a twist, and an orb pinch's gap must change. */
export const TWIST_TRAVEL_SHARE = 0.1

/**
 * The twist two fingers made, from `a0`/`b0` to `a1`/`b1`, about the orb at
 * `centre`: 1 clockwise, -1 counter-clockwise (screen axes, y down), 0 none.
 */
export function twistDirection(centre: Point, a0: Point, b0: Point, a1: Point, b1: Point, minTravel: number): 1 | -1 | 0 {
  const lx = b0.x - a0.x
  const ly = b0.y - a0.y
  const length = Math.hypot(lx, ly)
  if (length === 0) return 0
  // The unit normal to the fingers' line, pointing at the orb's side; for an
  // orb ON the line, either normal serves.
  let nx = -ly / length
  let ny = lx / length
  if ((centre.x - a0.x) * nx + (centre.y - a0.y) * ny < 0) {
    nx = -nx
    ny = -ny
  }
  const upA = (a1.x - a0.x) * nx + (a1.y - a0.y) * ny
  const upB = (b1.x - b0.x) * nx + (b1.y - b0.y) * ny
  if (Math.abs(upA) < minTravel || Math.abs(upB) < minTravel || Math.sign(upA) === Math.sign(upB)) return 0
  // Each finger's side of the perpendicular, along the fingers' line from its foot.
  const foot = (centre.x - a0.x) * (lx / length) + (centre.y - a0.y) * (ly / length)
  const sideA = 0 - foot
  const sideB = length - foot
  if (Math.sign(sideA) === Math.sign(sideB)) return 0
  // The turn about the foot: the cross product of a finger's offset along the
  // line and its travel along the normal, with y down positive is clockwise.
  const along = { x: lx / length, y: ly / length }
  const cross = sideA * upA * (along.x * ny - along.y * nx)
  return cross > 0 ? 1 : -1
}

let secondFingers = 0

/** A counter that moves whenever a second finger lands; a one-finger press that sees it move did not happen. */
export function secondFingerMark(): number {
  return secondFingers
}

/** What two fingers do: `twist` 1 clockwise, -1 counter-clockwise; `pinch` with the gap's end over its start. */
export interface TwoFingerGestures {
  twist: (direction: 1 | -1) => void
  pinch: (pinch: { inOrb: boolean; ratio: number }) => void
}

/** The pinch two fingers made, or null for none: in the orb a change of a tenth of the screen height counts, elsewhere any beyond the hold grace. */
export function pinchOf(inOrb: boolean, gap0: number, gap1: number, screenHeight: number): { inOrb: boolean; ratio: number } | null {
  const minChange = inOrb ? screenHeight * TWIST_TRAVEL_SHARE : HOLD_GRACE_TOUCH_PX
  if (gap0 <= 0 || Math.abs(gap1 - gap0) < minChange) return null
  return { inOrb, ratio: gap1 / gap0 }
}

interface Pair {
  a: number
  b: number
  a0: Point
  b0: Point
  a1: Point
  b1: Point
  centre: Point
  inOrb: boolean
  done: boolean
}

/** Watches `scene` for two-finger gestures about the orb (`orbSelector`, a round element in it). */
export function useTwoFingerGestures(scene: HTMLElement | null, orbSelector: string, gestures: TwoFingerGestures | undefined) {
  const gesturesRef = useRef(gestures)
  gesturesRef.current = gestures
  useEffect(() => {
    if (!scene) return undefined
    let pair: Pair | null = null
    const point = (touch: Touch): Point => ({ x: touch.clientX, y: touch.clientY })
    const find = (list: TouchList, id: number) => Array.from(list).find((touch) => touch.identifier === id)
    const start = (event: TouchEvent) => {
      if (event.touches.length < 2) return
      secondFingers++
      if (pair) return
      const orb = scene.querySelector(orbSelector)
      if (!orb) return
      const rect = orb.getBoundingClientRect()
      const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      const inside = (p: Point) => Math.hypot(p.x - centre.x, p.y - centre.y) <= rect.width / 2
      const a0 = point(event.touches[0]!)
      const b0 = point(event.touches[1]!)
      pair = { a: event.touches[0]!.identifier, b: event.touches[1]!.identifier, a0, b0, a1: a0, b1: b0, centre, inOrb: inside(a0) && inside(b0), done: false }
    }
    const move = (event: TouchEvent) => {
      if (!pair || pair.done) return
      const a = find(event.touches, pair.a)
      const b = find(event.touches, pair.b)
      if (!a || !b) return
      pair.a1 = point(a)
      pair.b1 = point(b)
      const direction = twistDirection(pair.centre, pair.a0, pair.b0, pair.a1, pair.b1, window.innerHeight * TWIST_TRAVEL_SHARE)
      if (direction === 0) return
      pair.done = true
      gesturesRef.current?.twist(direction)
    }
    const end = (event: TouchEvent) => {
      if (pair && !pair.done && event.type === 'touchend') {
        pair.done = true
        const gap = (p: Point, q: Point) => Math.hypot(q.x - p.x, q.y - p.y)
        const pinch = pinchOf(pair.inOrb, gap(pair.a0, pair.b0), gap(pair.a1, pair.b1), window.innerHeight)
        if (pinch) gesturesRef.current?.pinch(pinch)
      }
      if (event.type === 'touchcancel' && pair) pair.done = true
      if (event.touches.length === 0) pair = null
    }
    scene.addEventListener('touchstart', start, { passive: true })
    scene.addEventListener('touchmove', move, { passive: true })
    scene.addEventListener('touchend', end, { passive: true })
    scene.addEventListener('touchcancel', end, { passive: true })
    return () => {
      scene.removeEventListener('touchstart', start)
      scene.removeEventListener('touchmove', move)
      scene.removeEventListener('touchend', end)
      scene.removeEventListener('touchcancel', end)
    }
  }, [scene, orbSelector])
}
