import { describe, expect, it } from 'vitest'
import { unsavedTextOf } from './oldNotes'

const draft = (record: unknown, base = 'one\r\ntwo') => ({ key: 'n1', record: typeof record === 'string' ? record : JSON.stringify(record), base: new TextEncoder().encode(base) })
const edit = { from: 4, to: 7, insert: 'three' }

describe('a draft from before the note database', () => {
  it('is the text its file never got', () => {
    expect(unsavedTextOf(draft({ edit, written: null, writing: null }))).toBe('one\nthree')
    expect(unsavedTextOf(draft({ edit, written: { ...edit, insert: 'thr' }, writing: null }))).toBe('one\nthree')
  })

  it('counts when the app was closed while it was being written', () => {
    expect(unsavedTextOf(draft({ edit, written: edit, writing: edit }))).toBe('one\nthree')
  })

  it('is nothing once the file has it, or when it cannot be read', () => {
    expect(unsavedTextOf(draft({ edit, written: edit, writing: null }))).toBeNull()
    expect(unsavedTextOf(draft('{'))).toBeNull()
    expect(unsavedTextOf(draft({}))).toBeNull()
  })
})
