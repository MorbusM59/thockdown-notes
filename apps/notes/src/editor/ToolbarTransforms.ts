import type { EditorSelectionState, EditorTransformResult } from './EditorContract'
import { resolveLineBounds, resolveMarkdownSelectionContext } from './MarkdownContext'
import { lineStartAt } from './MarkdownTable'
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

const WORD_CHARACTERS_BEFORE = /[\p{L}\p{M}\p{N}_]+$/u
const WORD_CHARACTERS_AFTER = /^[\p{L}\p{M}\p{N}_]+/u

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

/**
 * The pair of `marker`s on the line that `[start, end)` stands between, by
 * where each begins, or null. A run of the marker's character is one if it is
 * the marker's length, or both emphases at once (`***`).
 */
function enclosingMarkers(text: string, start: number, end: number, marker: string): { open: number; close: number } | null {
  const { lineStart, lineEndExclusive } = resolveLineBounds(text, start, end)
  const runs = text.slice(lineStart, lineEndExclusive).matchAll(marker[0] === '~' ? /\\.|~+/g : /\\.|\*+/g)
  let open: number | null = null
  for (const { 0: run, index } of runs) {
    if (run[0] === '\\' || (run.length !== marker.length && run !== '***')) continue
    const from = lineStart + index
    if (from + run.length <= start) open = from + run.length - marker.length
    else if (from >= end) return open === null ? null : { open, close: from }
  }
  return null
}

/** Bold, italic and strikethrough: of the selection, or of the word the caret is in. */
export function toggleTextDecoration(text: string, selection: EditorSelectionState, format: TextDecorationFormat): EditorTransformResult {
  const marker = DECORATION_MARKERS[format]
  let { start, end } = selectionBounds(text, selection)
  if (start === end) {
    const { lineStart, lineEndExclusive } = resolveLineBounds(text, start, end)
    end += WORD_CHARACTERS_AFTER.exec(text.slice(end, lineEndExclusive))?.[0].length ?? 0
    start -= WORD_CHARACTERS_BEFORE.exec(text.slice(lineStart, start))?.[0].length ?? 0
  }

  const { inBold, inItalic, inStrikethrough } = resolveMarkdownSelectionContext(text, selectionOf(start, end)).inline
  if (format === 'bold' ? inBold : format === 'italic' ? inItalic : inStrikethrough) {
    if (isWrappedBy(text, start, end, marker, marker)) return unwrapRange(text, start, end, marker.length, marker.length)
    // Part of a longer marked passage: the passage loses its marks. Marking
    // the part again would only put more asterisks into it.
    const around = enclosingMarkers(text, start, end, marker)
    if (around) {
      const insert = text.slice(around.open + marker.length, around.close)
      return buildTransformResult(
        text,
        { from: around.open, to: around.close + marker.length, insert },
        selectionOf(start - marker.length, end - marker.length),
      )
    }
  }
  return wrapRange(text, start, end, marker, marker)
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

function headingOf(line: string): { keep: number; marker: string; level: number } {
  const keep = lineLeadLength(line)
  const marker = /^#{1,6}(?:\s+|$)/.exec(line.slice(keep))?.[0] ?? ''
  return { keep, marker, level: marker.trimEnd().length }
}

const headingEdit = (line: string, level: number): LineStartEdit => {
  const { keep, marker, level: current } = headingOf(line)
  return { keep, removed: marker.length, insert: current === level ? '' : `${'#'.repeat(level)} ` }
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

function listMarkerOf(line: string): { keep: number; marker: string; kind: ListKind | null } {
  const keep = lineLeadLength(line)
  const [marker, , checkbox] = /^(?:([-*+])\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/.exec(line.slice(keep)) ?? ['']
  return { keep, marker, kind: marker === '' ? null : /^\d/.test(marker) ? 'numbered' : checkbox ? 'checklist' : 'bulleted' }
}

/**
 * Makes the selected lines a list of `kind`, whatever list they were in, or
 * takes the markers away where every one of them has that kind's already.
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
  const nextMarker = () => (kind === 'bulleted' ? '- ' : kind === 'checklist' ? '- [ ] ' : `${number += 1}. `)

  const written = lines.filter((line) => line.trim() !== '')
  if (written.length === 0) {
    const insert = lines.map((line) => `${line}${nextMarker()}`).join('\n')
    return buildTransformResult(text, { from: lineStart, to: lineEndExclusive, insert }, collapsedSelectionAt(lineStart + insert.length))
  }

  const isAlreadyOne = written.every((line) => listMarkerOf(line).kind === kind)
  return editLineStarts(text, { start, end }, selection, (line) => {
    if (line.trim() === '') return null
    const { keep, marker, kind: current } = listMarkerOf(line)
    if (isAlreadyOne) return { keep, removed: marker.length, insert: '' }
    // An item of a checklist keeps its mark when the lines around it join it.
    if (kind === 'checklist' && current === kind) return null
    return { keep, removed: marker.length, insert: nextMarker() }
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

/**
 * A fenced code block of the selection, or the selection freed from the one
 * around it. The fences stand on lines of their own -- text behind the
 * closing one would keep it from closing, and the rest of the note would be
 * code -- and are longer than any fence in the code itself.
 */
export function toggleCodeBlock(text: string, selection: EditorSelectionState): EditorTransformResult {
  const { start, end } = selectionBounds(text, selection)
  const standing = /(?:^|\n)(`{3,})\n$/.exec(text.slice(lineStartAt(text, Math.max(0, start - 1)), start))?.[1]
  if (standing && isWrappedBy(text, start, end, `${standing}\n`, `\n${standing}`)) {
    return unwrapRange(text, start, end, standing.length + 1, standing.length + 1)
  }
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
