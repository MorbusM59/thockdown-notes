import type { EditorSelectionState, EditorTransformResult } from './EditorContract'
import { isOffsetInFencedCodeBlock, resolveLineBounds, resolveMarkdownSelectionContext } from './MarkdownContext'
import { lineStartAt } from '../text/MarkdownTable'
import type { MdastAstNode } from '../text/mdastShape'
import { parsePreviewPassage, PREVIEW_PASSAGE_MAX } from '../text/previewParser'
import { readFenceTokenAt } from './textScanning'
import { buildTransformResult, collapsedSelectionAt } from './TransformResult'

/**
 * What the formatting toolbar and the markdown shortcuts do to a note's text:
 * pure transforms of text and selection, so both routes run the same code and
 * a test can ask about any of it. The table button's is in
 * MarkdownTableTransforms.ts, the table of contents' in noteTableOfContents.ts.
 */

export type TextDecorationFormat = 'bold' | 'italic' | 'strikethrough'

/** Each format's marker, the same on both sides. */
const DECORATION_MARKERS: Record<TextDecorationFormat, string> = { bold: '**', italic: '*', strikethrough: '~~' }

/** What each format's passage is called in the parsed text. */
const DECORATION_NODES: Record<TextDecorationFormat, string> = { bold: 'strong', italic: 'emphasis', strikethrough: 'delete' }

const WORD_CHARACTER = /[\p{L}\p{M}\p{N}_]/u
const WORD_CHARACTERS_AFTER = /[\p{L}\p{M}\p{N}_]*/uy

/** The word `offset` stands in or beside, as far as its characters reach; `offset` alone between words. */
function wordAround(text: string, offset: number): { start: number; end: number } {
  WORD_CHARACTERS_AFTER.lastIndex = offset
  WORD_CHARACTERS_AFTER.test(text)
  const end = WORD_CHARACTERS_AFTER.lastIndex
  let start = offset
  while (start > 0) {
    const before = start - (start > 1 && /[\uDC00-\uDFFF]/.test(text[start - 1]) ? 2 : 1)
    if (!WORD_CHARACTER.test(text.slice(before, start))) break
    start = before
  }
  // An underscore joins words; at a word's edge it is a mark (`__word__`).
  let to = end
  while (to > offset && text[to - 1] === '_') to -= 1
  while (start < offset && text[start] === '_') start += 1
  return { start, end: to }
}

function selectionBounds(text: string, selection: EditorSelectionState): { start: number; end: number } {
  const start = Math.max(0, Math.min(selection.start, text.length))
  return { start, end: Math.max(start, Math.min(selection.end, text.length)) }
}

function selectionOf(anchor: number, focus: number): EditorSelectionState {
  return { anchor, focus, start: Math.min(anchor, focus), end: Math.max(anchor, focus), isCollapsed: anchor === focus }
}

/** `[start, end)` replaced by itself between `open` and `close`, the text (or `placeholder`, where there is none) selected. */
function wrapRange(text: string, start: number, end: number, open: string, close: string, placeholder = ''): EditorTransformResult {
  const inner = start === end ? placeholder : text.slice(start, end)
  const from = start + open.length
  return buildTransformResult(text, { from: start, to: end, insert: `${open}${inner}${close}` }, selectionOf(from, from + inner.length))
}

/** The markers of lengths `open` and `close` standing directly around `[start, end)` taken away. */
function unwrapRange(text: string, start: number, end: number, open: number, close: number): EditorTransformResult {
  const from = start - open
  return buildTransformResult(text, { from, to: end + close, insert: text.slice(start, end) }, selectionOf(from, from + end - start))
}

const isWrappedBy = (text: string, start: number, end: number, open: string, close: string): boolean => (
  text.slice(Math.max(0, start - open.length), start) === open && text.startsWith(close, end)
)

/** `[text](target)`, `` `code` `` and the like: added around the selection, or taken away where they already stand around it. */
export function toggleWrappedMarker(text: string, selection: EditorSelectionState, open: string, close: string, placeholder: string): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  return isWrappedBy(text, start, end, open, close)
    ? unwrapRange(text, start, end, open.length, close.length)
    : wrapRange(text, start, end, open, close, placeholder)
}

