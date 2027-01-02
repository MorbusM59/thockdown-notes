/**
 * THE READER PAGE BY PAGE: a page is as many whole lines as fit, and nothing
 * is cut in half. It is the scrolling reader standing still at a line's top,
 * with whatever lies past the page's last whole line left out of the picture
 * (`clip-path`), so everything else about the reader stays as it is.
 *
 * Pages are not numbered or kept: a page is worked out from where it starts,
 * when it is shown, because a book is never laid out whole (previewWindow.ts)
 * and every change of the font lays it out anew. The next page starts with
 * the first line this one had no room for. The page before is the one turned
 * from, where there is one, and otherwise the most lines that fit above.
 *
 * A chapter starts a new page, and a heading does not end one.
 */
import { followScroll, writeScrollTop } from '@thockdown/interaction/scrollWrites'
import { isSmoothScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { readPreviewEdgePaddingPx, readPreviewLineHeightPx } from './previewBlockGeometry'
import { lineMarks, placeAt, START_OF_NOTE, topOfPlace, type LineMark, type ReaderPlace } from './readerPlace'

/** One line of the page: words, a picture, a row of a table. */
export interface PageRow {
  top: number
  bottom: number
  /** The first line of a chapter: a page of its own. */
  startsChapter?: boolean
  heading?: boolean
}

/** Edges closer than this are the same edge: layout works in fractions of a pixel. */
const SAME_PX = 1
/** How long a scroll has stood still before the page is cut. */
const SCROLL_REST_MS = 150

/** The first row past the page that starts at row `start` and has `height` to fill. */
export function pageEnd(rows: readonly PageRow[], start: number, height: number): number {
  let end = start + 1
  while (end < rows.length && !rows[end].startsChapter && rows[end].bottom - rows[start].top <= height + SAME_PX) end += 1
  // Not where the page ends for want of text or for the next chapter.
  if (end >= rows.length || rows[end].startsChapter) return end
  let last = end
  while (last > start && rows[last - 1].heading) last -= 1
  return last > start ? last : end
}

/** The row at which the page that ends before row `end` starts. */
export function pageStart(rows: readonly PageRow[], end: number, height: number): number {
  let start = end - 1
  while (start > 0 && !rows[start].startsChapter && rows[end - 1].bottom - rows[start - 1].top <= height + SAME_PX) start -= 1
  return Math.max(0, start)
}

/**
 * The place row `at` starts at, by the marks of the lines around it, `paneTop`
 * being what those are measured from. A row an element starts in is at that
 * element's line, wherever in the row the element's own edge is.
 */
export function placeOfRow(rows: readonly PageRow[], at: number, marks: readonly LineMark[], paneTop: number): ReaderPlace | null {
  const middle = (row: PageRow) => ((row.top + row.bottom) / 2) - paneTop
  const after = at > 0 ? middle(rows[at - 1]) : -Infinity
  const upTo = middle(rows[at])
  const begins = marks.filter(({ top, end }) => !end && top > after && top <= upTo).at(-1)
  return begins ? { line: begins.line, into: 0 } : placeAt(marks, rows[at].top - paneTop)
}

/** The row that holds what stands at `top`. A row's letters start up to `slack` below the top of its element; what ends an element is still in its last row, however near the next one is. */
export function rowAt(rows: readonly PageRow[], top: number, slack: number): number {
  return Math.max(0, rows.filter((row) => row.top <= top + slack).length - 1)
}

interface Box { top: number; bottom: number; heading: boolean; whole: boolean }

/** The boxes that make up lines, merged: two pieces share a line when the middles of their boxes meet, since the boxes of neighboring lines overlap where the text is set tight. */
export function mergeRows(boxes: readonly Box[], height: number): PageRow[] {
  const core = ({ top, bottom, whole }: Box) => {
    const inset = whole ? 0 : (bottom - top) * 0.25
    return { from: top + inset, to: bottom - inset }
  }
  const rows: (PageRow & { coreTo: number })[] = []
  for (const box of [...boxes].sort((a, b) => core(a).from - core(b).from)) {
    const { from, to } = core(box)
    const last = rows[rows.length - 1]
    if (last && from < last.coreTo) {
      last.top = Math.min(last.top, box.top)
      last.bottom = Math.max(last.bottom, box.bottom)
      last.coreTo = Math.max(last.coreTo, to)
      last.heading = last.heading && box.heading
    } else rows.push({ top: box.top, bottom: box.bottom, heading: box.heading, coreTo: to })
  }
  // What is taller than a page is shown a page at a time.
  return rows.flatMap(({ top, bottom, heading }) => {
    const slices: PageRow[] = []
    let from = top
    while (bottom - from > height + SAME_PX) {
      slices.push({ top: from, bottom: from + height, heading })
      from += height
    }
    slices.push({ top: from, bottom, heading })
    return slices
  })
}

/** What is taken as one piece, whatever is in it. */
const PIECES = 'img, svg, hr, input, tr'

export interface PagedReader {
  scroller: HTMLElement
  /** The source lines chapters start at (chapters.ts). */
  chapterLines: () => ReadonlySet<number>
  /** Whether the end of what is mounted, in `direction`, is the note's. */
  isAtDocumentEdge: (direction: -1 | 1) => boolean
  /** The text's offset, which stays the same while blocks above it are exchanged (`DocumentPosition.readContinuousScrollOffsetPx`). */
  readOffset: () => number
  /** Told whether there is a page to turn to on either side, whenever a page is shown. */
  onPage: (edges: PageEdges) => void
}

export interface PageEdges {
  hasPrevious: boolean
  hasNext: boolean
  /** Where the page starts, null for the start of the note, and where the next one does, null for the note's end. */
  from: ReaderPlace | null
  to: ReaderPlace | null
}

/** The page shown now, for what is drawn beside it: kept apart from the pane, which would otherwise be drawn and cut anew for each page turned to. */
export interface ShownPage {
  read: () => PageEdges | null
  show: (edges: PageEdges | null) => void
  subscribe: (listener: () => void) => () => void
}

const samePlace = (a: ReaderPlace | null, b: ReaderPlace | null) => a?.line === b?.line && a?.into === b?.into

export function createShownPage(): ShownPage {
  let shown: PageEdges | null = null
  const listeners = new Set<() => void>()
  return {
    read: () => shown,
    show: (edges) => {
      if (edges === shown || (edges && shown && samePlace(edges.from, shown.from) && samePlace(edges.to, shown.to))) return
      shown = edges
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

/** Where a page is to be: to start with the line that holds `place`, or to end with it. */
export interface PagePlace { place?: ReaderPlace; ends?: boolean }

export interface ReaderPages {
  /** Shows the next page or the one before. False when there is none. */
  turn: (direction: -1 | 1) => boolean
  /** Starts a page at the line nearest to where the reader stands: after a landing, which may be anywhere in the note. With `place`, at the line that holds it, if that is laid out, or, with `ends`, as far before it as the page has room for. */
  settle: (at?: PagePlace) => void
  /** The page is laid out anew in the next frame, the reader being where they were: more of the note was mounted, a picture arrived, the pane has another height. */
  refresh: () => void
  stop: () => void
}

export function createReaderPages({ scroller, chapterLines, isAtDocumentEdge, readOffset, onPage }: PagedReader): ReaderPages {
  /** The starts of the pages turned from, as distances above the page after them. */
  let turned: number[] = []
  /** True while the page itself moves the scroller, which is no scroll of the reader's. */
  let moving = false
  /** Where the text stood when the page was last shown, and the wait for a scroll to rest. */
  let shownAt = 0
  /** Where the page shown starts in the note, which no layout moves. Undefined while none is. */
  let shownFrom: ReaderPlace | undefined
  /** What a page was asked for that could not be shown yet. */
  let wanted: PagePlace | null = null
  let rest = 0
  let again = 0

  const frame = () => {
    const box = scroller.getBoundingClientRect()
    const padding = readPreviewEdgePaddingPx(scroller)
    return { box, top: box.top + padding, height: Math.max(1, box.height - (2 * padding)) }
  }

  /** The lines within a page and a half of the page, top to bottom. */
  const readRows = (top: number, height: number): PageRow[] => {
    const from = top - (1.5 * height)
    const to = top + (2.5 * height)
    const boxes: Box[] = []
    const chapterTops: number[] = []
    const lines = chapterLines()
    const add = (rect: DOMRect, heading: boolean, whole: boolean) => {
      if (rect.width > 0 && rect.height > 0) boxes.push({ top: rect.top, bottom: rect.bottom, heading, whole })
    }
    const range = document.createRange()
    const visit = (node: Node, heading: boolean) => {
      for (const child of node.childNodes) {
        if (child instanceof Text) {
          if (child.data.trim() === '') continue
          range.selectNodeContents(child)
          for (const rect of range.getClientRects()) add(rect, heading, false)
        } else if (child instanceof HTMLElement || child instanceof SVGElement) {
          const rect = child.getBoundingClientRect()
          // Out of reach, or the pane's own measuring (usePreviewWindow.tsx).
          if (rect.bottom < from || rect.top > to || child.getAttribute('aria-hidden') === 'true') continue
          if (child.matches(PIECES)) {
            add(rect, false, true)
            continue
          }
          const isHeading = /^H[1-6]$/.test(child.tagName)
          if (isHeading && lines.has(Number((child as HTMLElement).dataset.sourceLine))) chapterTops.push(rect.top)
          visit(child, heading || isHeading)
        }
      }
    }
    visit(scroller, false)
    const rows = mergeRows(boxes, height)
    for (const chapterTop of chapterTops) {
      const first = rows.find(({ top: rowTop, bottom }) => (rowTop + bottom) / 2 > chapterTop)
      if (first) first.startsChapter = true
    }
    return rows
  }

  const nearestRow = (rows: readonly PageRow[], top: number) => {
    let nearest = 0
    rows.forEach((row, index) => { if (Math.abs(row.top - top) < Math.abs(rows[nearest].top - top)) nearest = index })
    return nearest
  }

  /** Moves the text up by `px`. The note's last page may be shorter than the screen: it is given room below, to start at the top like any other. */
  const moveBy = (px: number) => {
    if (Math.abs(px) < 0.5) return
    moving = true
    const target = scroller.scrollTop + px
    const missing = target - (scroller.scrollHeight - scroller.clientHeight)
    writeScrollTop(scroller, target)
    if (missing > 0 && isAtDocumentEdge(1)) {
      const { style } = scroller
      style.setProperty('--reader-page-tail', `${Math.ceil(missing + (Number.parseFloat(style.getPropertyValue('--reader-page-tail')) || 0))}px`)
      writeScrollTop(scroller, target)
    }
    moving = false
  }

  const release = () => { scroller.style.clipPath = '' }

  /** Leaves out what is not of the page that starts at the frame's top. */
  const show = () => {
    const { box, top, height } = frame()
    const rows = readRows(top, height)
    if (rows.length === 0) {
      shownAt = readOffset()
      shownFrom = undefined
      release()
      onPage({ hasPrevious: false, hasNext: false, from: null, to: null })
      return
    }
    const start = nearestRow(rows, top)
    const end = pageEnd(rows, start, height)
    const above = start === 0 ? box.top : Math.max(box.top, (rows[start - 1].bottom + rows[start].top) / 2)
    const below = end >= rows.length ? box.bottom : Math.min(box.bottom, (rows[end - 1].bottom + rows[end].top) / 2)
    scroller.style.clipPath = `inset(${above - box.top}px 0 ${box.bottom - below}px 0)`
    shownAt = readOffset()
    const marks = lineMarks(scroller)
    const from = start > 0 ? placeOfRow(rows, start, marks, box.top) : null
    shownFrom = from ?? START_OF_NOTE
    onPage({
      hasPrevious: start > 0,
      hasNext: end < rows.length,
      from,
      to: end < rows.length ? placeOfRow(rows, end, marks, box.top) : null,
    })
  }

  const settle = ({ place, ends = false }: PagePlace = {}) => {
    window.clearTimeout(rest)
    rest = 0
    const { box, top, height } = frame()
    const placed = place ? topOfPlace(lineMarks(scroller), place) : null
    if (placed !== null) moveBy(box.top + placed - top)
    // Too little of the note is mounted below the place for it to reach the
    // top. Moving there has the rest mounted, and `refresh` then finishes.
    const isShort = placed !== null && !isAtDocumentEdge(1)
      && box.top + placed - top > 1 && scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1
    const rows = readRows(top, height)
    if (rows.length > 0) {
      let at = placed === null ? nearestRow(rows, top) : rowAt(rows, top, readPreviewLineHeightPx(scroller) / 3)
      // Past the last line, where a scroll can lead: back to the last page.
      if (rows[rows.length - 1].bottom < top + SAME_PX) at = pageStart(rows, rows.length, height)
      else if (ends && placed !== null) at = pageStart(rows, at + 1, height)
      moveBy(rows[at].top - top)
    }
    show()
    wanted = isShort ? { place, ends } : null
  }

  // A scroll by anything else (a wheel, a link's journey): the whole
  // text shows on the way, and the page is cut where it comes to rest. The
  // window's own writes keep the text where it is (usePreviewWindow.tsx).
  const onScroll = () => {
    if (moving || Math.abs(readOffset() - shownAt) <= SAME_PX) return
    release()
    turned = []
    window.clearTimeout(rest)
    const atRest = () => {
      if (isSmoothScrollActive(scroller)) rest = window.setTimeout(atRest, SCROLL_REST_MS)
      else settle()
    }
    rest = window.setTimeout(atRest, SCROLL_REST_MS)
  }
  const stopFollowing = followScroll(scroller, { onEngineWrite: () => onScroll, onNativeScroll: onScroll })

  return {
    turn: (direction) => {
      const { top, height } = frame()
      const rows = readRows(top, height)
      if (rows.length === 0) return false
      const at = nearestRow(rows, top)
      if (direction === 1) {
        const next = pageEnd(rows, at, height)
        if (next >= rows.length) return false
        turned.push(rows[next].top - rows[at].top)
        moveBy(rows[next].top - top)
      } else {
        if (at === 0) return false
        const back = turned.pop()
        const previous = back === undefined ? pageStart(rows, at, height) : nearestRow(rows, rows[at].top - back)
        moveBy(rows[previous].top - top)
      }
      show()
      return true
    },
    settle: (at) => {
      turned = []
      settle(at)
    },
    refresh: () => {
      if (again === 0) again = requestAnimationFrame(() => {
        again = 0
        if (rest === 0) settle(wanted ?? { place: shownFrom })
      })
    },
    stop: () => {
      stopFollowing()
      window.clearTimeout(rest)
      cancelAnimationFrame(again)
      release()
      scroller.style.removeProperty('--reader-page-tail')
    },
  }
}
