/**
 * A finger scrolls the page, except where it has been given to a control.
 *
 * The page cannot leave this to the browser: nearly everything on it is a
 * control, and the browser decides "pan" on the first movement, before a
 * control can say whether the press is its own. So the scroller is
 * `touch-action: none` and this module decides, ONCE per touch, at the moment
 * the finger leaves the tap radius (`HOLD_GRACE_TOUCH_PX`):
 *
 * - a HOLD has already completed on the press (`pressTakenByHold`: a drag
 *   picked up, a channel turned on, a soundscape picked up): the control
 *   keeps the finger, whatever direction it then moves;
 * - the press is on a SLIDER (`[data-touch-slider]`, which needs no hold)
 *   and the move is not vertical: the slider keeps it;
 * - the press is on a HANDLE (`[data-touch-handle]`: a thing the finger
 *   grabs and moves in two dimensions, such as a curve's point): the handle
 *   keeps it, whatever direction it moves, since any direction is a move of
 *   the handle. A press beside it (the curve's empty graph) still swipes;
 * - the press is in a BOX THAT SCROLLS SIDEWAYS (a wide table or code block in
 *   a note) and the move is more sideways than up or down: the browser
 *   scrolls the box, which is `touch-action: pan-x` for that;
 * - otherwise it is a SWIPE: the control gets a `pointercancel` (the app's
 *   one way of abandoning a press, which every press handler already obeys)
 *   and sees nothing more of this finger, and the page scrolls with it, and
 *   coasts on when it is lifted while still moving.
 *
 * VERTICAL is `|dy| > VERTICAL_RATIO * |dx|`, measured from where the finger
 * landed to where it left the radius. Until the decision nothing is taken
 * from the control, so a tap stays a tap and a hold still runs; a control
 * that needs no hold therefore must not act on movement inside the radius
 * (the slider does not, on touch).
 */
import { HOLD_GRACE_TOUCH_PX, pressTakenByHold } from './holdTiming'
import { framePoint } from './screenFrame'
import { sidewaysBoxAround } from './sidewaysBox'
import { releaseTouchHover } from './hoverTracking'
import { scrollSpaceOf, writeScrollTop } from './scrollWrites'
import { cancelSmoothScroll, registerSmoothScroll, unregisterSmoothScroll } from './smoothScrollRegistry'

/** A move is vertical when its rise is more than this many times its run. */
export const VERTICAL_RATIO = 2

/** How quickly a coast slows: its speed falls by e every this many milliseconds. */
export const COAST_TIME_CONSTANT_MS = 325
/** A coast slower than this (px per ms) is over; a lift slower than it does not coast. */
const COAST_MIN_SPEED = 0.05
/** The most time a coast's first frame makes up for, about a frame and a half: a finger that rested before the lift must not make the page leap. */
const COAST_FIRST_STEP_MAX_MS = 25
/** The finger's speed at the lift is taken over this much of its last movement. */
export const VELOCITY_WINDOW_MS = 80

export type TouchOwner = 'control' | 'scroll'

/** Who owns a touch that has left the tap radius by (dx, dy). Pure: the rule above. */
export type TouchGrip = 'none' | 'slider' | 'handle' | 'sideways'

export function touchOwner(dx: number, dy: number, taken: boolean, grip: TouchGrip): TouchOwner {
  if (taken || grip === 'handle') return 'control'
  if (grip === 'sideways' && Math.abs(dx) > Math.abs(dy)) return 'control'
  const onSlider = grip === 'slider'
  const vertical = Math.abs(dy) > VERTICAL_RATIO * Math.abs(dx)
  if (onSlider && !vertical) return 'control'
  return 'scroll'
}

/** What the press landed on, as far as the rule above cares. */
function gripOf(target: Element, surface: Element): TouchGrip {
  if (target.closest('[data-touch-handle]')) return 'handle'
  if (target.closest('[data-touch-slider]')) return 'slider'
  if (sidewaysBoxAround(target, surface)) return 'sideways'
  return 'none'
}

/** A position of a swiping finger, with the event's time stamp. */
export interface SwipeSample {
  readonly x: number
  readonly y: number
  readonly t: number
}

/**
 * What a surface does with a swipe it has been given. `move` is called for
 * every movement once the touch is a swipe, the first call carrying the
 * position where the finger left the tap radius; `end` once, with the
 * samples of the last `VELOCITY_WINDOW_MS` of movement (oldest first), the
 * lift's time, and whether it was a lift at all (a `pointercancel` is not).
 */
export interface SwipeHandlers {
  begin?: (start: SwipeSample) => void
  move: (sample: SwipeSample) => void
  end: (samples: readonly SwipeSample[], liftMs: number, lifted: boolean) => void
}

interface Touch {
  readonly pointerId: number
  /** Where the finger landed, in frame coordinates (screenFrame.ts), as every position below. */
  readonly x: number
  readonly y: number
  readonly target: Element
  owner: TouchOwner | null
  lastX: number
  lastY: number
  /** The last position in screen coordinates, for the `pointercancel` this module dispatches. */
  lastClientX: number
  lastClientY: number
  /** Recent positions while swiping, for the speed at the lift. */
  samples: SwipeSample[]
}

