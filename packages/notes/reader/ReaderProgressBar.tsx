/**
 * THE PAGED READER'S BARS, in place of a scrollbar: read page by page, nothing
 * scrolls, so nothing looks as if it did. The one above the page shows the
 * whole text with a mark for each chapter, the one below it the chapter with
 * marks for its sections and, smaller, their subsections (readerOutline.ts).
 *
 * They are the timeline's bar (its rail and its marks, interaction.css) with a
 * slider's handle, which is as long as the page is: it reaches the bar's end
 * with the last page.
 *
 * A tap on a mark, or near one, goes there, and so does one on either end of
 * the bar. A tap elsewhere or a drag goes to the page that holds the spot. What that takes is the host's (`onSpot`).
 */
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { hasLeftHoldGrace, type PressOrigin } from '@thockdown/interaction/holdTiming'
import { shownSpan, type MarkedSpan, type ReaderOutline } from './readerOutline'
import type { ShownPage } from './readerPages'

/** How near a mark a tap is the mark's, in px to either side: a finger's, and a mouse's. */
const CATCH_TOUCH_PX = 14
const CATCH_PX = 6
/** How much nearer a smaller mark must be to be taken before a larger one: a subsection often starts right under its section, where nobody could tell their marks apart. */
const MINOR_BEHIND_PX = 6

export interface ReaderSpot {
  /** A character of the text. */
  at: number
  /** Whether a mark was tapped: the page is to start there. */
  isMark: boolean
}

interface Press {
  origin: PressOrigin
  span: MarkedSpan
  /** How far from the handle's nearer end's middle it was grabbed, so that a drag starts without a jump. */
  grabPx: number
  dragging: boolean
}

export function ReaderProgressBar({ part, outline, shown, onSpot }: {
  part: 'book' | 'chapter'
  outline: ReaderOutline
  shown: ShownPage
  onSpot: (spot: ReaderSpot) => void
}) {
  const railRef = useRef<HTMLDivElement | null>(null)
  const pressRef = useRef<Press | null>(null)
  const [dragging, setDragging] = useState(false)
  const edges = useSyncExternalStore(shown.subscribe, shown.read)
  /** The page shown, null while none is. */
  const page = edges && outline.spanOf(edges.from, edges.to)
  const span = page && shownSpan(outline, part, page.from)
  const ratio = (at: number) => (span ? Math.max(0, Math.min(1, (at - span.from) / (span.to - span.from))) : 0)

  /** Where the middle of a mark at the span's start is, and how far the one at its end is from it: readerProgress.css's `--progress-inset`. */
  const track = () => {
    const rail = railRef.current!
    const { left, width, height } = rail.getBoundingClientRect()
    return { left: left + height / 2, length: Math.max(1, width - height) }
  }

  // A drag asks for a page once a frame at most: each is laid out at once.
  const dragRef = useRef({ frame: 0, x: 0 })
  const onSpotRef = useRef(onSpot)
  useEffect(() => { onSpotRef.current = onSpot })
  const askAt = (clientX: number, { from, to, last }: MarkedSpan) => {
    const { left, length } = track()
    const at = from + Math.round(Math.max(0, Math.min(1, (clientX - left) / length)) * (to - from))
    // The end of a chapter is the start of the next.
    onSpotRef.current({ at: Math.min(at, last), isMark: false })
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

  // The chapter, section or subsection the page starts in.
  const current = span && page ? span.marks.filter(({ at }) => at <= page.from).length - 1 : -1
  return (
    <div
      className={`reader-progress is-${part}${dragging ? ' is-dragging' : ''}`}
      role="slider"
      aria-label={part === 'book' ? 'Place in the text' : 'Place in the chapter'}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={page ? Math.round(ratio(page.from) * 100) : 0}
      onPointerDown={(event) => {
        if (event.button !== 0 || !span || !page) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const { left, length } = track()
        const from = left + ratio(page.from) * length
        const to = left + ratio(page.to) * length
        const beside = event.clientX - Math.max(from, Math.min(to, event.clientX))
        const reach = railRef.current!.getBoundingClientRect().height / 2
        const { pointerType, screenX, screenY, clientX, clientY } = event
        pressRef.current = { origin: { pointerType, screenX, screenY, clientX, clientY }, span, grabPx: Math.abs(beside) <= reach ? beside : 0, dragging: false }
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
          const { left, length } = track()
          const { from, to, last, marks } = press.span
          const reach = event.pointerType === 'touch' ? CATCH_TOUCH_PX : CATCH_PX
          const catches = [...marks.map(({ at, minor }) => ({ at, isMark: true, behind: minor ? MINOR_BEHIND_PX : 0 })), { at: from, isMark: true, behind: 0 }, { at: last, isMark: false, behind: 0 }]
            .map(({ at, isMark, behind }) => ({ at, isMark, behind, px: Math.abs(left + ((at - from) / (to - from)) * length - event.clientX) }))
            .filter(({ px }) => px <= reach)
            .sort((a, b) => (a.px + a.behind) - (b.px + b.behind))
          if (catches.length > 0) onSpot({ at: catches[0].at, isMark: catches[0].isMark })
          else askAt(event.clientX - press.grabPx, press.span)
        }
        end()
      }}
      onPointerCancel={end}
    >
      <div ref={railRef} className="utility-setting-scrollbar-rail reader-progress-rail" style={{ '--marks': span?.marks.length ?? 0 } as CSSProperties} aria-hidden="true">
        {span && page ? <div className="utility-setting-scrollbar-thumb reader-progress-page" style={{ '--from': ratio(page.from), '--to': ratio(page.to) } as CSSProperties} /> : null}
        {span?.marks.map(({ at, minor }, index) => (
          <div key={at} className={`timeline-mark reader-progress-mark${minor ? ' is-minor' : ''}${index === current ? ' has-inner-fill' : ''}`} style={{ '--at': ratio(at) } as CSSProperties} />
        ))}
      </div>
    </div>
  )
}