/** The paragraph around `[start, end)`: its lines up to the nearest blank ones, or null where that is a long way. */
function paragraphAround(text: string, start: number, end: number): { from: number; to: number } | null {
  let { lineStart: from, lineEndExclusive: to } = resolveLineBounds(text, start, end)
  while (from > 0 && to - from <= PREVIEW_PASSAGE_MAX) {
    const above = lineStartAt(text, from - 1)
    if (text.slice(above, from).trim() === '') break
    from = above
  }
  while (to < text.length && to - from <= PREVIEW_PASSAGE_MAX) {
    const lineEnd = text.indexOf('\n', to + 1)
    const below = lineEnd === -1 ? text.length : lineEnd
    if (text.slice(to, below).trim() === '') break
    to = below
  }
  return to - from <= PREVIEW_PASSAGE_MAX ? { from, to } : null
}

/**
 * `text` read as a passage of its own. The first line's indentation is left
 * out of every line, as far as each has it: the list item it belongs to is not
 * part of the passage, and without one four spaces would make it code.
 * `sourceOffset` says where a place in what was parsed stands in `text`.
 */
function parseUnindented(text: string): { root: MdastAstNode; sourceOffset: (offset: number) => number } | null {
  const indent = /^[ \t]*/.exec(text)![0].length
  const lines: { start: number; removed: number }[] = []
  let removed = 0
  let start = 0
  const unindented = text.split('\n').map((line) => {
    const kept = line.slice(Math.min(indent, /^[ \t]*/.exec(line)![0].length))
    removed += line.length - kept.length
    lines.push({ start, removed })
    start += kept.length + 1
    return kept
  }).join('\n')
  const root = parsePreviewPassage(unindented)
  return root && { root, sourceOffset: (offset) => offset + (lines.filter((line) => line.start <= offset).pop()?.removed ?? 0) }
}

interface MarkedPassage { from: number; contentFrom: number; contentTo: number; to: number }

