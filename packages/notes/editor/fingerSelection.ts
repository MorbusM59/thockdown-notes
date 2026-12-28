import type { EditorView } from '@codemirror/view'
import { armHold } from '@thockdown/interaction/holdTiming'
import { boxEnd, resolveBoxAtCoords } from './boxPointer'

/*
 * SELECTING WITH A FINGER, in text the browser does not select itself
 * (`EditorHost.input`, 'keys'). A finger held on the text selects what a right
 * click there would (the word, and by further holds what is around it), as a
 * hold is the right click everywhere on the phone. Moved on from there, the
 * finger takes the selection with it, box by box, and what was held stays in
 * it: a finger hides the letters it is on, so a selection begins where a word
 * does and not where in the word the finger happened to land. Before the hold
 * is through, a moving finger scrolls (fingerPan.ts).
 */

/** How near the pane's edge, in rows, a selecting finger scrolls the text. */
const EDGE_ROWS = 1.5
/** One row this often at the edge's inside, and faster with every row further out, down to the least. */
const EDGE_STEP_MS = 180
const EDGE_STEP_MIN_MS = 30

export interface HeldRange {
  readonly start: number
  readonly end: number
}

/** What was held, reaching to the box at `box`. */
export function extendHeldRange(held: HeldRange, box: number, boxEndOf: (pos: number) => number): { anchor: number; head: number } {
  if (box < held.start) return { anchor: held.end, head: box }
  return { anchor: held.start, head: box >= held.end ? boxEndOf(box) : held.end }
}

/** Which way a finger at `y` scrolls a pane from `top` to `bottom`, and how long a row takes; null away from both edges. */
export function edgeScroll(y: number, top: number, bottom: number, rowPx: number): { direction: 1 | -1; stepMs: number } | null {
  const above = top + EDGE_ROWS * rowPx - y
  const below = y - (bottom - EDGE_ROWS * rowPx)
  const depth = Math.max(above, below) / rowPx
  if (!(depth > 0)) return null
  return { direction: below > above ? 1 : -1, stepMs: Math.max(EDGE_STEP_MIN_MS, EDGE_STEP_MS / (1 + depth)) }
}

export interface FingerSelectionOptions {
  rowPx: () => number
  /** Selects what a hold at the point takes and returns it, or null where there is no text. */
  selectAt: (x: number, y: number) => HeldRange | null
  select: (range: { anchor: number; head: number }) => void
  scrollRows: (rows: number) => void
  /** The finger is the selection's now, and no longer a scroll. */
  onTaken: () => void
}

export function attachFingerSelection(view: EditorView, { rowPx, selectAt, select, scrollRows, onTaken }: FingerSelectionOptions): () => void {
  let pointerId: number | null = null
  let disarm: (() => void) | null = null
  let held: HeldRange | null = null
  let at = { x: 0, y: 0 }
  let heldAtY = 0
  let heldIn = view.state.doc
  let moved = false
  let edgeTimer = 0
  /** The latest press was held: the click the browser makes of its lift is none. */
  let pressHeld = false

  const reach = () => {
    if (!held) return
    const pane = view.scrollDOM.getBoundingClientRect()
    const text = view.contentDOM.getBoundingClientRect()
    const x = Math.min(Math.max(at.x, text.left + 1), text.right - 1)
    const y = Math.min(Math.max(at.y, pane.top + 1), pane.bottom - 1)
    const box = resolveBoxAtCoords(view, x, y) ?? view.posAtCoords({ x, y }, false)
    select(extendHeldRange(held, box, (pos) => boxEnd(view, pos)))
  }

  const stepAtEdge = () => {
    edgeTimer = 0
    const pane = view.scrollDOM.getBoundingClientRect()
    const edge = held && view.state.doc === heldIn && edgeScroll(at.y, pane.top, pane.bottom, rowPx())
    // A hold that began near an edge selects along its row there: it scrolls
    // once the finger has gone a row's height towards the edge.
    if (!edge || (at.y - heldAtY) * edge.direction < rowPx()) return
    scrollRows(edge.direction)
    reach()
    edgeTimer = window.setTimeout(stepAtEdge, edge.stepMs)
  }

  const onDown = (event: PointerEvent) => {
    if (!event.isPrimary) return
    end()
    pressHeld = false
    if (event.pointerType === 'mouse') return
    pointerId = event.pointerId
    at = { x: event.clientX, y: event.clientY }
    disarm = armHold(() => {
      disarm = null
      held = selectAt(at.x, at.y)
      if (!held) return
      heldAtY = at.y
      heldIn = view.state.doc
      moved = false
      pressHeld = true
      onTaken()
    })
  }
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    at = { x: event.clientX, y: event.clientY }
    if (!held) return
    // Typed into meanwhile: what was held is no longer where it was.
    if (view.state.doc !== heldIn) return end()
    // A resting finger wavers by a few pixels; that is no drag yet.
    if (!moved) {
      const box = resolveBoxAtCoords(view, at.x, at.y)
      if (box !== null && box >= held.start && box < Math.max(held.end, held.start + 1)) return
      moved = true
    }
    reach()
    if (edgeTimer === 0) stepAtEdge()
  }
  const end = () => {
    disarm?.()
    disarm = null
    held = null
    pointerId = null
    window.clearTimeout(edgeTimer)
    edgeTimer = 0
  }
  const dropClick = (event: MouseEvent) => {
    if (!pressHeld) return
    event.preventDefault()
    event.stopPropagation()
  }
  const onEnd = (event: PointerEvent) => { if (event.pointerId === pointerId) end() }

  view.scrollDOM.addEventListener('pointerdown', onDown)
  for (const type of ['mousedown', 'click'] as const) view.dom.addEventListener(type, dropClick, true)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onEnd)
  window.addEventListener('pointercancel', onEnd)
  return () => {
    end()
    view.scrollDOM.removeEventListener('pointerdown', onDown)
    for (const type of ['mousedown', 'click'] as const) view.dom.removeEventListener(type, dropClick, true)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onEnd)
    window.removeEventListener('pointercancel', onEnd)
  }
}
