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
 * A place that can be stored: the source line of the element the reader is
 * at, and how far into it they are as a share of its height, so that a
 * paragraph longer than the screen is not started over and a page laid out
 * in another size still opens at the same text.
 */
export interface ReaderPlace {
  line: number
  into: number
}

export const START_OF_NOTE: ReaderPlace = { line: 0, into: 0 }

export function captureReaderPlace(pane: HTMLElement): ReaderPlace | null {
  const at = readElementAtPlace(pane)
  if (!at) return null
  const height = at.bottom - at.top
  return { line: at.line, into: height > 0 ? (at.referencePx - at.top) / height : 0 }
}

/**
 * How far `pane` must still scroll for `place` to stand where it was
 * captured, once its line has been landed on (`PreviewScrollToSourceLineFn`);
 * null when nothing drawn is from that line.
 */
export function distanceToReaderPlace(pane: HTMLElement, place: ReaderPlace): number | null {
  // The first: a list and its first item are drawn from one line, and the capture takes the outer of the two.
  const element = pane.querySelector<HTMLElement>(`[data-source-line="${place.line}"]`)
  if (!element) return null
  const rect = element.getBoundingClientRect()
  const referencePx = RESTORE_OFFSET_LINES * readPreviewLineHeightPx(pane)
  return rect.top - pane.getBoundingClientRect().top + place.into * rect.height - referencePx
}

/** A stored place, or null for anything that is not one. */
export function sanitizeReaderPlace(stored: unknown): ReaderPlace | null {
  if (typeof stored !== 'object' || stored === null) return null
  const { line, into } = stored as Partial<Record<keyof ReaderPlace, unknown>>
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 0) return null
  return { line, into: typeof into === 'number' && Number.isFinite(into) ? into : 0 }
}
