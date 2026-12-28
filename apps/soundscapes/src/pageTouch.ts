/**
 * A FINGER ON AN OPEN NOTE, beyond scrolling it. Read page by page, a swipe
 * to the side turns the page, and so does a tap on the right or left third of
 * the text, where a hold does what it does on the dock's buttons. A tap in
 * the middle is the full screen's. Speed read, a finger held on the text holds
 * it. A link under the finger stays a link, and
 * a table wider than the page is still panned (touchScroll.ts).
 */
import { armHold, HOLD_CONFIRM_MS } from '@thockdown/interaction/holdTiming'
import { installTouchSwipe } from '@thockdown/interaction/touchScroll'

/** The least sideways travel that turns a page. */
const TURN_MIN_PX = 30

export function installPageSwipe(surface: HTMLElement, turn: (direction: 1 | -1) => void): () => void {
  let start = { x: 0, y: 0 }
  let last = start
  return installTouchSwipe(surface, {
    begin: (at) => { start = last = at },
    move: (at) => { last = at },
    end: (_samples, _liftMs, lifted) => {
      const dx = last.x - start.x
      if (lifted && Math.abs(dx) >= TURN_MIN_PX && Math.abs(dx) > Math.abs(last.y - start.y)) turn(dx < 0 ? 1 : -1)
    },
  })
}

export interface TextTaps {
  /** On the left (-1) or right third of the text. */
  tapSide?: (direction: 1 | -1) => void
  holdSide?: (direction: 1 | -1) => void
  tapMiddle?: () => void
}

/** Which side of the text a press is on: its left or right third, or null for the middle. */
function sideOf(surface: HTMLElement, event: { clientX: number }): 1 | -1 | null {
  const { left, width } = surface.getBoundingClientRect()
  const share = (event.clientX - left) / width
  return share < 1 / 3 ? -1 : share > 2 / 3 ? 1 : null
}

const isOnControl = (event: Event) => event.target instanceof Element && event.target.closest('a, button, input, [role="button"]') !== null

export function installTextTaps(surface: HTMLElement, { tapSide, holdSide, tapMiddle }: TextTaps): () => void {
  let release: (() => void) | null = null
  let held = false
  let downAt = 0
  const endHold = () => {
    release?.()
    release = null
  }
  const onDown = (event: PointerEvent) => {
    endHold()
    held = false
    downAt = event.timeStamp
    const side = sideOf(surface, event)
    if (event.button !== 0 || !holdSide || side === null || isOnControl(event)) return
    release = armHold(() => {
      release = null
      held = true
      holdSide(side)
    })
  }
  const onClick = (event: MouseEvent) => {
    // The click of the lift that ends a hold, whether or not anything was held for.
    if (held || event.timeStamp - downAt >= HOLD_CONFIRM_MS || event.defaultPrevented || isOnControl(event)) return
    const side = sideOf(surface, event)
    if (side === null) tapMiddle?.()
    else tapSide?.(side)
  }
  surface.addEventListener('pointerdown', onDown)
  surface.addEventListener('pointerup', endHold)
  surface.addEventListener('pointercancel', endHold)
  surface.addEventListener('click', onClick)
  return () => {
    endHold()
    surface.removeEventListener('pointerdown', onDown)
    surface.removeEventListener('pointerup', endHold)
    surface.removeEventListener('pointercancel', endHold)
    surface.removeEventListener('click', onClick)
  }
}

/**
 * `hold` while any finger is on `surface`, `release` once none is. By touch
 * events, which a finger keeps through a swipe: the pointer's are cancelled
 * when the page takes it (touchScroll.ts).
 *
 * With `tapLeft`, a press on the left third is a tap until it has lasted as
 * long as a hold: the tap is `tapLeft`'s, and only the hold is `hold`'s.
 */
export function installFingerHold(surface: HTMLElement, { hold, release, tapLeft }: { hold: () => void; release: () => void; tapLeft?: () => void }): () => void {
  let undecided: (() => void) | null = null
  const forget = () => {
    undecided?.()
    undecided = null
  }
  const onLand = (event: TouchEvent) => {
    if (event.touches.length === 1 && tapLeft && sideOf(surface, event.touches[0]) === -1) {
      forget()
      undecided = armHold(() => {
        undecided = null
        hold()
      })
      return
    }
    forget()
    hold()
  }
  const onLift = (event: TouchEvent) => {
    if (event.targetTouches.length > 0) return
    if (undecided && event.type === 'touchend') tapLeft?.()
    forget()
    release()
  }
  surface.addEventListener('touchstart', onLand, { passive: true })
  surface.addEventListener('touchend', onLift, { passive: true })
  surface.addEventListener('touchcancel', onLift, { passive: true })
  return () => {
    forget()
    release()
    surface.removeEventListener('touchstart', onLand)
    surface.removeEventListener('touchend', onLift)
    surface.removeEventListener('touchcancel', onLift)
  }
}