/**
 * The one decision of the module comment, for any surface: fingers landing
 * inside `surface` that become swipes are taken from the control under them
 * and handed to `handlers`; everything else is left alone. Returns the
 * uninstaller. `installTouchScroll` is this with a scroller's handlers; a
 * surface that scrolls by its own rule (the escape ring's dial, a list in
 * whole rows) brings its own.
 *
 * `land` is called for every finger that lands, to stop what moves the
 * surface; it answers whether anything did. A finger that STOPPED a moving
 * surface is the surface's from the start: what lay under it was passing by,
 * so it is not pressed, and the finger may swipe on at once.
 */
export function installTouchSwipe(surface: HTMLElement, handlers: SwipeHandlers & { land?: () => boolean }): () => void {
  let touch: Touch | null = null
  /** A click following a swipe's lift is the swipe's, not a tap. */
  let swallowClickUntil = 0
  /** Set while this module dispatches its own `pointercancel`, which its own listener must not take as the finger's. */
  let cancelling = false

  const takeFromControl = (current: Touch) => {
    // The surface captures the finger, which also takes it from whatever
    // control held it. Released to nothing instead, every move of the swipe
    // was hit-tested to find its target and fired over/out/enter/leave on
    // each row the finger crossed -- a hit test and a run of handlers per
    // frame, for a finger that only scrolls.
    try {
      surface.setPointerCapture(current.pointerId)
    } catch {
      for (let element: Element | null = current.target; element; element = element.parentElement) {
        if (element.hasPointerCapture?.(current.pointerId)) element.releasePointerCapture(current.pointerId)
      }
    }
    cancelling = true
    try {
      current.target.dispatchEvent(new PointerEvent('pointercancel', {
        pointerId: current.pointerId, pointerType: 'touch', isPrimary: true, bubbles: true,
        clientX: current.lastClientX, clientY: current.lastClientY,
      }))
    } finally {
      cancelling = false
    }
  }

  const begin = (current: Touch, event: PointerEvent) => {
    takeFromControl(current)
    releaseTouchHover()
    handlers.begin?.({ x: current.x, y: current.y, t: event.timeStamp })
  }

  const onDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') return
    // The click of an earlier swipe has come or will not: this finger's is its own.
    swallowClickUntil = 0
    const target = event.target as Element | null
    if (!event.isPrimary || !target || !surface.contains(target)) {
      touch = null
      return
    }
    // A finger landing stops a coast, as on any scrolling surface.
    const stopped = handlers.land?.() ?? false
    // Positions are taken in the FRAME, so "vertical" and a swipe's travel
    // mean the same on a turned landscape visualizer as upright.
    const at = framePoint(event.clientX, event.clientY)
    touch = { pointerId: event.pointerId, x: at.x, y: at.y, target, owner: null, lastX: at.x, lastY: at.y, lastClientX: event.clientX, lastClientY: event.clientY, samples: [] }
    if (!stopped) return
    event.stopImmediatePropagation()
    // Without the mouse events of the tap, whose press would focus a text field under it.
    event.preventDefault()
    touch.owner = 'scroll'
    begin(touch, event)
  }

  const onMove = (event: PointerEvent) => {
    const current = touch
    if (!current || event.pointerId !== current.pointerId) return
    const at = framePoint(event.clientX, event.clientY)
    current.lastX = at.x
    current.lastY = at.y
    current.lastClientX = event.clientX
    current.lastClientY = event.clientY
    if (current.owner === null) {
      const dx = at.x - current.x
      const dy = at.y - current.y
      if (Math.hypot(dx, dy) <= HOLD_GRACE_TOUCH_PX) return
      current.owner = touchOwner(dx, dy, pressTakenByHold(current.pointerId), gripOf(current.target, surface))
      if (current.owner === 'control') return
      begin(current, event)
    }
    if (current.owner !== 'scroll') return
    event.stopImmediatePropagation()
    event.preventDefault()
    const sample = { x: at.x, y: at.y, t: event.timeStamp }
    handlers.move(sample)
    current.samples.push(sample)
    while (current.samples.length > 2 && event.timeStamp - current.samples[0].t > VELOCITY_WINDOW_MS) current.samples.shift()
  }

  const onEnd = (event: PointerEvent) => {
    if (cancelling) return
    const current = touch
    if (!current || event.pointerId !== current.pointerId) return
    touch = null
    if (current.owner !== 'scroll') return
    event.stopImmediatePropagation()
    swallowClickUntil = event.timeStamp + 500
    handlers.end(current.samples, event.timeStamp, event.type === 'pointerup')
  }

  const onClick = (event: MouseEvent) => {
    if (event.timeStamp > swallowClickUntil) return
    swallowClickUntil = 0
    event.stopImmediatePropagation()
    event.preventDefault()
  }

  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onEnd, true)
  window.addEventListener('pointercancel', onEnd, true)
  window.addEventListener('click', onClick, true)
  return () => {
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onEnd, true)
    window.removeEventListener('pointercancel', onEnd, true)
    window.removeEventListener('click', onClick, true)
  }
}

