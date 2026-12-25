// The worker's parse of a whole document, window by window, remembering the
// windows of the last document parsed.
//
// A typing pause asks for the block map of a text that differs from the last
// one in a few lines. A window's facts depend on its own text and on nothing
// else (PreviewBlockSplit.ts, "Why a chunk may not keep its own last range"),
// so a window whose text was parsed the last time is answered from memory and
// only the windows the edit reached are parsed. An edit that keeps the number
// of lines leaves every other window as it was. One that adds or removes lines
// moves the next cut, and the windows after it are the same again as soon as
// the block that cut falls in starts at the same place as before.
//
// Only what is derived from a window's tree is kept, not the tree, which is
// many times the size of the text.

import { collectDocumentImages, type DocumentImage } from './DocumentImages'
import {
  parseKeptWindow,
  splitInWindows,
  type ParsedPreviewWindow,
  type PreviewBlockRange,
} from './PreviewBlockSplit'
import {
  appendProjectionNodes,
  createPreviewVisibleTextAccumulator,
  type PreviewVisibleTextAccumulator,
} from './PreviewVisibleText'

interface WindowFacts {
  /** The window's visible text, as a projection that begins at the window. */
  projection: PreviewVisibleTextAccumulator
  /** Offsets relative to the window. */
  images: DocumentImage[]
  /** What of the text before the window the projection depends on: see `seamOf`. */
  seam: string
  isFinalWindow: boolean
}

/** The state appendProjectionNodes reads of what came before: whether anything is visible yet, and whether it ends its line. */
function seamOf(before: PreviewVisibleTextAccumulator): string {
  return `${before.visibleLength > 0}|${before.endsWithNewline}`
}

function appendWindowProjection(into: PreviewVisibleTextAccumulator, window: PreviewVisibleTextAccumulator, sourceOffset: number): void {
  const visibleOffset = into.visibleLength
  for (const part of window.parts) into.parts.push(part)
  for (const segment of window.segments) {
    into.segments.push({
      kind: segment.kind,
      visibleStart: segment.visibleStart + visibleOffset,
      visibleEnd: segment.visibleEnd + visibleOffset,
      sourceStart: segment.sourceStart + sourceOffset,
      sourceEnd: segment.sourceEnd + sourceOffset,
    })
  }
  if (window.parts.length === 0) return
  into.visibleLength += window.visibleLength
  into.endsWithNewline = window.endsWithNewline
}

let remembered = new Map<string, ParsedPreviewWindow<WindowFacts>>()

export interface DocumentFactsInWindows {
  projection: PreviewVisibleTextAccumulator
  images: DocumentImage[]
}

/** Parses `text` in windows, handing each window's finished ranges to `onRanges` in document order. */
export function readDocumentFactsInWindows(
  text: string,
  onRanges: (ranges: PreviewBlockRange[]) => void,
  /** Overridden only by tests. */
  firstChunkLines?: number,
  parse: typeof parseKeptWindow = parseKeptWindow,
): DocumentFactsInWindows {
  const projection = createPreviewVisibleTextAccumulator()
  const images: DocumentImage[] = []
  const used = new Map<string, ParsedPreviewWindow<WindowFacts>>()

  const readWindow = (windowText: string, windowLineCount: number, isFinalWindow: boolean): ParsedPreviewWindow<WindowFacts> => {
    const seam = seamOf(projection)
    const known = used.get(windowText) ?? remembered.get(windowText)
    if (known && known.facts.isFinalWindow === isFinalWindow && known.facts.seam === seam) {
      used.set(windowText, known)
      return known
    }
    const { ranges, facts: nodes } = parse(windowText, windowLineCount, isFinalWindow)
    const windowProjection = createPreviewVisibleTextAccumulator()
    windowProjection.endsWithNewline = projection.endsWithNewline
    // Walked as if one character came before it when text did, and counted
    // from the window's own start again below.
    const lead = projection.visibleLength > 0 ? 1 : 0
    windowProjection.visibleLength = lead
    appendProjectionNodes(windowProjection, nodes)
    windowProjection.visibleLength -= lead
    if (lead > 0) {
      for (const segment of windowProjection.segments) {
        segment.visibleStart -= lead
        segment.visibleEnd -= lead
      }
    }
    const windowImages: DocumentImage[] = []
    collectDocumentImages(nodes, 0, windowImages)
    const read = { ranges, facts: { projection: windowProjection, images: windowImages, seam, isFinalWindow } }
    used.set(windowText, read)
    return read
  }

  for (const { ranges, facts, sourceOffset } of splitInWindows(text, readWindow, firstChunkLines)) {
    appendWindowProjection(projection, facts.projection, sourceOffset)
    for (const image of facts.images) images.push({ ...image, from: image.from + sourceOffset, to: image.to + sourceOffset })
    onRanges(ranges)
  }
  remembered = used
  return { projection, images }
}
