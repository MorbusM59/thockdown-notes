// The worker's parse of a whole document, window by window, remembering the
// windows of the last document parsed.
//
// A typing pause asks for the block map of a text that differs from the last
// one in a few lines. A window's facts depend on its own text and on nothing
// else (PreviewBlockSplit.ts, "Why a chunk may not keep its own last range"),
// so a window whose text was parsed the last time is answered from memory and
// only the windows the edit reached are parsed. An edit that keeps the number
// of lines leaves every other window as it was. One that adds or removes lines
// would shift every later cut by that much, so a window ends at a place chosen
// by the text around it (`endByContent`) and the windows after the edit begin
// where they began before.
//
// Only what is derived from a window's tree is kept, not the tree, which is
// many times the size of the text.
//
// One thing in a window does depend on the rest of the document: `[ref]` is
// shown as "ref" where a definition of it exists anywhere, and as "[ref]"
// where none does (`[^note]` likewise). Blocks are the same either way, so
// the block map never waits for it. The visible text of a document that holds
// definitions is read again once every window is known, only in the windows
// with a bracket in them, each parsed under all the document's definitions
// (`definitionsPrefix`).

import { collectDocumentImages, type DocumentImage } from './DocumentImages'
import { isFlowParent, type MdastAstNode } from './mdastShape'
import { parsePreviewMarkdown } from './previewParser'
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
  /** The labels defined in the window: `link:label` and `note:label`. */
  definitions: string[]
}

function collectDefinitions(nodes: readonly MdastAstNode[], into: string[]): void {
  for (const node of nodes) {
    if (node.identifier !== undefined && node.type === 'definition') into.push(`link:${node.identifier}`)
    if (node.identifier !== undefined && node.type === 'footnoteDefinition') into.push(`note:${node.identifier}`)
    if (node.type === 'list' || isFlowParent(node.type)) collectDefinitions(node.children ?? [], into)
  }
}

