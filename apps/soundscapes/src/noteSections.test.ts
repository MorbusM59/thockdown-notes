import { describe, expect, it } from 'vitest'
import type { ListedNote } from '@thockdown/notes/store/noteIndex'
import { categoriesOf, notesOfSection, sanitizeNoteSection } from './noteSections'

const note = (id: string, title: string, ...tags: string[]): ListedNote => ({ id, title, tags, updatedAtMs: 0, line: null, lastChange: '' })
const notes = [note('1', 'Zebra', 'travel'), note('2', 'apple', 'travel', 'food'), note('3', 'Loose', 'pinned'), note('4', 'Bread', 'pinned', 'travel')]
const ids = (listed: readonly ListedNote[]) => listed.map(({ id }) => id).join('')

describe('the sections of Notes', () => {
  it('list the notes in the order each shows them', () => {
    expect(ids(notesOfSection('date', notes))).toBe('1234')
    expect(ids(notesOfSection('trash', notes))).toBe('1234')
    expect(ids(notesOfSection('pinned', notes))).toBe('34')
    // Travel's own, by title, then its food; then what has no tag. Being pinned is none.
    expect(ids(notesOfSection('category', notes))).toBe('4123')
    expect(categoriesOf(notes).map(({ name, secondary }) => [name, ...secondary.map((group) => group.name)])).toEqual([['travel', 'General', 'food'], ['Uncategorized', 'General']])
  })

  it('begin with the date', () => {
    expect(sanitizeNoteSection(null)).toBe('date')
    expect(sanitizeNoteSection('trash')).toBe('trash')
  })
})
