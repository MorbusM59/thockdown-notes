// What "hovered" means, decided by the app rather than inferred by the
// browser from pointer history. The hover counterpart of `pressTracking.ts`,
// for the same underlying reason: the browser's pointer-state inference does
// not survive the things this app does under a pointer.
//
// ## The bug this exists because of
//
// Chromium re-evaluates `:hover` when the POINTER moves, not when the CONTENT
// under a still pointer changes. Archive or trash a note from its row's hover
// buttons and the row disappears; the next row slides up under the cursor and
// stays un-hovered -- no highlight, no action buttons -- until the mouse is
// wiggled. Clearing several notes in a row meant shaking the mouse between
// every click. The escape ring hit the same gap first (its cells rotate under
// a stationary pointer) and solved it locally in `EscapeHoldPanel.tsx`; this
// is the same rule stated once for the whole document.
//
// ## What it does
//
// It keeps the last pointer position and marks the elements under it, the
// hit element and its ancestor chain, with `data-hovered` -- the set `:hover`
// covers, less the elements no hover rule could match
// (stateAttributeTargets.ts). It re-resolves that set:
//
// - on `pointermove`, from the event's target (what the browser hit-tested);
// - after the DOM changes under the pointer (a `MutationObserver`), and after
//   anything scrolls or the window resizes, by asking the document what is at
//   the remembered point (`elementFromPoint`), once per frame at most.
//
// Stylesheets select on `[data-hovered]` and never on `:hover`, so there is
// one answer to "what is hovered" and it cannot disagree with itself; keeping
// `:hover` beside it would light both the row that left and the one that
// arrived. The one exception is `::-webkit-scrollbar-thumb:hover`: a
// pseudo-element has no attributes to set and is never moved by the DOM.
//
// ## Which mutations count
//
// The editor rewrites its DOM on every keystroke, so a re-resolve on every
// mutation would put a hit test on the keydown path for nothing. A mutation
// matters only if it could have changed what is under the pointer: the hit
// element itself was removed, or something changed inside an ancestor of it
// (a sibling inserted or removed above it reflows it). Anything else, a
// mutation elsewhere in the document, is two cheap checks. Typing with the
// pointer resting over the editor's own text does count (the edited line's
// parent is an ancestor of the hit), and costs one hit test per frame at
// most, never one per mutation.
//
// Not covered: content that moves under the pointer with no node added or
// removed and no scroll -- by transform, animation, or a class, style or text
// change reflowing it. The escape ring is the
// one such surface and keeps its own re-resolve for exactly that.

import { isStateTarget, onStylesChanged, prepareStateTargets } from './stateAttributeTargets'

/** The attribute every hover rule selects on, in place of `:hover`. */
export const HOVERED_ATTRIBUTE = 'data-hovered'

/** Elements currently marked, innermost first. */
let marked: Element[] = []
/** The element the pointer was last found over. */
let hit: Element | null = null
/** Where the pointer was last seen, or null once it has left the window. */
let position: { x: number; y: number } | null = null
let refreshScheduled = false
/** Whether `position` is where a finger landed, rather than where a mouse is. */
let positionIsTouch = false
/** Set when a finger's touch became a swipe: its moves no longer say anything about hover until the next touch lands. */
let touchReleased = false

/**
 * The chain under `element` that a hover rule could match
 * (stateAttributeTargets.ts): never `<html>` or `<body>`, whose marks made
 * every hover change search the whole document for what to restyle.
 */
function chainOf(element: Element | null): Element[] {
  const chain: Element[] = []
  for (let node = element; node; node = node.parentElement) {
    if (isStateTarget(node, HOVERED_ATTRIBUTE)) chain.push(node)
  }
  return chain
}

/**
 * Marks the chain under `element`, touching only what changed: moving within
 * a row adds and removes nothing above it, so ordinary pointer travel writes
 * one or two attributes rather than the whole ancestor chain. `remark` marks
 * the same element again, for when the stylesheets changed what is marked.
 */
