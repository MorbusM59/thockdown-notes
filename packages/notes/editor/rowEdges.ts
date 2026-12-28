import { cursorLineBoundaryLeft, cursorLineBoundaryRight, selectLineBoundaryLeft, selectLineBoundaryRight } from '@codemirror/commands'
import { EditorSelection, findClusterBreak, type SelectionRange } from '@codemirror/state'
import { Direction, type EditorView, type KeyBinding } from '@codemirror/view'

/**
 * HOME AND END STAY ON THE ROW THE CARET IS DRAWN ON, however often they are
 * pressed. CodeMirror's own go on to the ends of the unwrapped line.
 */

/**
 * Where to look for the row's edges from. Side 1: at a wrap point the caret is
 * drawn on the new row (caretSideAfterEdit.ts). The end of a selection that
 * reaches one keeps the row it was extended along.
 */
function placeOnRow(range: SelectionRange, extend: boolean): SelectionRange {
  return EditorSelection.cursor(range.head, extend && !range.empty ? range.assoc : 1)
}

/** The row's first character; on an indented line's first row the text behind the indent, and pressed again the indent. */
function rowStart(view: EditorView, range: SelectionRange, extend: boolean): SelectionRange {
  const line = view.state.doc.lineAt(range.head)
  const { head } = view.moveToLineBoundary(placeOnRow(range, extend), false)
  if (head > line.from) return EditorSelection.cursor(head, 1)
  const text = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0)
  return EditorSelection.cursor(range.head === text ? line.from : text, 1)
}

/**
 * The last place on the row that has a box of its own, which on a wrapped row
 * is its last character's. The position behind that character is where the
 * next row begins, and is drawn there.
 *
 * A SELECTION goes one further where the row was broken inside a word or at a
 * hyphen: stopping in front of the last character would leave it out, where
 * at a space it leaves out only the space.
 */
function rowEnd(view: EditorView, range: SelectionRange, extend: boolean): SelectionRange {
  const line = view.state.doc.lineAt(range.head)
  const { head } = view.moveToLineBoundary(placeOnRow(range, extend), true)
  if (head >= line.to) return EditorSelection.cursor(line.to, -1)
  if (extend && /\S/.test(line.text[head - line.from - 1] ?? ' ')) return EditorSelection.cursor(head, -1)
  return EditorSelection.cursor(line.from + findClusterBreak(line.text, head - line.from, false), 1)
}

type RowEdge = typeof rowStart

function moveTo(view: EditorView, edge: RowEdge, extend: boolean): boolean {
  const { ranges, mainIndex } = view.state.selection
  const selection = EditorSelection.create(ranges.map((range) => {
    const place = edge(view, range, extend)
    return extend ? EditorSelection.range(range.anchor, place.head) : place
  }), mainIndex)
  if (!selection.eq(view.state.selection, true)) {
    view.dispatch({ selection, scrollIntoView: true, userEvent: 'select' })
  }
  return true
}

const isLeftToRight = (view: EditorView) => view.textDirectionAt(view.state.selection.main.head) === Direction.LTR

const plainKey = (key: string, edge: RowEdge): KeyBinding => ({
  key, run: (view) => moveTo(view, edge, false), shift: (view) => moveTo(view, edge, true), preventDefault: true,
})

/** The Mac's Command and an arrow, which are its Home and End where text runs left to right. */
const macKey = (mac: string, edge: RowEdge, move: (view: EditorView) => boolean, select: (view: EditorView) => boolean): KeyBinding => ({
  mac,
  run: (view) => (isLeftToRight(view) ? moveTo(view, edge, false) : move(view)),
  shift: (view) => (isLeftToRight(view) ? moveTo(view, edge, true) : select(view)),
  preventDefault: true,
})

export const rowEdgeKeymap: readonly KeyBinding[] = [
  plainKey('Home', rowStart),
  plainKey('End', rowEnd),
  macKey('Cmd-ArrowLeft', rowStart, cursorLineBoundaryLeft, selectLineBoundaryLeft),
  macKey('Cmd-ArrowRight', rowEnd, cursorLineBoundaryRight, selectLineBoundaryRight),
]