/**
 * The finger's speed at the lift along one axis, in px per ms, from the
 * samples `installTouchSwipe` hands to `end`: zero for a finger that stopped
 * before it lifted, which has asked for nothing more.
 */
export function liftSpeed(samples: readonly SwipeSample[], liftMs: number, axis: (sample: SwipeSample) => number): number {
  const first = samples[0]
  const last = samples[samples.length - 1]
  if (!first || !last || last === first || liftMs - last.t > VELOCITY_WINDOW_MS) return 0
  return (axis(last) - axis(first)) / (last.t - first.t)
}

export interface TouchScrollOptions {
  /**
   * Whether the scroller's end in `direction` is the end of what it shows.
   * Absent, it always is; a scroller holding a moving window of its content
   * runs out many times on the way through, and a coast waits there for more.
   */
  isAtDocumentEdge?: (direction: -1 | 1) => boolean
}

/** Take fingers on `scroller` as described above. Returns the uninstaller. */
export function installTouchScroll(scroller: HTMLElement, { isAtDocumentEdge }: TouchScrollOptions = {}): () => void {
  let coastFrame: number | null = null
  let lastY = 0
  // Where the finger or the coast has put the page, and how far it can go,
  // kept here rather than read back from the scroller. Reading `scrollTop`
  // after writing it forces a layout on the spot, and a windowed list
  // re-renders inside the write (scrollWrites.ts), so every frame of a swipe
  // laid the page out twice. Read once when a swipe or a coast starts, when
  // nothing is pending, and again when the content was exchanged under it
  // (scrollWrites.ts's `scrollSpaceOf`); a float, so a slow coast is not
  // rounded to a stop.
  let position = 0
  let maxPosition = 0
  let space = -1

  const readScroller = () => {
    space = scrollSpaceOf(scroller)
    position = scroller.scrollTop
    maxPosition = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  }

  /** Moves the page by `deltaPx`; false when it was already against the end it moved towards. */
  const scrollBy = (deltaPx: number): boolean => {
    if (space !== scrollSpaceOf(scroller)) readScroller()
    const next = Math.max(0, Math.min(maxPosition, position + deltaPx))
    if (next === position) return false
    position = next
    // Through scrollWrites, so a windowed list follows in this frame (scrollWrites.ts).
    writeScrollTop(scroller, position)
    return true
  }

  /**
   * A finger landing stops whatever moves the page, a coast or a journey, as
   * on any scrolling surface. The registry's cancel runs a coast's `onCancel`
   * below, which forgets its frame.
   */
  const stopCoast = (): boolean => cancelSmoothScroll(scroller)

  // A coast is a travel like any other (smoothScrollRegistry.ts): whatever
  // stops travel on this scroller (a press on its scrollbar, a journey
  // started elsewhere) stops it, and nothing prewarms under it.
  const scheduleCoastFrame = (frame: FrameRequestCallback) => {
    coastFrame = requestAnimationFrame(frame)
    registerSmoothScroll(scroller, {
      rafId: coastFrame,
      targetScrollTopPx: Number.NaN,
      releaseScrollBehavior: () => {},
      onCancel: () => { coastFrame = null },
    })
  }

  // `from` is the time of the finger's last movement, which is where the page
  // stands. A frame is stamped with its own start, which can lie before that:
  // such a frame moves nothing, where a negative step would move the page back.
  const coast = (speed: number, from: number) => {
    let last: number | null = null
    const frame = (now: number) => {
      if (now <= from) {
        scheduleCoastFrame(frame)
        return
      }
      last ??= Math.max(from, now - COAST_FIRST_STEP_MAX_MS)
      const elapsed = now - last
      last = now
      const moved = scrollBy(speed * elapsed)
      speed *= Math.exp(-elapsed / COAST_TIME_CONSTANT_MS)
      // At either end, or slow enough to read as stopped: done.
      const atEnd = !moved && (isAtDocumentEdge?.(speed < 0 ? -1 : 1) ?? true)
      if (atEnd || Math.abs(speed) < COAST_MIN_SPEED) {
        coastFrame = null
        unregisterSmoothScroll(scroller)
        return
      }
      scheduleCoastFrame(frame)
    }
    cancelSmoothScroll(scroller)
    scheduleCoastFrame(frame)
  }

  const uninstall = installTouchSwipe(scroller, {
    land: stopCoast,
    begin: (start) => {
      lastY = start.y
      readScroller()
    },
    move: (sample) => {
      scrollBy(lastY - sample.y)
      lastY = sample.y
    },
    end: (samples, liftMs, lifted) => {
      if (!lifted) return
      const speed = -liftSpeed(samples, liftMs, (sample) => sample.y)
      if (Math.abs(speed) >= COAST_MIN_SPEED) coast(speed, samples[samples.length - 1].t)
    },
  })
  return () => {
    stopCoast()
    uninstall()
  }
}
