import { EditorState, type Extension, type Text, type Transaction } from '@codemirror/state'
import { computeMinimalTextReplacement } from './MinimalTextDiff'
import {
  findTableOfContents, isTableOfContentsHeading, TABLE_OF_CONTENTS_LABEL, updatedTableOfContentsList, type TableOfContentsLevels,
} from './noteTableOfContents'

// What a table of contents is made from: heading lines, and the code fences that hide one.
const HEADING_OR_FENCE_LINE = /^\s{0,3}(?:#{1,6}(?:\s|$)|`{3,}|~{3,})/

function touchesHeadingLine(doc: Text, from: number, to: number): boolean {
  const last = doc.lineAt(to).number
  for (let number = doc.lineAt(from).number; number <= last; number += 1) {
    if (HEADING_OR_FENCE_LINE.test(doc.line(number).text)) return true
  }
  return false
}

/**
 * Whether the edit could have changed the note's headings: it touches a
 * heading or fence line, before or after. An edit that touches neither leaves
 * every heading as it was, so this costs what was edited and rules out nearly
 * all typing.
 */
function couldChangeHeadings(tr: Transaction): boolean {
  let could = false
  tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    if (could) return
    could = touchesHeadingLine(tr.startState.doc, fromA, toA) || touchesHeadingLine(tr.newDoc, fromB, toB)
  }, true)
  return could
}

/** The document's lines, or null when it cannot have a table of contents (which rules out nearly every note without splitting it). */
function linesWithTableOfContents(doc: Text): string[] | null {
  const lines = doc.toJSON()
  return lines.some((line) => line.includes(TABLE_OF_CONTENTS_LABEL)) ? lines : null
}

/**
 * The block to bring up to date once `tr` is applied, or null: the one that
 * was there before, found again by where its heading has moved to, or one the
 * edit brought in.
 */
function blockToUpdate(tr: Transaction, lines: readonly string[], levels: TableOfContentsLevels): { headingLine: number; entryCount: number } | null {
  const linesBefore = linesWithTableOfContents(tr.startState.doc)
  const before = linesBefore && findTableOfContents(linesBefore, levels)
  if (before) {
    if (before.entryCount === null) return null
    // From the heading's first character on, so text put in front of the block is not taken for it.
    const at = tr.changes.mapPos(tr.startState.doc.line(before.headingLine + 1).from, 1)
    const headingLine = tr.newDoc.lineAt(at).number - 1
    return isTableOfContentsHeading(lines, headingLine, levels.tocLevel) ? { headingLine, entryCount: before.entryCount } : null
  }

  const found = findTableOfContents(lines, levels)
  if (!found) return null
  if (found.entryCount) return { headingLine: found.headingLine, entryCount: found.entryCount }
  // Its heading written by hand starts a list, above any the reader has there.
  // A block that only came back into view (its note's title restored) with a
  // list that agrees with no heading is left alone: whose list it is is unknown.
  const heading = tr.newDoc.line(found.headingLine + 1)
  let isWritten = false
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => { isWritten ||= fromB <= heading.to && toB >= heading.from }, true)
  return isWritten ? { headingLine: found.headingLine, entryCount: 0 } : null
}

/**
 * Keeps a note's table of contents (noteTableOfContents.ts) in step with its
 * headings, as part of the very edit that changed them.
 *
 * Part of the same transaction, not a correction after it: the caret is mapped
 * through both changes, one undo takes both back, and every other view of the
 * note receives both at once. As a second write it needed the caret's position
 * worked out again and left undo with a list to revert that was at once
 * rewritten.
 *
 * Only the list is rewritten, where it stands. Taking the block out and
 * putting it back under the title moved it past the line being typed whenever
 * that was the title or a heading above it, and the caret with it.
 *
 * `isOwnEdit` says whether the edit was made in this editor. A document being
 * handed over, or another view's edit (which carries its own upkeep), is taken
 * as it is; so are undo and redo, whose recorded changes include the list.
 */
export function createTableOfContentsUpkeep(
  readLevels: () => TableOfContentsLevels | null,
  isOwnEdit: (tr: Transaction) => boolean,
): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo') || !isOwnEdit(tr)) return tr
    const levels = readLevels()
    if (!levels || !couldChangeHeadings(tr)) return tr
    const lines = linesWithTableOfContents(tr.newDoc)
    const block = lines && blockToUpdate(tr, lines, levels)
    if (!block) return tr

    const { toLine, insert } = updatedTableOfContentsList(lines, block, levels.titleLevel)
    const from = tr.newDoc.line(block.headingLine + 1).to
    const to = tr.newDoc.line(toLine).to
    const change = computeMinimalTextReplacement(tr.newDoc.sliceString(from, to), insert.map((line) => `\n${line}`).join(''))
    if (change.from === change.to && change.insert === '') return tr
    return [tr, { changes: { from: from + change.from, to: from + change.to, insert: change.insert }, sequential: true }]
  })
}
