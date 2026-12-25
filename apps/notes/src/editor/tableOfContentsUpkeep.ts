import { EditorState, type Extension, type Text, type Transaction } from '@codemirror/state'
import { computeMinimalTextReplacement } from './MinimalTextDiff'
import {
  emptyListBelow, findTableOfContents, isTableOfContentsHeading, TABLE_OF_CONTENTS_LABEL, updatedTableOfContentsList,
  type GeneratedList, type TableOfContentsLevels,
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

/** The document's lines, or null when it cannot have a table of contents. */
function linesWithTableOfContents(doc: Text): string[] | null {
  const lines = doc.toJSON()
  return lines.some((line) => line.includes(TABLE_OF_CONTENTS_LABEL)) ? lines : null
}

/**
 * Whether the edited document can have a table of contents: the text before
 * the edit names one, or a line the edit left does. Rules out nearly every
 * note without splitting it into lines, which costs the whole document.
 */
function couldHaveTableOfContents(tr: Transaction, textBefore: string): boolean {
  if (textBefore.includes(TABLE_OF_CONTENTS_LABEL)) return true
  let could = false
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    could ||= tr.newDoc.sliceString(tr.newDoc.lineAt(fromB).from, tr.newDoc.lineAt(toB).to).includes(TABLE_OF_CONTENTS_LABEL)
  }, true)
  return could
}

/**
 * The block to bring up to date once `tr` is applied, or null: the one that
 * was there before, its heading and its list found again by where they have
 * moved to, or one the edit brought in.
 */
function blockToUpdate(tr: Transaction, lines: readonly string[], levels: TableOfContentsLevels): { headingLine: number; list: GeneratedList } | null {
  const linesBefore = linesWithTableOfContents(tr.startState.doc)
  const before = linesBefore && findTableOfContents(linesBefore, levels)
  if (before) {
    if (!before.list) return null
    // From a line's first character on, so text put in front of it is not taken for it.
    const lineNow = (line: number) => tr.newDoc.lineAt(tr.changes.mapPos(tr.startState.doc.line(line + 1).from, 1)).number - 1
    const headingLine = lineNow(before.headingLine)
    if (!isTableOfContentsHeading(lines, headingLine, levels.tocLevel)) return null
    const { start, count } = before.list
    if (count === 0) return { headingLine, list: emptyListBelow(lines, headingLine) }
    const list = { start: lineNow(start), count }
    // An edit that also changed the list itself has made it the reader's.
    const isUntouched = linesBefore.slice(start, start + count).every((line, index) => lines[list.start + index] === line)
    return isUntouched ? { headingLine, list } : null
  }

  const found = findTableOfContents(lines, levels)
  if (!found) return null
  if (found.list?.count) return { headingLine: found.headingLine, list: found.list }
  // Its heading written by hand starts a list, above any the reader has there.
  // A block that only came back into view (its note's title restored) with a
  // list that is not its headings is left alone: whose list it is is unknown.
  const heading = tr.newDoc.line(found.headingLine + 1)
  let isWritten = false
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => { isWritten ||= fromB <= heading.to && toB >= heading.from }, true)
  return isWritten ? { headingLine: found.headingLine, list: emptyListBelow(lines, found.headingLine) } : null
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
 * Only the list is rewritten, where it stands, and only one that is exactly
 * what the app wrote: a list the reader has put a word of their own into, or
 * taken an entry out of, is theirs from then on. Taking the block out and
 * putting it back under the title moved it past the line being typed whenever
 * that was the title or a heading above it, and the caret with it.
 *
 * `isOwnEdit` says whether the edit was made in this editor. A document being
 * handed over, or another view's edit (which carries its own upkeep), is taken
 * as it is; so are undo and redo, whose recorded changes include the list.
 *
 * `readTextBefore` gives the text the edit was made to, where the caller
 * already holds it as a string.
 */
export function createTableOfContentsUpkeep(
  readLevels: () => TableOfContentsLevels | null,
  isOwnEdit: (tr: Transaction) => boolean,
  readTextBefore: (tr: Transaction) => string = (tr) => tr.startState.doc.toString(),
): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo') || !isOwnEdit(tr)) return tr
    const levels = readLevels()
    if (!levels || !couldChangeHeadings(tr) || !couldHaveTableOfContents(tr, readTextBefore(tr))) return tr
    const lines = linesWithTableOfContents(tr.newDoc)
    const block = lines && blockToUpdate(tr, lines, levels)
    if (!block) return tr

    const { fromLine, toLine, insert } = updatedTableOfContentsList(lines, block.headingLine, block.list, levels.titleLevel)
    // Whole lines with the break before them: there is always one, the heading's at the latest.
    const from = tr.newDoc.line(fromLine).to
    const to = tr.newDoc.line(toLine).to
    const change = computeMinimalTextReplacement(tr.newDoc.sliceString(from, to), insert.map((line) => `\n${line}`).join(''))
    if (change.from === change.to && change.insert === '') return tr
    return [tr, { changes: { from: from + change.from, to: from + change.to, insert: change.insert }, sequential: true }]
  })
}
