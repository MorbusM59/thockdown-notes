/**
 * THE PAGED READER'S BARS, in place of a scrollbar: read page by page, nothing
 * scrolls, so nothing looks as if it did. The one above the page is the whole
 * text, the one below it the chapter (readerOutline.ts), each filled from its
 * start to the end of the page shown: full with the last page.
 *
 * A tap fills the bar to that spot, and a drag takes the fill's end along. What
 * that takes is the host's (`onSpot`).
 */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { hasLeftHoldGrace, type PressOrigin } from '@thockdown/interaction/holdTiming'
import { shownSpan, type ReadSpan, type ReaderOutline } from './readerOutline'
import type { ShownPage } from './readerPages'

/** How near the fill's end a drag takes hold of it, in px to either side: a finger's, and a mouse's. */
const GRAB_TOUCH_PX = 14
const GRAB_PX = 6

interface Press {
  origin: PressOrigin
  span: ReadSpan
  /** How far from the fill's end it was grabbed, so that a drag starts without a jump. */
  grabPx: number
  dragging: boolean
}

export function ReaderProgressBar({ part, outline, shown, onSpot }: {
  part: 'book' | 'chapter'
  outline: ReaderOutline
  shown: ShownPage
  /** The page is to be the one that ends with character `at` of the text. */
  onSpot: (at: number) => void
}) {
  const railRef = useRef<HTMLDivElement | null>(null)
  const pressRef = useRef<Press | null>(null)
  const [dragging, setDragging] = useState(false)
  const edges = useSyncExternalStore(shown.subscribe, shown.read)
  /** The page shown, null while none is. */
  const page = edges && outline.spanOf(edges.from, edges.to)
  const span = page && shownSpan(outline, part, page.from)
  const ratio = (at: number) => (span ? Math.max(0, Math.min(1, (at - span.from) / (span.to - span.from))) : 0)

  /** Where the fill of nothing ends, and how far from there that of everything does, each the middle of its round end: readerProgress.css's `--progress-inset`. */
  const track = () => {
    const rail = railRef.current!
    const { left, width, height } = rail.getBoundingClientRect()
    return { left: left + height / 2, length: Math.max(1, width - height) }
  }

  // A drag asks for a page once a frame at most: each is laid out at once.
  const dragRef = useRef({ frame: 0, x: 0 })
  const onSpotRef = useRef(onSpot)
  useEffect(() => { onSpotRef.current = onSpot })
  const askAt = (clientX: number, { from, to, last }: ReadSpan) => {
    const { left, length } = track()
    const end = from + Math.round(Math.max(0, Math.min(1, (clientX - left) / length)) * (to - from))
    onSpotRef.current(Math.max(from, Math.min(end - 1, last)))
  }
  const askNow = () => {
    const drag = dragRef.current
    cancelAnimationFrame(drag.frame)
    drag.frame = 0
    if (pressRef.current) askAt(drag.x, pressRef.current.span)
  }
  useEffect(() => () => cancelAnimationFrame(dragRef.current.frame), [])

  const end = () => {
    cancelAnimationFrame(dragRef.current.frame)
    dragRef.current.frame = 0
    pressRef.current = null
    setDragging(false)
  }

  return (
    <div
      className={`reader-progress is-${part}${dragging ? ' is-dragging' : ''}`}
      role="slider"
      aria-label={part === 'book' ? 'Place in the text' : 'Place in the chapter'}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={page ? Math.round(ratio(page.to) * 100) : 0}
      onPointerDown={(event) => {
        if (event.button !== 0 || !span || !page) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const { left, length } = track()
        const beside = event.clientX - (left + ratio(page.to) * length)
        const { pointerType, screenX, screenY, clientX, clientY } = event
        pressRef.current = { origin: { pointerType, screenX, screenY, clientX, clientY }, span, grabPx: Math.abs(beside) <= (event.pointerType === 'touch' ? GRAB_TOUCH_PX : GRAB_PX) ? beside : 0, dragging: false }
      }}
      onPointerMove={(event) => {
        const press = pressRef.current
        if (!press || (!press.dragging && !hasLeftHoldGrace(press.origin, event))) return
        if (!press.dragging) setDragging(true)
        press.dragging = true
        const drag = dragRef.current
        drag.x = event.clientX - press.grabPx
        if (drag.frame === 0) drag.frame = requestAnimationFrame(askNow)
      }}
      onPointerUp={(event) => {
        const press = pressRef.current
        if (press?.dragging) {
          if (dragRef.current.frame !== 0) askNow()
        } else if (press) {
          askAt(event.clientX, press.span)
        }
        end()
      }}
      onPointerCancel={end}
    >
      <div ref={railRef} className="utility-setting-scrollbar-rail reader-progress-rail" aria-hidden="true">
        {span && page ? <div className="utility-setting-scrollbar-thumb reader-progress-fill" style={{ '--to': ratio(page.to) } as CSSProperties} /> : null}
      </div>
    </div>
  )
}