function setHit(element: Element | null, remark = false): void {
  if (element === hit && !remark) return
  hit = element
  const next = chainOf(element)
  const keep = new Set(next)
  for (const node of marked) {
    if (!keep.has(node)) node.removeAttribute(HOVERED_ATTRIBUTE)
  }
  const previous = new Set(marked)
  for (const node of next) {
    if (!previous.has(node)) node.setAttribute(HOVERED_ATTRIBUTE, '')
  }
  marked = next
}

function refresh(): void {
  refreshScheduled = false
  if (!position) return
  setHit(document.elementFromPoint(position.x, position.y))
}

function scheduleRefresh(): void {
  if (refreshScheduled || !position) return
  refreshScheduled = true
  requestAnimationFrame(refresh)
}

function mutationAffectsHit(records: MutationRecord[]): boolean {
  if (!hit) return true
  if (!hit.isConnected) return true
  for (const record of records) {
    if (record.target.contains(hit)) return true
  }
  return false
}

/**
 * Installs the tracking. Idempotent, and never removed: like the pressed
 * look, hover is a property of the document for the app's whole life.
 *
 * A finger has no hover of its own, so a touch stands in for one: the
 * element a finger lands on, and its ancestor chain, are marked hovered and
 * stay marked after the finger lifts, until the next touch lands somewhere
 * else (or a mouse moves). A control whose buttons appear on hover therefore
 * shows them on the first tap, and a second tap can press one. Only the
 * landing and the finger's travel count; a finger LEAVING the window (every
 * lift fires `pointerout` with no related target) is not the pointer going
 * away, so it does not clear. `look.css` keeps button hover colours behind
 * `(hover: hover)`, so on a touch-only device this reveals controls without
 * leaving a tapped button looking highlighted.
 */
/**
 * A finger that became a swipe (touchScroll.ts) hovers nothing: the row it
 * landed on is being carried away, and its moves, one per frame, would
 * otherwise re-mark a new ancestor chain each time a row passes under it --
 * a restyle per frame of the scroll, and hover buttons flickering along the
 * list. Cleared now; the next touch landing hovers again.
 */
export function releaseTouchHover(): void {
  if (!positionIsTouch) return
  touchReleased = true
  position = null
  setHit(null)
}

let installed = false
export function installHoverTracking(): void {
  if (installed) return
  installed = true
  prepareStateTargets(HOVERED_ATTRIBUTE)

  const track = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && touchReleased) return
    positionIsTouch = event.pointerType === 'touch'
    position = { x: event.clientX, y: event.clientY }
    setHit(event.target instanceof Element ? event.target : null)
  }
  window.addEventListener('pointermove', track, { capture: true, passive: true })
  // A stylesheet arriving (a lazily loaded chunk's) can make more of the
  // chain markable.
  onStylesChanged(() => setHit(hit, true))
  window.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch') return
    touchReleased = false
    track(event)
  }, { capture: true, passive: true })

  // Leaving the window: `relatedTarget` is null exactly when the pointer went
  // to no element of this document.
  window.addEventListener('pointerout', (event) => {
    if (event.pointerType === 'touch' || event.relatedTarget !== null) return
    position = null
    setHit(null)
  }, { capture: true, passive: true })

  new MutationObserver((records) => {
    if (position && mutationAffectsHit(records)) scheduleRefresh()
  }).observe(document.documentElement, { childList: true, subtree: true })

  // A captured pointer reports the capturing element as its target wherever
  // the pointer is, so releasing a drag (a scrollbar thumb, a hold-to-adjust
  // control) off that element would leave it lit. Ask the document instead.
  window.addEventListener('pointerup', scheduleRefresh, { capture: true, passive: true })
  window.addEventListener('lostpointercapture', scheduleRefresh, { capture: true, passive: true })

  // A finger's hover is the thing it landed on, kept until the next touch
  // lands. Re-asking what is under that point after a scroll would light
  // whatever row the scroll carried there: a hit test and a restyle of two
  // ancestor chains on every frame of it, and a row lit that nobody touched.
  window.addEventListener('scroll', () => { if (!positionIsTouch) scheduleRefresh() }, { capture: true, passive: true })
  window.addEventListener('resize', scheduleRefresh, { passive: true })
}
