/**
 * THE APP'S FRAME, which may be turned on the screen.
 *
 * The phone's visualizer can be shown in four orientations, and none of them
 * is an Android rotation: the activity stays in portrait, and the page turns
 * its own root (`.app-saturate-wrapper`) with CSS, laid out at the screen's
 * height by its width for a quarter turn. Android never learns of it, so
 * there is no resize of the window's surface, no system rotation animation
 * and no frame of the old orientation drawn at the new size: a turn is one
 * React commit.
 *
 * Everything inside the turned root lays out in FRAME coordinates, but the
 * browser still reports pointer positions (`clientX`/`clientY`) and boxes
 * (`getBoundingClientRect`) in SCREEN coordinates. Code that subtracts one
 * from the other, or reads a swipe's direction, goes through this module so
 * both sides are in the same space; distances (a hold's grace radius, a drag
 * threshold) are the same in either and need nothing. `elementFromPoint` and
 * hit testing take screen coordinates and need nothing either.
 *
 * Mappings, with W and H the screen's width and height in CSS px:
 *  -  90 (clockwise):        frame (fx, fy) is screen (W - fy, fx)
 *  - 180 (upside down):      frame (fx, fy) is screen (W - fx, H - fy)
 *  - 270 (counter-clockwise): frame (fx, fy) is screen (fy, H - fx)
 */

/** How far the frame is turned, clockwise, in degrees. */
export type FrameTurn = 0 | 90 | 180 | 270

export const FRAME_TURNS: readonly FrameTurn[] = [0, 90, 180, 270]

export function isFrameTurn(value: unknown): value is FrameTurn {
  return value === 0 || value === 90 || value === 180 || value === 270
}

let turn: FrameTurn = 0
const listeners = new Set<() => void>()

/** The frame's turn now. */
export function frameTurn(): FrameTurn {
  return turn
}

/**
 * Sets the frame's turn. Called by the one owner of the turn (the phone app)
 * in the same render that applies `frameTurnClass`, so a child measuring in
 * its layout effect already reads the new mapping.
 */
export function setFrameTurn(next: FrameTurn): void {
  if (next === turn) return
  turn = next
  for (const listener of listeners) listener()
}

/** Calls `listener` whenever the frame's turn changes. Returns the unsubscriber. */
export function subscribeFrameTurn(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The class that turns the root, none for upright; the rules are with the one app that turns (the phone's `mobile.css`). */
export function frameTurnClass(value: FrameTurn): string | null {
  return value === 0 ? null : `is-frame-turned-${value}`
}

/** The frame's size in CSS px: the window's, swapped for a quarter turn. */
export function frameSize(): { width: number; height: number } {
  return turn === 90 || turn === 270
    ? { width: window.innerHeight, height: window.innerWidth }
    : { width: window.innerWidth, height: window.innerHeight }
}

/** A screen point (`clientX`, `clientY`) in frame coordinates. */
export function framePoint(clientX: number, clientY: number): { x: number; y: number } {
  switch (turn) {
    case 90: return { x: clientY, y: window.innerWidth - clientX }
    case 180: return { x: window.innerWidth - clientX, y: window.innerHeight - clientY }
    case 270: return { x: window.innerHeight - clientY, y: clientX }
    default: return { x: clientX, y: clientY }
  }
}

/** A screen-space movement (dx, dy) as a frame-space movement. */
export function frameDelta(dx: number, dy: number): { x: number; y: number } {
  switch (turn) {
    case 90: return { x: dy, y: -dx }
    case 180: return { x: -dx, y: -dy }
    case 270: return { x: -dy, y: dx }
    default: return { x: dx, y: dy }
  }
}

/** An element's box in frame coordinates (a turn by quarters keeps it axis-aligned). */
export function frameRect(element: Element): { left: number; top: number; width: number; height: number } {
  const rect = element.getBoundingClientRect()
  switch (turn) {
    case 90: return { left: rect.top, top: window.innerWidth - rect.right, width: rect.height, height: rect.width }
    case 180: return { left: window.innerWidth - rect.right, top: window.innerHeight - rect.bottom, width: rect.width, height: rect.height }
    case 270: return { left: window.innerHeight - rect.bottom, top: rect.left, width: rect.height, height: rect.width }
    default: return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  }
}

/** A screen point relative to `element`'s top-left corner, in frame coordinates. */
export function pointInElement(element: Element, clientX: number, clientY: number): { x: number; y: number } {
  const point = framePoint(clientX, clientY)
  const rect = frameRect(element)
  return { x: point.x - rect.left, y: point.y - rect.top }
}
