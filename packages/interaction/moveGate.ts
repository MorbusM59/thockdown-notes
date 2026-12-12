/**
 * ONE MOUSE MOVE PER FRAME reaches the app, whatever the mouse sends.
 *
 * Chromium normally bundles the mouse moves that arrive between two frames
 * into one event, delivered just before the frame ("rAF-aligned input",
 * https://developer.chrome.com/blog/aligning-input-events). On Windows with
 * a high-rate mouse it was measured not to (2026-12-12): the page received
 * every move separately, 700-1500 a second against 60 frames. Every one of
 * them ran React's root event system and every window-level handler, about
 * 0.5 ms each unthrottled and 2 ms at a 4x CPU throttle. Chromium's
 * scheduler runs input before rendering, so once the moves cost more time
 * than arrives between them, the input queue never empties and a frame is
 * forced through only every ~100-150 ms: the custom cursor (drawn in those
 * frames) jumped while the system pointer stayed smooth.
 *
 * So the bundling is done here. This module's window capture listeners are
 * installed before any other, so they run first for every event. A mouse
 * `pointermove` or `mousemove` is stopped there (`stopImmediatePropagation`:
 * neither React nor any other listener sees it) and the latest one of each
 * kind is kept. Once per frame, from `requestAnimationFrame`, a copy of the
 * latest is dispatched to the target the browser gave the original, so the
 * app sees the pointer's newest position before that frame is drawn. A
 * press, release or cancel first delivers the pending move, so the app
 * never sees a press at a position it was not told the pointer reached.
 *
 * Only mouse moves are gated. Touch and pen keep every event (touch
 * gestures read their own samples, and Chromium aligns those). Crossing
 * events (over, out, enter, leave) are not moves and pass untouched, so
 * hover stays exact. The copies are synthetic (`isTrusted` false and no
 * coalesced events); nothing in the app reads either.
 *
 * `latestPointerPosition()` is the position of the newest raw move, for a
 * reader that draws in its own animation frame (the custom cursor), whose
 * callback may run before this module's flush in the same frame.
 */

type Pending = { pointer: PointerEvent | null; mouse: MouseEvent | null }

const pending: Pending = { pointer: null, mouse: null }
let flushScheduled = false
let dispatching = false
let latest: { x: number; y: number } | null = null

/** The newest mouse position the browser reported, in client pixels, or null before the first move. */
export function latestPointerPosition(): { x: number; y: number } | null {
  return latest
}

function copyPointer(event: PointerEvent): PointerEvent {
  return new PointerEvent(event.type, {
    bubbles: true, cancelable: event.cancelable, composed: true, view: event.view,
    screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY,
    movementX: event.movementX, movementY: event.movementY,
    ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey,
    button: event.button, buttons: event.buttons, relatedTarget: event.relatedTarget,
    pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: event.isPrimary,
    width: event.width, height: event.height, pressure: event.pressure,
    tiltX: event.tiltX, tiltY: event.tiltY, twist: event.twist,
  })
}

function copyMouse(event: MouseEvent): MouseEvent {
  return new MouseEvent(event.type, {
    bubbles: true, cancelable: event.cancelable, composed: true, view: event.view,
    screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY,
    movementX: event.movementX, movementY: event.movementY,
    ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey,
    button: event.button, buttons: event.buttons, relatedTarget: event.relatedTarget,
  })
}

function deliver(event: MouseEvent, copy: MouseEvent): void {
  const target = event.target
  if (!(target instanceof Node) || !target.isConnected) return
  dispatching = true
  try {
    target.dispatchEvent(copy)
  } finally {
    dispatching = false
  }
}

/** Delivers the pending moves now, pointer first (the browser's own order). */
function flush(): void {
  const { pointer, mouse } = pending
  pending.pointer = null
  pending.mouse = null
  if (pointer) deliver(pointer, copyPointer(pointer))
  if (mouse) deliver(mouse, copyMouse(mouse))
}

function scheduleFlush(): void {
  if (flushScheduled) return
  flushScheduled = true
  requestAnimationFrame(() => {
    flushScheduled = false
    flush()
  })
}

let installed = false

/** Installs the gate. Must run before any other window input listener is added (main.tsx calls it first). */
export function installMoveGate(): void {
  if (installed) return
  installed = true

  window.addEventListener('pointermove', (event) => {
    if (dispatching || event.pointerType !== 'mouse') return
    latest = { x: event.clientX, y: event.clientY }
    event.stopImmediatePropagation()
    pending.pointer = event
    scheduleFlush()
  }, { capture: true })

  // mouse-default: gates the compatibility mousemove, which follows every
  // pointermove and runs its own listeners; it handles no press.
  window.addEventListener('mousemove', (event) => {
    if (dispatching || event.sourceCapabilities?.firesTouchEvents) return
    event.stopImmediatePropagation()
    pending.mouse = event
    scheduleFlush()
  }, { capture: true })

  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup']) {
    window.addEventListener(type, () => {
      if (!dispatching) flush()
    }, { capture: true })
  }
}

declare global {
  interface UIEvent {
    readonly sourceCapabilities?: { readonly firesTouchEvents: boolean } | null
  }
}
