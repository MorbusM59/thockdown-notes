/**
 * THE TWIST: two fingers turning about the orb, which turns the phone's
 * visualizer a quarter turn (`VisualizerScene`'s `onTwist`).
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

export interface Point {
  x: number
  y: number
}

/** The share of the screen's height each finger must travel. */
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

interface Pair {
  a: number
  b: number
  a0: Point
  b0: Point
  centre: Point
  done: boolean
}

/** Watches `scene` for twists about the centre of `orbSelector` in it, calling `onTwist` with each. */
export function useTwistGesture(scene: HTMLElement | null, orbSelector: string, onTwist: ((direction: 1 | -1) => void) | undefined) {
  const onTwistRef = useRef(onTwist)
  onTwistRef.current = onTwist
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
      const [a, b] = [event.touches[0]!, event.touches[1]!]
      pair = { a: a.identifier, b: b.identifier, a0: point(a), b0: point(b), centre: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, done: false }
    }
    const move = (event: TouchEvent) => {
      if (!pair || pair.done) return
      const a = find(event.touches, pair.a)
      const b = find(event.touches, pair.b)
      if (!a || !b) return
      const direction = twistDirection(pair.centre, pair.a0, pair.b0, point(a), point(b), window.innerHeight * TWIST_TRAVEL_SHARE)
      if (direction === 0) return
      pair.done = true
      onTwistRef.current?.(direction)
    }
    const end = (event: TouchEvent) => {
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
