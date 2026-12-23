// WHEN A PRESS BECOMES A DRAG.
//
// Every in-app drag (a sidebar note row, a section tab, a tag pill, a chapter
// pill) is STARTED here, and nowhere else. The browser's own drag-and-drop
// (`draggable="true"`) decides by itself when a press has become a drag, using
// the operating system's drag distance -- about 4px on Windows, less on some
// platforms -- and that distance cannot be read or raised from a page. A
// reader whose hand moves a few pixels while clicking a tab therefore picked
// the tab up instead of opening it, and the click was lost: the browser never
// fires `click` after a drag.
//
// So the decision is taken here, against ONE distance shared with moving the
// window (`DRAG_THRESHOLD_PX`), and measured in SCREEN pixels, because it is a
// distance the hand travels: the same nudge must stay a click at every zoom
// and in double-size mode.
//
// ONLY THE START IS OURS. Once the press has travelled the threshold, the
// drag is carried by ordinary DOM drag events -- `dragstart` on the source,
// `dragover` and `drop` on whatever is under the pointer, `dragend` on the
// source -- dispatched by this module with a `DataTransfer` it owns. That is
// deliberate: every drop target in the app is written against those events
// and routes by DOM propagation (a section claims a foreign note in the
// capture phase, a tab bar reorders in the bubble phase, the chapter bar
// clones), and that routing is correct. The fault was only in who decides
// that a drag has begun, so that is the only thing replaced.
//
// Differences from the browser's drag that callers can rely on:
//
//   - `drop` is dispatched to the element under the pointer on release,
//     whether or not its `dragover` was accepted. Every handler in the app
//     already checks its own state before acting, and "accepting" a dragover
//     existed only to stop the browser showing a no-drop cursor, which this
//     drag never shows.
//   - The pointer keeps producing ordinary pointer events throughout (the
//     browser's drag suppresses them), so the custom cursor keeps tracking.
//   - `dragenter` and `dragleave` go to the element under the pointer as it
//     changes, a child of a target included, as the browser's do; they carry
//     no `relatedTarget`, so a target that tracks "over" clears on its
//     `dragleave` and sets again on the `dragover` that follows at once.
//   - Escape, or losing the pointer, cancels: `dragend` without `drop`, after
//     a `dragleave` on whatever the pointer was over.
//   - The click that follows a completed drag's release is swallowed, since
//     the press was a drag and not a click.
//
// The threshold is the hold grace (`holdTiming.ts`): a press held in place
// is a hold, and one that leaves the radius is a drag and abandons any hold
// armed on it -- one rule for every press in the app.
//
// A FINGER PICKS A DRAG UP BY HOLDING, then drags by travelling. On a touch
// screen a finger moving across a list is a request to scroll it, and the
// browser claims the touch for panning on its first movement, so a drag that
// started on travel alone would start on every swipe. A finger that travels
// before `HOLD_CONFIRM_MS` is left to scroll; one held still that long picks
// the source up, and the drag begins when it then leaves the grace radius.
// If the source has a hold of its own that completed while the finger rested,
// the press was that hold and no drag follows. From the moment the source is
// picked up the touch is kept from panning
// (`holdTouchPanning`), because a drag source is not `touch-action: none` --
// that property is read when the finger lands, before anyone knows whether
// it will hold or swipe, and setting it there would stop swipes from
// scrolling every list made of drag sources.
//
// Files dropped IN from the operating system are not drags this module
// starts and are untouched: they remain the browser's own drag events.

import type { PointerEvent as ReactPointerEvent } from 'react'
import { armTouchDragHold, hasLeftHoldGrace, holdCompletedDuringPress, HOLD_CONFIRM_MS, HOLD_GRACE_PX } from './holdTiming'
import { holdTouchPanning } from './touchInput'
import { beginCursorHold, endCursorHold } from './cursorHoldFeedback'
import { copyInContext, dragLayerHost } from './dragPicture'

/**
 * How far a press must travel, in screen pixels, before it is a drag rather
 * than a click. Below it, the press is a click however it wobbled.
 */
export const DRAG_THRESHOLD_PX = HOLD_GRACE_PX

/**
 * The attribute marking an element a press may drag. It replaces
 * `draggable="true"` as the declaration other modules read -- focus
 * ownership, the window-drag exclusion list -- so "can this be dragged" has
 * one spelling.
 */
export const DRAG_SOURCE_ATTRIBUTE = 'data-drag-source'
export const DRAG_SOURCE_SELECTOR = `[${DRAG_SOURCE_ATTRIBUTE}]`

/**
 * How a drag shows that it is under way. Absent, an identical copy of the
 * source follows the pointer (a source that MOVES hides itself meanwhile,
 * `useSelectorReorder`'s `data-drag-state`, so the element reads as lifted
 * off the page rather than duplicated). `"cursor"`: nothing follows the pointer, and
 * the custom cursor shows the left-hold confirmation instead -- its halo
 * swells as for a hold of `HOLD_CONFIRM_MS` and stays up for the whole drag,
 * and a drop a target took ends it with the hold's completion twitch. For a
 * source too large to carry about (an image card), whose drop places it
 * exactly where the pointer is. With no custom cursor (Linux) a drag of
 * this kind shows nothing but its drop target's own feedback.
 */
