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

  it('covers a cut, which names no selection', () => {
    const state = EditorState.create({ doc: 'abcdef', selection: { anchor: 2, head: 4 }, extensions: [caretSideAfterEdit] })
    const tr = state.update({ changes: { from: 2, to: 4 }, userEvent: 'delete.cut' })
    expect([tr.state.selection.main.head, tr.state.selection.main.assoc]).toEqual([2, 1])
  })

  it('leaves the caret alone when a change made elsewhere moves it', () => {
    const state = EditorState.create({ doc: 'abcdef', selection: caretAt(3, -1), extensions: [caretSideAfterEdit] })
    expect(state.update({ changes: { from: 0, insert: 'x' } }).state.selection.main.assoc).toBe(-1)
  })

  it('leaves a caret behind right-to-left text at a line\'s end', () => {
    const state = stateWith('abc ', 4)
    const tr = state.update({ changes: { from: 4, insert: '\u05d0' }, selection: caretAt(5, -1) })
    expect(tr.state.selection.main.assoc).toBe(-1)
  })
})
