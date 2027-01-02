import { expect, it } from 'vitest'
import type { NoteEntry } from './noteLibrary'
import { sanitizeLibrarySection, vaultOf } from './librarySections'

const entry = (id: string, sentAt?: number) => ({ id, sent: sentAt ? { sentAt } : null }) as NoteEntry

it('lists in the Vault what was sent, of every folder, the last sent first', () => {
  const groups = [
    { key: 'a', name: 'A', notes: [entry('1', 1), entry('2')] },
    { key: 'b', name: 'B', notes: [entry('3', 2)] },
  ]
  expect(vaultOf(groups).map(({ id }) => id)).toEqual(['3', '1'])
})

it('begins with the folders', () => {
  expect(sanitizeLibrarySection(null)).toBe('folder')
  expect(sanitizeLibrarySection('vault')).toBe('vault')
})