export const DRAG_PICTURE_ATTRIBUTE = 'data-drag-picture'

/** Class on `<body>` for the whole of a drag, so styles can react to it. */
export const DRAG_ACTIVE_BODY_CLASS = 'is-pointer-dragging'

/**
 * Has a press that started at `(startX, startY)` and is now at `(x, y)`
 * travelled far enough to be a drag? The one statement of the rule, shared by
 * this module and the window-move gesture.
 */
export function hasTravelledDragThreshold(startX: number, startY: number, x: number, y: number): boolean {
  return hasLeftHoldGrace({ pointerType: 'mouse', screenX: startX, screenY: startY, clientX: startX, clientY: startY }, { screenX: x, screenY: y, clientX: x, clientY: y })
}

let activeDragCancel: (() => void) | null = null

/**
 * Arms a drag from a pointer press on `event.currentTarget`. Call it from the
 * element's `onPointerDown`; the element must carry `DRAG_SOURCE_ATTRIBUTE`.
 *
 * Nothing happens until the pointer has travelled `DRAG_THRESHOLD_PX` (for a
 * finger: held still for `HOLD_CONFIRM_MS`, then travelled); a release
 * before that is left entirely to the ordinary click. Past it, a
 * `dragstart` is dispatched on the source and its handler fills the
 * `DataTransfer` exactly as it would for the browser's drag; cancelling that
 * `dragstart` abandons the drag.
 *
 * Only the primary button of a primary pointer arms anything: a right press
 * belongs to the app's right-press gestures and never drags.
 */
