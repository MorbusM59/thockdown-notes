import { normalizeInternalText } from './TextPolicy'
import { NOTE_HEADLINE_LEVEL_RULE, type HeadlineLevelRule } from '../shared/markdownHeadings'
import { parseMarkdownHeading, stripMarkdownInlineFormatting } from '../shared/tableOfContentsText'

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

/** The line of the block's heading: the first heading at `tocLevel` after the title, if it is that; -1 otherwise. */
function findTableOfContentsLineIndex(lines: readonly string[], titleLevel: number | null, tocLevel: number): number {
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

/**
 * Both heading forms contain this literal, so a note without it cannot have a
 * table of contents: a necessary condition, decided by one scan without
 * allocating, which is what rules out almost every note.
 */
const TABLE_OF_CONTENTS_LABEL = 'Table of Contents'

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

/** How many entries the note's table of contents has when it is up to date. */
export function tableOfContentsEntryCount(sourceText: string, titleLevel: number | null): number {
  return outlineLines(sourceText.split('\n'), titleLevel).length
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
 * Only what was generated goes: the heading, the blank line after it, and at
 * most `entryCount` list lines directly below. A blank line ends the list, and
 * the count bounds it where the blank line is gone, so a list the reader wrote
 * under the block is never taken for part of it. The count is the note's own
 * number of headings unless the caller knows better (the editor's upkeep
 * passes the number from BEFORE the edit it is following).
 */
export function removeTableOfContents(
  sourceText: string,
  titleLevel: number | null = NOTE_HEADLINE_LEVEL_RULE.firstLineLevel,
  tocLevel: number = NOTE_HEADLINE_LEVEL_RULE.minOtherLevel,
  entryCount: number = tableOfContentsEntryCount(sourceText, titleLevel),
): string {
  const lines = normalizeInternalText(sourceText).split('\n')
  const blockStart = findTableOfContentsLineIndex(lines, titleLevel, tocLevel)
  if (blockStart < 0) return sourceText

  let blockEnd = blockStart + 1
  if (lines[blockEnd] === '') blockEnd += 1
  for (let taken = 0; taken < entryCount && blockEnd < lines.length && isListLine(lines[blockEnd]); taken += 1) blockEnd += 1
  while (blockEnd < lines.length && lines[blockEnd] === '') blockEnd += 1

  return [...lines.slice(0, blockStart), ...lines.slice(blockEnd)].map((line) => {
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

/** The note with its table of contents brought up to date; `entryCount` as for removeTableOfContents. */
export function refreshTableOfContents(sourceText: string, titleLevel: number | null, tocLevel: number, entryCount: number): string {
  return insertTableOfContentsBlock(removeTableOfContents(sourceText, titleLevel, tocLevel, entryCount), titleLevel, tocLevel)
}
