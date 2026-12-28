import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import { NOTE_HEADLINE_LEVEL_RULE, type HeadlineLevelRule } from '../shared/markdownHeadings'
import { parseMarkdownHeading, stripMarkdownInlineFormatting } from '@thockdown/notes/text/tableOfContentsText'

/**
 * The table of contents the toolbar writes INTO a note: a heading and a plain
 * nested list of the note's own headings, under its title. No links in either
 * direction: it is meant for a `.md` file read outside the app, where an
 * in-app link means nothing. Moving around inside the app is another
 * mechanism (anchors, and the cross-chapter Table of Contents chapter).
 *
 * The block is
 *
 *     <title>
 *
 *     ## Table of Contents
 *
 *     - Heading
 *       - Subheading
 *
 *     <rest of the note>
 *
 * and everything here is a function of the text alone, so the toolbar button
 * and the editor's own upkeep of the list (tableOfContentsUpkeep.ts) agree.
 *
 * `titleLevel` is the level the note's own title is written at (1, or 2 for a
 * chapter) and `tocLevel` the one below it, which the block's heading takes.
 * `titleLevel: null` is a note whose structure this app cannot assume (an
 * external file): its title is its first heading of any level.
 */

export interface TableOfContentsLevels {
  titleLevel: number | null
  tocLevel: number
}

/** The levels for a note written by `rule`; null for a note that has none of its own. */
export function tableOfContentsLevelsOf(rule: HeadlineLevelRule | null): TableOfContentsLevels {
  return rule
    ? { titleLevel: rule.firstLineLevel, tocLevel: rule.minOtherLevel }
    : { titleLevel: null, tocLevel: NOTE_HEADLINE_LEVEL_RULE.minOtherLevel }
}

