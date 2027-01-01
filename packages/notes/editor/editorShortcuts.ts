import { ARROWS_LR, ARROWS_UD, matchChord, withModifiers, type KeyChord, type KeyEventLike } from '@thockdown/interaction/shortcuts'

// The keys the editor itself acts on, in every app that has one. An app that
// tells the reader about its keys builds its table from these (the desktop's
// is `apps/notes/src/shared/keyboardShortcuts.ts`, which adds the labels), so
// the key that does something and the key the reader is told are one fact.
//
// Not here: what CodeMirror's own keymaps bind (undo, redo, word movement) and
// what an app does around the editor (find, link prompts, switching slots).
export const EDITOR_SHORTCUTS = {
  bold: [{ key: 'b', ctrl: true }],
  italic: [{ key: 'i', ctrl: true }],
  strikethrough: [{ key: 'x', ctrl: true, shift: true }],
  heading: [{ key: 't', ctrl: true }],
  bulletedList: [{ key: 'u', ctrl: true }],
  numberedList: [{ key: 'o', ctrl: true }],
  smartPaste: [{ key: 'v', ctrl: 'or-meta', shift: true }],
  jumpVertical: withModifiers(ARROWS_UD, { ctrl: true }),
  // CodeMirror deletes the word; the editor only offers this chord to a table
  // first (at the start of a cell it takes the previous cell's word).
  deleteWord: [{ key: 'Backspace', ctrl: true }],
  tableEmptyCell: [{ key: 'Backspace', shift: true }],
  tableDeleteColumn: [{ key: 'Backspace', ctrl: true, shift: true }],
  tableMove: withModifiers([...ARROWS_LR, ...ARROWS_UD], { ctrl: true, shift: true }),
} as const satisfies Record<string, readonly KeyChord[]>

export type EditorShortcutId = keyof typeof EDITOR_SHORTCUTS

export function matchEditorShortcut(event: KeyEventLike, id: EditorShortcutId): KeyChord | null {
  return matchChord(event, EDITOR_SHORTCUTS[id])
}
