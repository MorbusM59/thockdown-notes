import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { applyTextEdits, readTextEdits } from './textEdits'

const PIECES = ['a', ' ', '\n', '\n\n', 'word', '', '# x\ny']

describe('applyTextEdits', () => {
  it('gives the text CM6 gives, over runs of edits with several ranges each', () => {
    let seed = 7
    const pick = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * below)
    }
    let state = EditorState.create({ doc: 'one two\nthree\n\nfour' })
    let text = state.doc.toString()
    for (let step = 0; step < 2000; step += 1) {
      const cuts = Array.from({ length: 2 * (1 + pick(3)) }, () => pick(state.doc.length + 1)).sort((a, b) => a - b)
      const changes = []
      for (let index = 0; index < cuts.length; index += 2) {
        changes.push({ from: cuts[index], to: cuts[index + 1], insert: PIECES[pick(PIECES.length)] })
      }
      const { changes: changeSet, state: next } = state.update({ changes })
      text = applyTextEdits(text, readTextEdits(changeSet, null))
      state = next
      expect(text).toBe(state.doc.toString())
    }
  })

  it('takes a text handed over whole as it is', () => {
    const { changes, state } = EditorState.create({ doc: 'old' }).update({ changes: { from: 0, to: 3, insert: 'the new text' } })
    const handedOver = 'the new text'
    expect(applyTextEdits('old', readTextEdits(changes, handedOver))).toBe(state.doc.toString())
  })
})