/** Text that defines `definitions` and ends in a block nothing after it can join (a footnote takes in what is indented under it). */
function definitionsPrefix(definitions: Iterable<string>): string {
  const lines: string[] = []
  for (const definition of definitions) {
    const label = definition.slice('link:'.length)
    lines.push(definition.startsWith('note:') ? `[^${label}]: x` : `[${label}]: x`)
  }
  return `${lines.join('\n\n')}\n\n***\n\n`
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

/** The share of a window's end in which its cut is chosen: what it gives up is parsed again in the next window. */
const CUT_SEARCH_SHARE = 1 / 8

function hashOf(line: string): number {
  let hash = 0x811c9dc5
  for (let at = 0; at < line.length; at += 1) hash = Math.imul(hash ^ line.charCodeAt(at), 0x01000193)
  return hash >>> 0
}

/**
 * Whether what follows a range reads the same with nothing before it. A
 * reference definition is a paragraph until its end is known, so a line right
 * under one cannot start what may not interrupt a paragraph: `2. x` there is
 * text, and on its own a list. Another definition reads the same either way.
 */
function readsAloneAfter(range: PreviewBlockRange, nextLine: string | undefined): boolean {
  return range.type !== 'definition' || nextLine === undefined || /^\s*$|^ {0,3}\[/.test(nextLine)
}

/**
 * How many of a window's finished ranges to keep: up to the one, among those
 * ending in the window's last part, whose last line has the lowest hash. A
 * window that begins a few lines off sees nearly the same candidates and so
 * chooses the same one. A boundary where the next line would read differently at
 * the start of a window is not a candidate (`readsAloneAfter`).
 */
function endByContent(ranges: PreviewBlockRange[], windowText: string, windowLineCount: number): number {
  const lines = windowText.split('\n')
  const searchFromLine1 = windowLineCount * (1 - CUT_SEARCH_SHARE)
  let keep = ranges.length
  let lowest = Infinity
  for (let index = ranges.length - 1; index >= 0 && ranges[index].rangeEndLine1 >= searchFromLine1; index -= 1) {
    if (!readsAloneAfter(ranges[index], lines[ranges[index].rangeEndLine1])) continue
    const hash = hashOf(lines[ranges[index].rangeEndLine1 - 1])
    if (hash >= lowest) continue
    lowest = hash
    keep = index + 1
  }
  return keep
}

/** The projection of `nodes` as one that begins at the window, whose own positions begin at `nodesOffset`. */
function projectWindow(before: PreviewVisibleTextAccumulator, nodes: readonly MdastAstNode[], nodesOffset: number): PreviewVisibleTextAccumulator {
  const window = createPreviewVisibleTextAccumulator()
  window.endsWithNewline = before.endsWithNewline
  // Walked as if one character came before it when text did, and counted
  // from the window's own start again below.
  const lead = before.visibleLength > 0 ? 1 : 0
  window.visibleLength = lead
  appendProjectionNodes(window, nodes, -nodesOffset)
  window.visibleLength -= lead
  if (lead > 0) {
    for (const segment of window.segments) {
      segment.visibleStart -= lead
      segment.visibleEnd -= lead
    }
  }
  return window
}

let remembered = new Map<string, ParsedPreviewWindow<WindowFacts>>()

/** The windows read under definitions, of the last document that held any. */
let rememberedDefined: { prefix: string; windows: Map<string, { seam: string; projection: PreviewVisibleTextAccumulator }> } = { prefix: '', windows: new Map() }

/** A window as it was kept: its place in the document and its facts. */
interface ReadWindow {
  sourceOffset: number
  facts: WindowFacts
}

/** The projection of a document whose references resolve against `definitions`. */
function projectUnderDefinitions(
  text: string,
  read: readonly ReadWindow[],
  definitions: Iterable<string>,
  parse: typeof parsePreviewMarkdown,
): PreviewVisibleTextAccumulator {
  const prefix = definitionsPrefix(definitions)
  const known = rememberedDefined.prefix === prefix ? rememberedDefined.windows : new Map<string, never>()
  const used: typeof rememberedDefined.windows = new Map()
  const projection = createPreviewVisibleTextAccumulator()
  read.forEach(({ sourceOffset, facts }, index) => {
    const windowText = text.slice(sourceOffset, read[index + 1]?.sourceOffset)
    const seam = seamOf(projection)
    if (facts.seam === seam && !windowText.includes('[')) {
      appendWindowProjection(projection, facts.projection, sourceOffset)
      return
    }
    let window = used.get(windowText) ?? known.get(windowText)
    if (window?.seam !== seam) {
      const nodes = (parse(prefix + windowText).children ?? [])
        .filter((node) => (node.position?.start?.offset ?? 0) >= prefix.length)
      window = { seam, projection: projectWindow(projection, nodes, prefix.length) }
    }
    used.set(windowText, window)
    appendWindowProjection(projection, window.projection, sourceOffset)
  })
  rememberedDefined = { prefix, windows: used }
  return projection
}

export interface DocumentFactsInWindows {
  /** The document's visible text: at hand, unless it holds definitions, whose references are read here. */
  projection: () => PreviewVisibleTextAccumulator
  images: DocumentImage[]
}

/** Parses `text` in windows, handing each window's finished ranges to `onRanges` in document order. */
export function readDocumentFactsInWindows(
  text: string,
  onRanges: (ranges: PreviewBlockRange[]) => void,
  /** Overridden only by tests. */
  firstChunkLines?: number,
  parse: typeof parseKeptWindow = parseKeptWindow,
  parseDefined: typeof parsePreviewMarkdown = parsePreviewMarkdown,
): DocumentFactsInWindows {
  const projection = createPreviewVisibleTextAccumulator()
  const images: DocumentImage[] = []
  const used = new Map<string, ParsedPreviewWindow<WindowFacts>>()
  const read: ReadWindow[] = []
  const definitions = new Set<string>()

  const readWindow = (windowText: string, windowLineCount: number, isFinalWindow: boolean): ParsedPreviewWindow<WindowFacts> => {
    const seam = seamOf(projection)
    const known = used.get(windowText) ?? remembered.get(windowText)
    if (known && known.facts.isFinalWindow === isFinalWindow && known.facts.seam === seam) {
      used.set(windowText, known)
      return known
    }
    const parsed = parse(windowText, windowLineCount, isFinalWindow)
    const keep = isFinalWindow ? parsed.ranges.length : endByContent(parsed.ranges, windowText, windowLineCount)
    const ranges = parsed.ranges.slice(0, keep)
    // The final window of an empty document has a range and no node.
    const nodes = parsed.facts.slice(0, keep)
    const windowImages: DocumentImage[] = []
    collectDocumentImages(nodes, 0, windowImages)
    const windowDefinitions: string[] = []
    collectDefinitions(nodes, windowDefinitions)
    const facts = { projection: projectWindow(projection, nodes, 0), images: windowImages, seam, isFinalWindow, definitions: windowDefinitions }
    const window = { ranges, facts }
    used.set(windowText, window)
    return window
  }

  for (const { ranges, facts, sourceOffset } of splitInWindows(text, readWindow, firstChunkLines)) {
    appendWindowProjection(projection, facts.projection, sourceOffset)
    for (const image of facts.images) images.push({ ...image, from: image.from + sourceOffset, to: image.to + sourceOffset })
    for (const definition of facts.definitions) definitions.add(definition)
    read.push({ sourceOffset, facts })
    onRanges(ranges)
  }
  remembered = used
  return {
    projection: () => (definitions.size === 0 ? projection : projectUnderDefinitions(text, read, definitions, parseDefined)),
    images,
  }
}
