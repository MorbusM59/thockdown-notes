import { describe, expect, it } from 'vitest'
import { listTitleOf, NoteIndex, parseNoteFilter } from './noteIndex'

const index = new NoteIndex()
index.set({ id: 'a', text: '# Trip plan\n\nPack the **red** tent\nand a stove', tags: ['travel'], updatedAtMs: 1, lastUndoStep: null })
index.set({ id: 'b', text: 'Groceries\n\n- [ ] İ tea\n- [ ] red onions', tags: [], updatedAtMs: 3, lastUndoStep: null })
index.set({ id: 'c', text: '# Old\nred', tags: ['deleted'], updatedAtMs: 2, lastUndoStep: null })
const ids = (query: string, inTrash = false) => index.list(query, inTrash).map(({ id }) => id)

describe('the list of notes', () => {
  it('is newest first, the trash apart', () => {
    expect(ids('')).toEqual(['b', 'a'])
    expect(ids('', true)).toEqual(['c'])
    expect(ids('red', true)).toEqual(['c'])
    // The trash's own tag is no word of the notes in it.
    expect(ids('let', true)).toEqual([])
  })

  it('takes words from anywhere in a note', () => {
    expect(ids('STOVE trip')).toEqual(['a'])
    expect(ids('red')).toEqual(['b', 'a'])
    expect(ids('red tea stove')).toEqual([])
    expect(ids('"red onions"')).toEqual(['b'])
    expect(ids('travel')).toEqual(['a'])
  })

  it('looks for # in the tags alone', () => {
    expect(ids('#trav')).toEqual(['a'])
    expect(ids('#red')).toEqual([])
    expect(ids('# ')).toEqual(['b', 'a'])
    expect(parseNoteFilter('a #"two words" "b')).toEqual({ words: ['a', 'b'], tags: ['two-words'] })
  })

  it('shows the line that matched, where that is not the title', () => {
    expect(index.list('stove', false)[0].line).toBe('and a stove')
    expect(index.list('trip', false)[0].line).toBeNull()
    expect(index.list('trip tent', false)[0].line).toBe('Pack the red tent')
    expect(index.list('onions', false)[0].line).toBe('- [ ] red onions')
    const long = new NoteIndex()
    long.set({ id: 'l', text: `Title\n${'word '.repeat(50)}needle ${'word '.repeat(50)}`, tags: [], updatedAtMs: 0, lastUndoStep: null })
    const { line } = long.list('needle', false)[0]
    expect(line).toMatch(/^…word .*needle word/)
    expect(line!.length).toBeLessThan(200)
  })

  it('names a note by its first line with anything in it', () => {
    expect(listTitleOf('\n\n## A **bold** plan\ntext')).toBe('A bold plan')
    expect(listTitleOf('- [ ] milk')).toBe('milk')
    expect(listTitleOf(' \n')).toBe('Empty note')
  })
})