/** How long the marks of the passage at `from` are, on either side. */
function markLength(text: string, from: number, format: TextDecorationFormat | 'inlineCode'): number {
  if (format === 'inlineCode') return /^`+/.exec(text.slice(from, from + 100))?.[0].length ?? 1
  return format === 'strikethrough' && text[from + 1] !== '~' ? 1 : DECORATION_MARKERS[format].length
}

/** The innermost passage of `format` that holds all of `[start, end)` between its marks, as the render view reads the paragraph. */
function markedPassageAround(text: string, start: number, end: number, format: TextDecorationFormat | 'inlineCode'): MarkedPassage | null {
  const paragraph = paragraphAround(text, start, end)
  const parsed = paragraph && parseUnindented(text.slice(paragraph.from, paragraph.to))
  if (!parsed || isOffsetInFencedCodeBlock(text, start, null)) return null
  let found: MarkedPassage | null = null
  const visit = (node: MdastAstNode) => {
    const from = paragraph.from + parsed.sourceOffset(node.position?.start?.offset ?? 0)
    const to = paragraph.from + parsed.sourceOffset(node.position?.end?.offset ?? 0)
    if (from > start || to < end) return
    if (node.type === (format === 'inlineCode' ? format : DECORATION_NODES[format])) {
      // Its marks' length, not its first child's position: an e-mail address found in the text has none.
      const length = markLength(text, from, format)
      const contentFrom = from + length
      const contentTo = to - length
      if (contentFrom <= start && contentTo >= end) found = { from, contentFrom, contentTo, to }
    }
    node.children?.forEach(visit)
  }
  visit(parsed.root)
  return found
}

/**
 * Marks the render view does not read as marks, and a reader means as such:
 * they hold nothing yet (the button was just pressed), or spaces at their edges.
 */
function isMarkedAsTyped(text: string, start: number, end: number, format: TextDecorationFormat): boolean {
  if (start < end) {
    const { inBold, inItalic, inStrikethrough } = resolveMarkdownSelectionContext(text, selectionOf(start, end)).inline
    return format === 'bold' ? inBold : format === 'italic' ? inItalic : inStrikethrough
  }
  const mark = DECORATION_MARKERS[format][0]
  let before = 0
  while (before < 4 && text[start - before - 1] === mark) before += 1
  let after = 0
  while (after < 4 && text[end + after] === mark) after += 1
  return before === after && (before === DECORATION_MARKERS[format].length || (mark === '*' && before === 3))
}

/** Bold, italic and strikethrough: of the selection, or of the word the caret is in. */
export function toggleTextDecoration(text: string, selection: EditorSelectionState, format: TextDecorationFormat): EditorTransformResult {
  const marker = DECORATION_MARKERS[format]
  let { start, end } = selectionBounds(text, selection)
  if (start === end) ({ start, end } = wordAround(text, start))

  // Part of a longer marked passage: the passage loses its marks. Marking the
  // part again would only put more asterisks into it.
  const passage = markedPassageAround(text, start, end, format)
  if (passage) {
    const shift = passage.from - passage.contentFrom
    const insert = text.slice(passage.contentFrom, passage.contentTo)
    return buildTransformResult(text, { from: passage.from, to: passage.to, insert }, selectionOf(start + shift, end + shift))
  }
  if (isMarkedAsTyped(text, start, end, format) && isWrappedBy(text, start, end, marker, marker)) return unwrapRange(text, start, end, marker.length, marker.length)
  return wrapRange(text, start, end, marker, marker)
}

/** Inline code: of the selection, or taken off the code around it. */
export function toggleInlineCode(text: string, selection: EditorSelectionState): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  const passage = markedPassageAround(text, start, end, 'inlineCode')
  if (!passage) {
    // Two marks with nothing between them yet are the button's own; around
    // text the paragraph would have read them as code.
    return start === end ? toggleWrappedMarker(text, selection, '`', '`', 'code') : wrapRange(text, start, end, '`', '`')
  }
  const content = text.slice(passage.contentFrom, passage.contentTo)
  return replaceKeepingPlace(text, passage, /^ [^]*[^ ][^]* $/.test(content) ? 1 : 0, selection)
}

/** `passage` without its marks, and without `padding` spaces inside them, which are theirs; the selection keeps its place in what is left. */
function replaceKeepingPlace(text: string, passage: MarkedPassage, padding: number, selection: EditorSelectionState): EditorTransformResult {
  const contentFrom = passage.contentFrom + padding
  const contentTo = passage.contentTo - padding
  const place = (offset: number) => passage.from + Math.max(contentFrom, Math.min(offset, contentTo)) - contentFrom
  return buildTransformResult(
    text,
    { from: passage.from, to: passage.to, insert: text.slice(contentFrom, contentTo) },
    selectionOf(place(selection.anchor), place(selection.focus)),
  )
}

/** A change to how a line begins: `removed` characters after the first `keep` give way to `insert`. */
interface LineStartEdit { keep: number; removed: number; insert: string }

/**
 * Changes how each line that `range` touches begins. Every line rewritten
 * lies in one block, so that block is the edit. The selection keeps its place
 * in the text of the lines: at a line's end it stays at the end, in what a
 * line begins with it stays at its column as far as the new beginning goes.
 */
function editLineStarts(
  text: string,
  range: { start: number; end: number },
  selection: EditorSelectionState,
  editOf: (line: string) => LineStartEdit | null,
): EditorTransformResult {
  const { lineStart, lineEndExclusive } = resolveLineBounds(text, range.start, range.end)
  let from = lineStart
  let shift = 0
  const lines = text.slice(lineStart, lineEndExclusive).split('\n').map((line) => {
    const { keep, removed, insert } = editOf(line) ?? { keep: 0, removed: 0, insert: '' }
    const entry = { from, to: from + line.length, shiftBefore: shift, contentFrom: from + keep + removed, newStart: keep + insert.length, next: line.slice(0, keep) + insert + line.slice(keep + removed) }
    shift += insert.length - removed
    from += line.length + 1
    return entry
  })
  const place = (offset: number) => {
    const clamped = Math.max(0, Math.min(offset, text.length))
    if (clamped < lineStart) return clamped
    const line = lines.find(({ to }) => clamped <= to)
    if (!line) return clamped + shift
    const start = line.from + line.shiftBefore
    if (clamped === line.to) return start + line.next.length
    return start + (clamped <= line.contentFrom
      ? Math.min(clamped - line.from, line.newStart)
      : line.newStart + clamped - line.contentFrom)
  }
  return buildTransformResult(
    text,
    { from: lineStart, to: lineEndExclusive, insert: lines.map(({ next }) => next).join('\n') },
    selectionOf(place(selection.anchor), place(selection.focus)),
  )
}

/** What a line begins with before its own text: indentation and quote marks. */
const lineLeadLength = (line: string): number => /^\s*(?:>\s*)*/.exec(line)![0].length

/**
 * A line's heading marker with the space around it. Indentation goes with it,
 * since four spaces in front would make the heading a code block; quote marks
 * (`quoted`) stay in front.
 */
function headingOf(line: string): { keep: number; removed: number; quoted: boolean; level: number } {
  const [, quotes, space, marker = ''] = /^((?:\s*>)*)(\s*)(#{1,6}(?:\s+|$))?/.exec(line)!
  return { keep: quotes.length, removed: space.length + marker.length, quoted: quotes !== '', level: marker.trimEnd().length }
}

const headingEdit = (line: string, level: number): LineStartEdit => {
  const { keep, removed, quoted, level: current } = headingOf(line)
  return { keep, removed, insert: (quoted ? ' ' : '') + (current === level ? '' : `${'#'.repeat(level)} `) }
}

/** Makes each selected line a heading of `level`, or plain text where it is one. */
export function applyHeadingLevel(text: string, selection: EditorSelectionState, level: number): EditorTransformResult {
  return editLineStarts(text, selectionBounds(text, selection), selection, (line) => headingEdit(line, level))
}

/** The caret's line becomes a heading of the level of the last one above it (`fallbackLevel` where there is none), or plain text. */
export function toggleLineHeading(text: string, selection: EditorSelectionState, fallbackLevel: number): EditorTransformResult {
  const caret = Math.max(0, Math.min(selection.focus, text.length))
  return editLineStarts(text, { start: caret, end: caret }, selection, (line) => {
    let level = headingOf(line).level
    for (let from = lineStartAt(text, caret); level === 0 && from > 0;) {
      const above = lineStartAt(text, from - 1)
      level = headingOf(text.slice(above, from - 1)).level
      from = above
    }
    return headingEdit(line, level || fallbackLevel)
  })
}

export type ListKind = 'bulleted' | 'numbered' | 'checklist'

/** `checkbox` is a numbered item's too: `1. [x] done` is one, ticked. */
function listMarkerOf(line: string): { keep: number; length: number; kind: ListKind | null; checkbox: string } {
  const keep = lineLeadLength(line)
  const [all, digit, checkbox = ''] = /^(?:[-*+]|(\d)+[.)])\s+(\[[ xX]\]\s+)?/.exec(line.slice(keep)) ?? ['']
  return { keep, length: all.length, kind: all === '' ? null : digit ? 'numbered' : checkbox ? 'checklist' : 'bulleted', checkbox }
}

/**
 * Makes the selected lines a list of `kind`, whatever list they were in, or
 * takes the markers away where every one of them has that kind's already. A
 * ticked item stays ticked where the new kind has a box for it.
 * Blank lines are the gaps between paragraphs and stay as they are, neither
 * marked nor counted -- unless there is nothing else, most often a caret on an
 * empty line: then the button can only mean "start a list here", and the
 * caret goes behind the marker, ready to type the item.
 */
export function toggleList(text: string, selection: EditorSelectionState, kind: ListKind): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  const { lineStart, lineEndExclusive } = resolveLineBounds(text, start, end)
  const lines = text.slice(lineStart, lineEndExclusive).split('\n')
  let number = 0
  const nextMarker = (checkbox = '') => (
    kind === 'bulleted' ? '- ' : kind === 'checklist' ? `- ${checkbox || '[ ] '}` : `${number += 1}. ${checkbox}`
  )

  const written = lines.filter((line) => line.trim() !== '')
  if (written.length === 0) {
    const insert = lines.map((line) => `${line}${nextMarker()}`).join('\n')
    return buildTransformResult(text, { from: lineStart, to: lineEndExclusive, insert }, collapsedSelectionAt(lineStart + insert.length))
  }

  const isAlreadyOne = written.every((line) => listMarkerOf(line).kind === kind)
  return editLineStarts(text, { start, end }, selection, (line) => {
    if (line.trim() === '') return null
    const { keep, length, checkbox } = listMarkerOf(line)
    return { keep, removed: length, insert: isAlreadyOne ? '' : nextMarker(checkbox) }
  })
}

const QUOTE_MARKER = /^>\s?/

/** Quotes the selected lines, or takes one level of quoting away where all of them are quoted. */
export function toggleBlockquoteLines(text: string, selection: EditorSelectionState): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  const { lineStart, lineEndExclusive } = resolveLineBounds(text, start, end)
  const isQuoted = text.slice(lineStart, lineEndExclusive).split('\n').every((line) => line.trim() === '' || QUOTE_MARKER.test(line))
  return editLineStarts(text, { start, end }, selection, (line) => {
    if (line.trim() === '') return null
    return isQuoted
      ? { keep: 0, removed: QUOTE_MARKER.exec(line)?.[0].length ?? 0, insert: '' }
      : { keep: 0, removed: 0, insert: '> ' }
  })
}

/** The fenced block whose code holds `[start, end)`, or whose fences the caret is in; one never closed runs to the end. */
function fencedBlockAround(text: string, start: number, end: number): MarkedPassage | null {
  let open: { from: number; contentFrom: number; char: string; length: number } | null = null
  const holding = (contentTo: number, to: number): MarkedPassage | null => {
    if (!open) return null
    const block = { from: open.from, contentFrom: open.contentFrom, contentTo: Math.max(open.contentFrom, contentTo), to }
    const holds = start === end ? start >= block.from && start <= block.to && isOffsetInFencedCodeBlock(text, start, null) : start >= block.contentFrom && end <= block.contentTo
    return holds ? block : null
  }
  for (let line = 0; line <= text.length;) {
    const next = text.indexOf('\n', line)
    const lineEnd = next === -1 ? text.length : next
    const token = readFenceTokenAt(text, line, lineEnd)
    if (open === null) {
      if (line > end) return null
      if (token) open = { from: line, contentFrom: Math.min(lineEnd + 1, text.length), char: token.char, length: token.length }
    } else if (token && token.isBare && token.char === open.char && token.length >= open.length) {
      const block = holding(line - 1, lineEnd)
      if (block) return block
      open = null
    }
    line = lineEnd + 1
  }
  return holding(text.length, text.length)
}

/**
 * A fenced code block of the selection, or the code freed from the one
 * around it. The fences stand on lines of their own -- text behind the
 * closing one would keep it from closing, and the rest of the note would be
 * code -- and are longer than any fence in the code itself.
 */
export function toggleCodeBlock(text: string, selection: EditorSelectionState): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  const block = fencedBlockAround(text, start, end)
  if (block) return replaceKeepingPlace(text, block, 0, selection)
  const fences = text.slice(start, end).match(/`{3,}/g) ?? []
  const fence = '`'.repeat(fences.reduce((length, run) => Math.max(length, run.length + 1), 3))
  const before = start > 0 && text[start - 1] !== '\n' ? '\n' : ''
  const after = end < text.length && text[end] !== '\n' ? '\n' : ''
  return wrapRange(text, start, end, `${before}${fence}\n`, `\n${fence}${after}`, 'code')
}

/**
 * A rule on a line of its own, in place of the selection. Under a line of
 * text it leaves a blank one between: dashes directly below text do not draw
 * a rule, they make the text a heading.
 */
export function insertHorizontalRule(text: string, selection: EditorSelectionState): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  const lineFrom = lineStartAt(text, start)
  const startsLine = lineFrom === start
  const above = startsLine && start > 0 ? text.slice(lineStartAt(text, start - 1), start - 1) : text.slice(lineFrom, start)
  const before = `${startsLine ? '' : '\n'}${above.trim() === '' ? '' : '\n'}`
  const after = end < text.length && text[end] !== '\n' ? '\n' : ''
  const insert = `${before}---${after}`
  return buildTransformResult(text, { from: start, to: end, insert }, collapsedSelectionAt(start + insert.length))
}
