import { EditorSelection, EditorState, Transaction, type Extension, type SelectionRange, type Text } from '@codemirror/state'

/** Text ending right to left: in a right-to-left letter, or in a number that follows one and is laid out with it. */
const ENDS_RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF](?:[^\p{L}]*\d)?$/u
/** How far back a number's letter is looked for. */
const LOOK_BACK_CHARS = 100

/**
 * A caret behind right-to-left text at a line's end is left as it is: there
 * CodeMirror reads the new row's side as the line's right edge, and the left
 * arrow would never leave that text.
 */
function belongsToNewRow({ empty, assoc, head }: SelectionRange, doc: Text): boolean {
  if (!empty || assoc === 1) return false
  const line = doc.lineAt(head)
  if (head !== line.to) return true
  return !ENDS_RIGHT_TO_LEFT.test(doc.sliceString(Math.max(line.from, head - LOOK_BACK_CHARS), head))
}

/**
 * An edit leaves its caret on the NEW row of a wrap point.
 *
 * At a point where a line wraps, one position is both the end of the old row
 * and the start of the new one. The editor draws a caret there at the start
 * of the new row (CaretRect.ts). CodeMirror keeps the side a caret belongs to
 * as the selection's `assoc`, and reads it for Home, End, Up and Down and to
 * place the native selection. Its own typing says -1, the old row (0, no
 * side, before @codemirror/state 6.7). Left at that, a caret typed exactly to
 * the end of a row was drawn at the start of the next one while Home went to
 * the row above and End past the row it was on; and a native selection past
 * the old row's last box can shift the text sideways.
 *
 * Set in the edit's own transaction, so nothing is dispatched a second time
 * per keystroke. A caret MOVED to a wrap point keeps the side its key gave
 * it: End means the row the reader was on. So does the caret of a change made
 * elsewhere, which names neither a selection nor a user event. Undo and redo
 * bypass filters and restore the selection they recorded.
 */
export const caretSideAfterEdit: Extension = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.selection || tr.annotation(Transaction.userEvent))) return tr
  const { ranges, mainIndex } = tr.newSelection
  if (!ranges.some((range) => belongsToNewRow(range, tr.newDoc))) return tr
  return [tr, {
    selection: EditorSelection.create(
      ranges.map((range) => (belongsToNewRow(range, tr.newDoc) ? EditorSelection.cursor(range.head, 1) : range)),
      mainIndex,
    ),
    sequential: true,
  }]
})
