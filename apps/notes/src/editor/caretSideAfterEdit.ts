import { EditorSelection, EditorState, type Extension } from '@codemirror/state'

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
 * it: End means the row the reader was on. Undo and redo bypass filters and
 * restore the selection they recorded.
 */
export const caretSideAfterEdit: Extension = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.selection) return tr
  const { ranges, mainIndex } = tr.selection
  if (!ranges.some((range) => range.empty && range.assoc !== 1)) return tr
  return [tr, {
    selection: EditorSelection.create(
      ranges.map((range) => (range.empty ? EditorSelection.cursor(range.head, 1) : range)),
      mainIndex,
    ),
    sequential: true,
  }]
})