export function armPointerDrag(event: ReactPointerEvent<HTMLElement>): void {
  if (event.button !== 0 || !event.isPrimary) return
  const source = event.currentTarget
  const pointerId = event.pointerId
  const origin = { pointerType: event.pointerType, screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY }

  // A second press while a drag is live (another finger, a pen) ends the
  // first rather than running two.
  activeDragCancel?.()

  const isTouch = event.pointerType === 'touch'
  let cancelTouchHold: (() => void) | null = null
  let isPickedUp = () => false

  let dataTransfer: DataTransfer | null = null
  const showsOnCursor = source.getAttribute(DRAG_PICTURE_ATTRIBUTE) === 'cursor'
  /** The drag's picture as attached (its outermost shell, dragPicture.ts) and the copy inside it that moves. */
  let ghost: HTMLElement | null = null
  let ghostCopy: HTMLElement | null = null
  let ghostOffsetX = 0
  let ghostOffsetY = 0
  let lastClientX = event.clientX
  let lastClientY = event.clientY
  /** The element the pointer was last over during the drag, left with a `dragleave` when it changes. */
  let hovered: Element | null = null

  const dispatch = (type: string, target: EventTarget): boolean => target.dispatchEvent(new DragEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: lastClientX,
    clientY: lastClientY,
    dataTransfer,
  }))

  const elementUnderPointer = (): Element | null => document.elementFromPoint(lastClientX, lastClientY)

  const begin = () => {
    dataTransfer = new DataTransfer()
    // The picture is taken before `dragstart`, so it is the source as it was
    // picked up rather than as the drag restyles it.
    const picture = showsOnCursor ? null : copyInContext(source)
    const rect = source.getBoundingClientRect()
    // `dispatchEvent` returns false when a handler cancelled it: the source
    // declined to be dragged (a protected tag, say).
    if (!dispatch('dragstart', source)) {
      finish(false)
      return
    }
    document.body.classList.add(DRAG_ACTIVE_BODY_CLASS)
    if (!picture) {
      beginCursorHold(HOLD_CONFIRM_MS)
      return
    }
    ghostOffsetX = lastClientX - rect.left
    ghostOffsetY = lastClientY - rect.top
    // The copy is drawn in the app's drag layer (dragPicture.ts), above every
    // panel and outside every clipping box. `position: fixed` there is placed
    // against a containing block rather than the viewport (the layer's
    // filtered ancestor, or a container's shell), so where the copy lands
    // with no translation is measured once and subtracted.
    ghost = picture.attach
    Object.assign(picture.copy.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      right: 'auto',
      bottom: 'auto',
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      margin: '0',
      transform: 'none',
      translate: 'none',
      boxSizing: 'border-box',
    })
    ghostCopy = picture.copy
    dragLayerHost().appendChild(ghost)
    const origin = ghostCopy.getBoundingClientRect()
    ghostOffsetX += origin.left
    ghostOffsetY += origin.top
    placeGhost()
  }

  const placeGhost = () => {
    if (!ghostCopy) return
    ghostCopy.style.transform = `translate(${lastClientX - ghostOffsetX}px, ${lastClientY - ghostOffsetY}px)`
  }

  const onPointerMove = (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== pointerId) return
    // The button came up where the page could not hear it (over another
    // window, a system dialog): the press is over, so it is abandoned here
    // rather than carried by a pointer that holds nothing.
    if ((moveEvent.buttons & 1) === 0) {
      finish(false)
      return
    }
    lastClientX = moveEvent.clientX
    lastClientY = moveEvent.clientY
    if (!dataTransfer) {
      if (!hasLeftHoldGrace(origin, moveEvent)) return
      // A finger that travels before it was picked up is scrolling, and one
      // whose press a hold of the source's own already claimed was that hold.
      if (isTouch && (!isPickedUp() || holdCompletedDuringPress(pointerId))) {
        finish(false)
        return
      }
      begin()
      if (!dataTransfer) return
    }
    moveEvent.preventDefault()
    placeGhost()
    const target = elementUnderPointer()
    if (target !== hovered) {
      if (hovered) dispatch('dragleave', hovered)
      if (target) dispatch('dragenter', target)
      hovered = target
    }
    if (target) dispatch('dragover', target)
  }

  const onPointerUp = (upEvent: PointerEvent) => {
    if (upEvent.pointerId !== pointerId) return
    lastClientX = upEvent.clientX
    lastClientY = upEvent.clientY
    finish(true)
  }

  const onPointerCancel = (cancelEvent: PointerEvent) => {
    if (cancelEvent.pointerId !== pointerId) return
    finish(false)
  }

  const onKeyDown = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key !== 'Escape' || !dataTransfer) return
    // The Escape belongs to the drag: without this it would also raise the
    // escape-hold ring underneath.
    keyEvent.preventDefault()
    keyEvent.stopPropagation()
    finish(false)
  }

  let finished = false
  const finish = (drop: boolean) => {
    if (finished) return
    finished = true
    window.removeEventListener('pointermove', onPointerMove, true)
    window.removeEventListener('pointerup', onPointerUp, true)
    window.removeEventListener('pointercancel', onPointerCancel, true)
    window.removeEventListener('keydown', onKeyDown, true)
    if (activeDragCancel === cancel) activeDragCancel = null
    cancelTouchHold?.()
    if (!dataTransfer) {
      // A finger that picked the source up and put it down where it was did
      // not tap it: the click its lift produces would otherwise act on the
      // source (fold a divider held to move its entry, open a held row).
      if (drop && isPickedUp()) swallowNextClick()
      return
    }

    ghost?.remove()
    ghost = null
    ghostCopy = null
    document.body.classList.remove(DRAG_ACTIVE_BODY_CLASS)
    // A target takes a drop by cancelling it, which `dispatch` reports as false.
    let taken = false
    if (!drop && hovered) dispatch('dragleave', hovered)
    if (drop) {
      const target = elementUnderPointer()
      if (target) taken = !dispatch('drop', target)
      swallowNextClick()
    }
    if (showsOnCursor) endCursorHold(taken)
    dispatch('dragend', source)
  }

  const cancel = () => finish(false)
  activeDragCancel = cancel

  window.addEventListener('pointermove', onPointerMove, true)
  window.addEventListener('pointerup', onPointerUp, true)
  window.addEventListener('pointercancel', onPointerCancel, true)
  window.addEventListener('keydown', onKeyDown, true)

  if (isTouch) {
    const pickup = armTouchPickup()
    cancelTouchHold = pickup.release
    isPickedUp = pickup.isPickedUp
  }
}

/**
 * A FINGER PICKS UP BY HOLDING: the one rule (module comment) for every
 * finger drag, a drag source's here and a drag of the app's own (the slot
 * divider). Arms a hold of `HOLD_CONFIRM_MS` on the current press; once it
 * completes the touch is kept from panning, until `release`. A drag that
 * starts before `isPickedUp()` is a swipe, and is the caller's to abandon.
 */
export function armTouchPickup(): { isPickedUp: () => boolean; release: () => void } {
  let pickedUp = false
  let releasePanning: (() => void) | null = null
  const cancelHold = armTouchDragHold(() => {
    pickedUp = true
    releasePanning = holdTouchPanning()
  })
  return {
    isPickedUp: () => pickedUp,
    release: () => {
      cancelHold()
      releasePanning?.()
      releasePanning = null
    },
  }
}

/**
 * Swallows the click the browser synthesises from a drag's release. It fires
 * in the same task as the `pointerup` or not at all (a release over a
 * different element than the press produces none), so the guard lives only
 * until the next task rather than waiting for a click that may never come.
 */
function swallowNextClick(): void {
  const onClick = (clickEvent: MouseEvent) => {
    clickEvent.preventDefault()
    clickEvent.stopPropagation()
  }
  window.addEventListener('click', onClick, { capture: true, once: true })
  window.setTimeout(() => window.removeEventListener('click', onClick, true), 0)
}
