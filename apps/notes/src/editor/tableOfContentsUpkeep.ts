import { EditorState, type Extension, type Text, type Transaction } from '@codemirror/state'
import { computeMinimalTextReplacement } from './MinimalTextDiff'
import { noteHasTableOfContents, refreshTableOfContents, tableOfContentsEntryCount, type TableOfContentsLevels } from './noteTableOfContents'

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

/**
 * Keeps a note's table of contents (noteTableOfContents.ts) in step with its
 * headings, as part of the very edit that changed them.
 *
 * Part of the same transaction, not a correction after it: the caret is mapped
 * through both changes, one undo takes both back, and every other view of the
 * note receives one edit. As a second write it needed the caret's position
 * worked out again and left undo with a list to revert that was at once
 * rewritten.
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

    const { titleLevel, tocLevel } = levels
    const text = tr.newDoc.toString()
    if (!noteHasTableOfContents(text, titleLevel, tocLevel)) return tr

    const before = tr.startState.doc.toString()
    let entryCount: number
    if (noteHasTableOfContents(before, titleLevel, tocLevel)) {
      entryCount = tableOfContentsEntryCount(before, titleLevel)
    } else {
      // The edit brought the table of contents in: the toolbar's, a pasted or
      // a restored one is complete already, and under a heading typed by hand
      // no list is generated yet, so any list there is the reader's.
      if (refreshTableOfContents(text, titleLevel, tocLevel, tableOfContentsEntryCount(text, titleLevel)) === text) return tr
      entryCount = 0
    }

    const next = refreshTableOfContents(text, titleLevel, tocLevel, entryCount)
    if (next === text) return tr
    return [tr, { changes: computeMinimalTextReplacement(text, next), sequential: true }]
  })
}