const FENCE_LINE = /^\s{0,3}(?:`{3,}|~{3,})/

/** `visit` gets each line outside a code fence with its index, until it returns true. */
function forEachUnfencedLine(lines: readonly string[], visit: (line: string, index: number) => boolean | void): void {
  let inFence = false
  for (let index = 0; index < lines.length; index += 1) {
    if (FENCE_LINE.test(lines[index])) {
      inFence = !inFence
      continue
    }
    if (!inFence && visit(lines[index], index) === true) return
  }
}

/**
 * Deliberately not tableOfContentsText.ts's findTitleLineIndex, which means a
 * PARENT note's title and is always level 1; this block goes into any note.
 */
function findOwnTitleLineIndex(lines: readonly string[], titleLevel: number | null): number {
  let found = -1
  forEachUnfencedLine(lines, (line, index) => {
    const heading = parseMarkdownHeading(line)
    if (!heading || (titleLevel !== null && heading.level !== titleLevel)) return false
    found = index
    return true
  })
  return found
}

/** Its own heading, or the `[Table of Contents](#toc)` it was written as before the block stopped linking. */
function isTableOfContentsHeadingLine(line: string, tocLevel: number): boolean {
  const heading = parseMarkdownHeading(line)
  if (!heading || heading.level !== tocLevel) return false
  return heading.text === 'Table of Contents' || heading.text === '[Table of Contents](#toc)'
}

/** The first heading at `tocLevel` after the title, if it is the block's: where the toolbar writes it. -1 otherwise. */
function findBlockUnderTitle(lines: readonly string[], titleLevel: number | null, tocLevel: number): number {
  const titleIndex = findOwnTitleLineIndex(lines, titleLevel)
  // An external note without a title of its own: its first heading IS the block's.
  const from = titleIndex >= 0 && !(titleLevel === null && isTableOfContentsHeadingLine(lines[titleIndex], tocLevel))
    ? titleIndex + 1
    : 0
  let found = -1
  forEachUnfencedLine(lines, (line, index) => {
    if (index < from) return false
    const heading = parseMarkdownHeading(line)
    if (!heading || heading.level !== tocLevel) return false
    if (isTableOfContentsHeadingLine(line, tocLevel)) found = index
    return true
  })
  return found
}

/** The list lines below the block's heading, past one blank line: [first, past the last). */
function listBelow(lines: readonly string[], headingLine: number): [number, number] {
  const from = lines[headingLine + 1] === '' ? headingLine + 2 : headingLine + 1
  let to = from
  while (to < lines.length && isListLine(lines[to])) to += 1
  return [from, to]
}

/** An entry as the linked format wrote it, without the link. */
function unwrapLegacyEntry(line: string): string {
  return line.replace(/^(\s*- )\[([^\]]+)\]\(\$?#[^)]*\)$/, '$1$2')
}

/** The generated list of a block: its first line, and how many it has. */
export interface GeneratedList {
  start: number
  count: number
}

/**
 * The list the app wrote below `headingLine` for `outline`, the note's
 * headings: the lines that ARE that outline, all of it and in order, wherever
 * they stand before the next heading. A list that says anything else has the
 * reader's words in it (their own list of links, a note added to an entry, an
 * entry taken out) and is theirs: null. So is whatever else stands there
 * without a list. A block with nothing below it, or in a note without
 * headings, has a list of no lines.
 */
function generatedList(lines: readonly string[], headingLine: number, outline: readonly string[]): GeneratedList | null {
  if (outline.length === 0) return emptyListBelow(lines, headingLine)
  // Only the linked format's own block may hold linked entries; anywhere else they are the reader's.
  const isLegacy = parseMarkdownHeading(lines[headingLine])?.text !== 'Table of Contents'
  const isEntry = (line: string | undefined, entry: string) => (
    line !== undefined && (isLegacy ? unwrapLegacyEntry(line) : line).trim() === entry.trim()
  )
  let isEmpty = true
  for (let start = headingLine + 1; start < lines.length && !parseMarkdownHeading(lines[start]); start += 1) {
    if (lines[start].trim() === '') continue
    isEmpty = false
    if (outline.every((entry, index) => isEntry(lines[start + index], entry))) return { start, count: outline.length }
  }
  return isEmpty ? emptyListBelow(lines, headingLine) : null
}

/**
 * The line of the block's heading, -1 for none: under the title, where the
 * toolbar writes it, or further down (the reader wrote a heading above it) if
 * the list below it is the note's own headings, or there is no heading to list.
 */
function findTableOfContentsLineIndex(lines: readonly string[], titleLevel: number | null, tocLevel: number): number {
  const underTitle = findBlockUnderTitle(lines, titleLevel, tocLevel)
  if (underTitle >= 0) return underTitle
  let found = -1
  let outline: string[] | null = null
  forEachUnfencedLine(lines, (line, index) => {
    if (!isTableOfContentsHeadingLine(line, tocLevel)) return false
    outline ??= outlineLines(lines, titleLevel)
    if (generatedList(lines, index, outline)?.count !== outline.length) return false
    found = index
    return true
  })
  return found
}

export interface TableOfContentsBlock {
  /** The index of the block's heading line. */
  headingLine: number
  /** The list the app wrote below it; null when what stands there is the reader's own. */
  list: GeneratedList | null
}

/** The note's table of contents, if it has one. */
export function findTableOfContents(lines: readonly string[], { titleLevel, tocLevel }: TableOfContentsLevels): TableOfContentsBlock | null {
  const headingLine = findTableOfContentsLineIndex(lines, titleLevel, tocLevel)
  if (headingLine < 0) return null
  return { headingLine, list: generatedList(lines, headingLine, outlineLines(lines, titleLevel)) }
}

/** Whether `line` is the block's heading, and no code fence hides it. */
export function isTableOfContentsHeading(lines: readonly string[], line: number, tocLevel: number): boolean {
  let is = false
  forEachUnfencedLine(lines, (text, index) => {
    is = index === line && isTableOfContentsHeadingLine(text, tocLevel)
    return index >= line
  })
  return is
}

/** Where the list of a block without one starts. */
export function emptyListBelow(lines: readonly string[], headingLine: number): GeneratedList {
  return { start: headingLine + (lines[headingLine + 1] === '' ? 2 : 1), count: 0 }
}

/**
 * What stands in place of the lines from `fromLine` up to `toLine`
 * (exclusive) once `list` is up to date. The block stays where it is and
 * nothing else in the note is touched, so an edit anywhere else never meets
 * this one.
 */
export function updatedTableOfContentsList(
  lines: readonly string[],
  headingLine: number,
  { start, count }: GeneratedList,
  titleLevel: number | null,
): { fromLine: number; toLine: number; insert: string[] } {
  const outline = outlineLines(lines, titleLevel)
  const toLine = start + count
  if (outline.length === 0) return { fromLine: start, toLine, insert: [] }
  // A blank line on either side: none of the reader's text runs into the list.
  return {
    fromLine: start,
    toLine,
    insert: [...(start === headingLine + 1 ? [''] : []), ...outline, ...(lines[toLine] !== '' ? [''] : [])],
  }
}

/**
 * Both heading forms contain this literal, so a note without it cannot have a
 * table of contents: a necessary condition, decided by one scan without
 * allocating, which is what rules out almost every note.
 */
export const TABLE_OF_CONTENTS_LABEL = 'Table of Contents'

export function noteHasTableOfContents(
  sourceText: string,
  titleLevel: number | null,
  tocLevel: number,
  /**
   * The document already split into lines, when the caller has it (the
   * section's inline-state cache keeps exactly this array in O(edit)): the
   * toolbar asks on every keystroke.
   */
  cachedLines?: readonly string[] | null,
): boolean {
  if (!sourceText.includes(TABLE_OF_CONTENTS_LABEL)) return false
  return findTableOfContentsLineIndex(cachedLines ?? sourceText.split('\n'), titleLevel, tocLevel) >= 0
}

/** The list the block holds for these headings, one line each. */
function outlineLines(lines: readonly string[], titleLevel: number | null): string[] {
  const titleIndex = findOwnTitleLineIndex(lines, titleLevel)
  const headings: Array<{ level: number; label: string }> = []
  forEachUnfencedLine(lines, (line, index) => {
    if (index === titleIndex) return
    const heading = parseMarkdownHeading(line)
    if (!heading) return
    const label = stripMarkdownInlineFormatting(heading.text)
    if (!label || label.trim().toLowerCase() === 'table of contents') return
    headings.push({ level: heading.level, label })
  })
  const rootLevel = Math.min(...headings.map((heading) => heading.level))
  return headings.map(({ level, label }) => `${'  '.repeat(level - rootLevel)}- ${label}`)
}

/** A heading anchor-linked by the block's old format, without the link; null for any other heading, which is left alone. */
function unwrapLegacyAnchorHeading(text: string): string | null {
  const match = /^\[([^\]]+)\]\(#[^)]*\)$/.exec(text.trim())
  return match ? match[1] : null
}

function isListLine(line: string): boolean {
  return /^\s*-\s+\S/.test(line)
}

/**
 * The note without its table of contents (and with the headings the old
 * linked format wrapped unwrapped again).
 *
 * The heading goes, the blank line after it, and the generated list. Where
 * there is none, the list directly below goes, up to as many lines as there
 * are headings: the reader is switching this block off, and an old list is
 * part of it. (The editor's own upkeep leaves such a list alone.) A list below
 * the block's own is never taken.
 */
export function removeTableOfContents(
  sourceText: string,
  titleLevel: number | null = NOTE_HEADLINE_LEVEL_RULE.firstLineLevel,
  tocLevel: number = NOTE_HEADLINE_LEVEL_RULE.minOtherLevel,
): string {
  const lines = normalizeInternalText(sourceText).split('\n')
  const block = findTableOfContents(lines, { titleLevel, tocLevel })
  if (!block) return sourceText

  const [listStart, listEnd] = listBelow(lines, block.headingLine)
  const list = block.list ?? { start: listStart, count: Math.min(listEnd - listStart, outlineLines(lines, titleLevel).length) }
  const pastBlankLines = (from: number) => {
    let line = from
    while (line < lines.length && lines[line] === '') line += 1
    return line
  }
  // What the reader wrote between the heading and the list stays.
  const between = lines.slice(Math.min(pastBlankLines(block.headingLine + 1), list.start), list.start)

  return [...lines.slice(0, block.headingLine), ...between, ...lines.slice(pastBlankLines(list.start + list.count))].map((line) => {
    const heading = parseMarkdownHeading(line)
    const unwrapped = heading ? unwrapLegacyAnchorHeading(heading.text) : null
    return heading && unwrapped !== null ? `${'#'.repeat(heading.level)} ${unwrapped}` : line
  }).join('\n')
}

/** The note with a table of contents under its title (at the top when it has none). */
export function insertTableOfContentsBlock(
  sourceText: string,
  titleLevel: number | null = NOTE_HEADLINE_LEVEL_RULE.firstLineLevel,
  tocLevel: number = NOTE_HEADLINE_LEVEL_RULE.minOtherLevel,
): string {
  const lines = normalizeInternalText(sourceText).split('\n')
  const insertionIndex = findOwnTitleLineIndex(lines, titleLevel) + 1

  let beforeEnd = insertionIndex
  while (beforeEnd > 0 && lines[beforeEnd - 1] === '') beforeEnd -= 1
  let afterStart = insertionIndex
  while (afterStart < lines.length && lines[afterStart] === '') afterStart += 1

  return [
    ...lines.slice(0, beforeEnd),
    '',
    `${'#'.repeat(tocLevel)} Table of Contents`,
    '',
    ...outlineLines(lines, titleLevel),
    '',
    ...lines.slice(afterStart),
  ].join('\n')
}
