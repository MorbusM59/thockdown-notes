import { selectPreviewAnchorCandidate } from './PreviewAnchorSelection'
import { readPreviewLineHeightPx } from './previewBlockGeometry'

/**
 * WHERE THE READER IS in a note's page, read off what the page shows, and how
 * a page is put back there.
 */

/**
 * The line both halves are taken at, in line heights below the pane's top.
 * Capturing asks which text stands there and landing puts text there; were
 * the two different, every switch would move the reader by the difference.
 */
export const RESTORE_OFFSET_LINES = 1

export interface PlacedElement {
  element: HTMLElement
  /** The source line the element was drawn from, 0-based. */
  line: number
  /** Its edges, in pixels below the pane's top. */
  top: number
  bottom: number
}

/** The element the reader is at (`selectPreviewAnchorCandidate`), or null on a page with no text. */
export function readElementAtPlace(pane: HTMLElement): (PlacedElement & { referencePx: number; candidates: number }) | null {
  const paneTop = pane.getBoundingClientRect().top
  const elements: PlacedElement[] = []
  for (const element of pane.querySelectorAll<HTMLElement>('[data-source-line]')) {
    const line = Number(element.dataset.sourceLine)
    if (!Number.isFinite(line) || line < 0) continue
    const rect = element.getBoundingClientRect()
    elements.push({ element, line: Math.round(line), top: rect.top - paneTop, bottom: rect.bottom - paneTop })
  }
  const referencePx = RESTORE_OFFSET_LINES * readPreviewLineHeightPx(pane)
  const selected = selectPreviewAnchorCandidate(elements.map((entry) => ({ entry, top: entry.top, bottom: entry.bottom })), referencePx)
  return selected && { ...selected.entry, referencePx, candidates: elements.length }
}

/**
 * A place that can be stored: the line of the note's source that is read, and
 * how far into that line, so that a paragraph longer than the screen is not
 * started over, a page laid out in another size still opens at the same text,
 * and the Editor, which shows the source, finds the same place in it. In the
 * space between two elements it is the line below, `into` running from -1 at
 * the space's top to 0 at its bottom: what stands there is about to be read.
 */
export interface ReaderPlace {
  line: number
  into: number
}

export const START_OF_NOTE: ReaderPlace = { line: 0, into: 0 }

/** The start of source line `line` stands `top` pixels below the pane's top, or, at an element's end, the last line before it ends there. */
export interface LineMark {
  line: number
  top: number
  end?: boolean
}

/**
 * Where on the page the source lines known to it stand: each element's first
 * line at its top, and the line after its last one at its bottom. An element
 * around others (a list item with a list in it) ends where they do. What is
 * drawn out of the source's order, a footnote at the page's end, marks nothing.
 */
export function lineMarks(pane: HTMLElement): LineMark[] {
  const paneTop = pane.getBoundingClientRect().top
  const marks: LineMark[] = []
  const add = (line: number, top: number, end: boolean) => {
    const last = marks[marks.length - 1]
    if (Number.isFinite(line) && (!last || (line >= last.line && top >= last.top))) marks.push({ line, top, end })
  }
  for (const element of pane.querySelectorAll<HTMLElement>('[data-source-line]')) {
    const rect = element.getBoundingClientRect()
    const line = Number(element.dataset.sourceLine)
    add(line, rect.top - paneTop, false)
    if (!element.querySelector('[data-source-line]')) add(Number(element.dataset.sourceLineEnd ?? line) + 1, rect.bottom - paneTop, true)
  }
  return marks
}

/** The place that stands `px` below the pane's top, or null on a page with no text. */
export function placeAt(marks: readonly LineMark[], px: number): ReaderPlace | null {
  if (marks.length === 0) return null
  // The last mark at or above it: of two at one height, the text below them.
  let at = -1
  while (at + 1 < marks.length && marks[at + 1].top <= px + 0.01) at += 1
  if (at < 0) return { line: marks[0].line, into: 0 }
  const from = marks[at]
  const to = marks[at + 1]
  if (!to) return { line: from.line, into: 0 }
  if (from.end && !to.end) return { line: to.line, into: Math.max(-1, (px - to.top) / (to.top - from.top)) }
  const line = from.line + (to.line - from.line) * Math.max(0, px - from.top) / (to.top - from.top)
  return { line: Math.floor(line), into: line - Math.floor(line) }
}

/** The other way round: where `place` stands, or null when it is not among what the page shows. */
export function topOfPlace(marks: readonly LineMark[], { line, into }: ReaderPlace): number | null {
  if (into < 0) {
    const below = marks.findIndex((mark) => mark.line === line && !mark.end)
    if (below < 0) return null
    const { top } = marks[below]
    return top + into * (top - (marks[below - 1]?.top ?? top))
  }
  const target = line + into
  let at = -1
  while (at + 1 < marks.length && marks[at + 1].line <= target) at += 1
  if (at < 0) return null
  const from = marks[at]
  const to = marks[at + 1]
  if (!to) return from.line === target ? from.top : null
  return from.top + (to.top - from.top) * (target - from.line) / (to.line - from.line)
}

export function captureReaderPlace(pane: HTMLElement): ReaderPlace | null {
  return placeAt(lineMarks(pane), RESTORE_OFFSET_LINES * readPreviewLineHeightPx(pane))
}

/**
 * How far `pane` must still scroll for `place` to stand where it was
 * captured, once its line has been landed on (`PreviewScrollToSourceLineFn`);
 * null when nothing drawn is from that line.
 */
export function distanceToReaderPlace(pane: HTMLElement, place: ReaderPlace): number | null {
  const top = topOfPlace(lineMarks(pane), place)
  return top === null ? null : top - RESTORE_OFFSET_LINES * readPreviewLineHeightPx(pane)
}

/** A stored place, or null for anything that is not one. */
export function sanitizeReaderPlace(stored: unknown): ReaderPlace | null {
  if (typeof stored !== 'object' || stored === null) return null
  const { line, into } = stored as Partial<Record<keyof ReaderPlace, unknown>>
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 0) return null
  return { line, into: typeof into === 'number' && Number.isFinite(into) ? into : 0 }
}

/** Where in the note's source `place` is. */
export function offsetOfPlace(text: string, { line, into }: ReaderPlace): number {
  let start = 0
  for (let at = 0; at < line; at += 1) {
    const next = text.indexOf('\n', start)
    if (next < 0) return text.length
    start = next + 1
  }
  const end = text.indexOf('\n', start)
  return Math.round(start + Math.max(0, Math.min(1, into)) * ((end < 0 ? text.length : end) - start))
}

/** The place of a source offset: the other way round. */
export function placeOfOffset(text: string, offset: number): ReaderPlace {
  const at = Math.max(0, Math.min(text.length, offset))
  let line = 0
  let start = 0
  for (let next = text.indexOf('\n'); next >= 0 && next < at; next = text.indexOf('\n', start)) {
    line += 1
    start = next + 1
  }
  const next = text.indexOf('\n', start)
  const length = (next < 0 ? text.length : next) - start
  return { line, into: length > 0 ? (at - start) / length : 0 }
}

/**
 * Where in the source the text at the TOP of the pane is: the place is taken
 * a line below it (`RESTORE_OFFSET_LINES`), and reading on starts at the top.
 */
export function captureTopOffset(pane: HTMLElement, text: string): number {
  const place = placeAt(lineMarks(pane), 0)
  return place ? offsetOfPlace(text, place) : 0
}
