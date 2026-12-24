import { EditorSelection, EditorState, Transaction } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { caretSideAfterEdit } from './caretSideAfterEdit'

// A bare range given as a transaction's selection loses its side; a whole
// selection keeps it.
const caretAt = (pos: number, side: number) => EditorSelection.create([EditorSelection.cursor(pos, side)])

const stateWith = (doc: string, caret: number) => EditorState.create({
  doc, selection: EditorSelection.cursor(caret), extensions: [caretSideAfterEdit],
})

describe('caretSideAfterEdit', () => {
  it('puts a typed caret on the side after it, in the edit itself', () => {
    const state = stateWith('abc', 3)
    const tr = state.update(state.replaceSelection('d'), { userEvent: 'input.type' })
    expect(tr.state.doc.toString()).toBe('abcd')
    expect(tr.state.selection.main.head).toBe(4)
    expect(tr.state.selection.main.assoc).toBe(1)
    expect(tr.annotation(Transaction.userEvent)).toBe('input.type')
  })

  it('does so whatever side the edit named', () => {
    const state = stateWith('abc', 1)
    for (const side of [-1, 0, 1]) {
      const tr = state.update({ changes: { from: 1, insert: 'xy' }, selection: caretAt(3, side) })
      expect(tr.state.selection.main.head).toBe(3)
      expect(tr.state.selection.main.assoc).toBe(1)
    }
  })

  it('leaves a caret that only moved on the side its key gave it', () => {
    const state = stateWith('abc', 0)
    expect(state.update({ selection: caretAt(3, -1) }).state.selection.main.assoc).toBe(-1)
  })

  it('leaves a selected range as it is', () => {
    const state = stateWith('abc', 0)
    const tr = state.update({ changes: { from: 3, insert: 'def' }, selection: { anchor: 5, head: 1 } })
    expect([tr.state.selection.main.anchor, tr.state.selection.main.head]).toEqual([5, 1])
  })
})
