import { cursorLineBoundaryRight, selectLineBoundaryRight } from '@codemirror/commands'
import { EditorSelection, findClusterBreak, type SelectionRange } from '@codemirror/state'
import { Direction, type EditorView, type KeyBinding } from '@codemirror/view'

/**
 * END GOES TO THE END OF THE ROW THE CARET IS DRAWN ON: the last place on it
 * that has a box of its own, which on a wrapped row is its last character's.
 * The position behind that character is where the next row begins, and is
 * drawn there (caretSideAfterEdit.ts). CodeMirror's own End stops there, one
 * row down, and pressed again goes on to the end of the unwrapped line.
 *
 * A SELECTION goes one further where the row was broken inside a word or at a
 * hyphen: stopping in front of the last character would leave it out, where
 * at a space it leaves out only the space.
 */
function rowEnd(view: EditorView, range: SelectionRange, extend: boolean): SelectionRange {
  const line = view.state.doc.lineAt(range.head)
  // Side 1: at a wrap point the caret is drawn on the new row. The end of a
  // selection that reaches one keeps the row it was extended along.
  const { head } = view.moveToLineBoundary(EditorSelection.cursor(range.head, extend && !range.empty ? range.assoc : 1), true)
  if (head >= line.to) return EditorSelection.cursor(line.to, -1)
  if (extend && /\S/.test(line.text[head - line.from - 1] ?? ' ')) return EditorSelection.cursor(head, -1)
  return EditorSelection.cursor(line.from + findClusterBreak(line.text, head - line.from, false), 1)
}

function moveToRowEnd(view: EditorView, extend: boolean): boolean {
  const { ranges, mainIndex } = view.state.selection
  const selection = EditorSelection.create(ranges.map((range) => {
    const end = rowEnd(view, range, extend)
    return extend ? EditorSelection.range(range.anchor, end.head) : end
  }), mainIndex)
  if (!selection.eq(view.state.selection, true)) {
    view.dispatch({ selection, scrollIntoView: true, userEvent: 'select' })
  }
  return true
}

const isLeftToRight = (view: EditorView) => view.textDirectionAt(view.state.selection.main.head) === Direction.LTR

/** End, and the Mac's Command and right arrow, which is its End where text runs left to right. */
export const rowEndKeymap: readonly KeyBinding[] = [
  { key: 'End', run: (view) => moveToRowEnd(view, false), shift: (view) => moveToRowEnd(view, true), preventDefault: true },
  {
    mac: 'Cmd-ArrowRight',
    run: (view) => (isLeftToRight(view) ? moveToRowEnd(view, false) : cursorLineBoundaryRight(view)),
    shift: (view) => (isLeftToRight(view) ? moveToRowEnd(view, true) : selectLineBoundaryRight(view)),
    preventDefault: true,
  },
]
