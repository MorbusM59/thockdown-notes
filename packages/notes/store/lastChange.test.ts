import { EditorState, type TransactionSpec } from '@codemirror/state'
import { history, historyField, isolateHistory } from '@codemirror/commands'
import { describe, expect, it } from 'vitest'
import { openStoredUndoHistory } from '../editor/storedUndoHistory'
import { endOfLastChange, lastChangeOf } from './lastChange'

/** What is said of `text` once `edit` is made in it, by the step an app stores for that. */
function afterEdit(text: string, edit: TransactionSpec): string {
  const state = EditorState.create({ doc: text, extensions: [history()] }).update({ ...edit, annotations: isolateHistory.of('full') }).state
  const steps = openStoredUndoHistory().changesTo(state.field(historyField))!.change.done!.steps
  return lastChangeOf(state.doc.toString(), steps.at(-1)!)
}

describe('what was last written in a note', () => {
  const text = '# Plan\n\nPack the tent. Bring a stove\nand matches'
  const stove = text.indexOf(' stove')

  it('goes from the start of the sentence to the last character put there', () => {
    expect(afterEdit(text, { changes: { from: stove, insert: ' small' } })).toBe('Bring a small')
    expect(afterEdit(text, { changes: { from: text.length, insert: '. Soon.' } })).toBe('Soon.')
    expect(afterEdit(text, { changes: { from: 6, insert: 's' } })).toBe('Plans')
    // Taken out: what stands before it.
    expect(afterEdit(text, { changes: { from: stove, to: stove + 6 } })).toBe('Bring a')
    // Of several at once, the last.
    expect(afterEdit(text, { changes: [{ from: 2, insert: 'A ' }, { from: stove, insert: ' red' }] })).toBe('Bring a red')
  })

  it('is the line above where a line holds nothing yet', () => {
    expect(afterEdit(text, { changes: { from: text.length, insert: '\n\n- [ ] ' } })).toBe('and matches')
    expect(afterEdit(text, { changes: { from: 0, insert: '# ' } })).toBe('and matches')
  })

  it('is without markup', () => {
    expect(lastChangeOf('x\n- [x] Call **Ada** at [home](https://a.b)', null)).toBe('Call Ada at home')
    expect(lastChangeOf('He said "no." Then *left*', null)).toBe('Then left')
    expect(lastChangeOf('Version 1.2 of it', null)).toBe('Version 1.2 of it')
  })

  it('is the last sentence of a note whose steps say nothing', () => {
    expect(lastChangeOf('One. Two.\n\n', null)).toBe('Two.')
    for (const step of ['', 'null', '{}', '{"changes":"x"}', '{"changes":[["a"]]}', '{"changes":[3]}']) expect(endOfLastChange(step)).toBeNull()
    expect(lastChangeOf('One. Two.', '{"changes":[90,[2]]}')).toBe('Two.')
    expect(lastChangeOf('', null)).toBe('')
  })

  it('is no longer than a card can show, however long the sentence', () => {
    expect(lastChangeOf('word '.repeat(400_000), null).length).toBeLessThanOrEqual(400)
  })
})
