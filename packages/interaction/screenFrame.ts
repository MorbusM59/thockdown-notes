/**
 * THE APP'S FRAME, which may be turned a quarter on the screen.
 *
 * The phone's landscape visualizer is not an Android rotation: the activity
 * stays in portrait, and the page turns its own root (`.app-saturate-wrapper`)
 * a quarter turn counter-clockwise with CSS, laid out at the screen's height
 * by its width. Android never learns of it, so there is no resize of the
 * window's surface, no system rotation animation and no frame of the old
 * orientation drawn at the new size: the turn is one React commit. The phone
 * is held with its top to the left.
 *
 * Everything inside the turned root lays out in FRAME coordinates, but the
 * browser still reports pointer positions (`clientX`/`clientY`) and boxes
 * (`getBoundingClientRect`) in SCREEN coordinates. Code that subtracts one
 * from the other, or reads a swipe's direction, goes through this module so
 * both sides are in the same space; distances (a hold's grace radius, a drag
 * threshold) are the same in either and need nothing. `elementFromPoint` and
 * hit testing take screen coordinates and need nothing either.
 *
 * Mapping, with H the screen's height in CSS px: a frame point (fx, fy) is
 * drawn at screen (fy, H - fx), so screen (sx, sy) is frame (H - sy, sx).
 */

let turned = false
const listeners = new Set<() => void>()

/** Whether the frame is turned now. */
export function isFrameTurned(): boolean {
  return turned
}

/**
 * Sets whether the frame is turned. Called by the one owner of the turn
 * (the phone app) in the same render that applies `TURNED_FRAME_CLASS`, so a
 * child measuring in its layout effect already reads the new mapping.
 */
export function setFrameTurned(next: boolean): void {
  if (next === turned) return
  turned = next
  for (const listener of listeners) listener()
}

/** Calls `listener` whenever the frame turns or turns back. Returns the unsubscriber. */
export function subscribeFrameTurn(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The class that turns the root; its rule is with the one app that turns (the phone's `mobile.css`). */
export const TURNED_FRAME_CLASS = 'is-frame-turned'

/** The frame's size in CSS px: the window's, swapped while turned. */
export function frameSize(): { width: number; height: number } {
  return turned
    ? { width: window.innerHeight, height: window.innerWidth }
    : { width: window.innerWidth, height: window.innerHeight }
}

/** A screen point (`clientX`, `clientY`) in frame coordinates. */
export function framePoint(clientX: number, clientY: number): { x: number; y: number } {
  return turned ? { x: window.innerHeight - clientY, y: clientX } : { x: clientX, y: clientY }
}

/** A screen-space movement (dx, dy) as a frame-space movement. */
export function frameDelta(dx: number, dy: number): { x: number; y: number } {
  return turned ? { x: -dy, y: dx } : { x: dx, y: dy }
}

/** An element's box in frame coordinates (a quarter turn keeps it axis-aligned). */
export function frameRect(element: Element): { left: number; top: number; width: number; height: number } {
  const rect = element.getBoundingClientRect()
  if (!turned) return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  return { left: window.innerHeight - rect.bottom, top: rect.left, width: rect.height, height: rect.width }
}

/** A screen point relative to `element`'s top-left corner, in frame coordinates. */
export function pointInElement(element: Element, clientX: number, clientY: number): { x: number; y: number } {
  const point = framePoint(clientX, clientY)
  const rect = frameRect(element)
  return { x: point.x - rect.left, y: point.y - rect.top }
}
