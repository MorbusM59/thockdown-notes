// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A save the database was asked for and has not answered. */
interface PendingSave {
  text: string
  succeed: () => void
  fail: () => void
}

const stored = new Map<string, string>()
let pending: PendingSave[] = []

vi.mock('./notesDatabase', () => ({
  hasNotesDatabase: () => true,
  watchNotesDatabase: () => {},
  notesDatabase: {
    list: async () => [],
    read: async (id: string) => ({ text: stored.get(id) ?? '', steps: { done: [], undone: [] } }),
    save: (id: string, text: string) => new Promise<boolean>((resolve, reject) => {
      pending.push({
        text,
        succeed: () => {
          stored.set(id, text)
          resolve(true)
        },
        fail: () => reject(new Error('The database is busy')),
      })
    }),
  },
}))

const settled = () => new Promise((resolve) => { setTimeout(resolve, 0) })

describe('two saves of a note under way at once', () => {
  let notes: typeof import('./noteStore')

  beforeEach(async () => {
    vi.resetModules()
    // The note open last is opened again at the next start.
    localStorage.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    pending = []
    stored.clear()
    stored.set('n', 'as read')
    notes = await import('./noteStore')
    notes.openNote('n')
    await settled()
    expect(notes.readNotes().open?.status).toBe('ready')
  })

  it.each([
    { older: 'succeed', newer: 'succeed' },
    { older: 'succeed', newer: 'fail' },
    { older: 'fail', newer: 'succeed' },
    { older: 'fail', newer: 'fail' },
  ] as const)('leaves the newer text stored and shown when the older ones $older and the newer ones $newer', async ({ older, newer }) => {
    for (const text of ['older', 'newer']) {
      notes.editNote(text)
      notes.saveOpenNote()
    }
    expect(pending.map(({ text }) => text)).toEqual(['older', 'newer'])
    const [first, second] = pending.splice(0)
    first[older]()
    await settled()
    second[newer]()
    await settled()

    notes.closeNote()
    for (const retry of pending.splice(0)) retry.succeed()
    await settled()
    expect(stored.get('n')).toBe('newer')

    notes.openNote('n')
    await settled()
    expect(notes.readNoteText()).toBe('newer')
  })
})
