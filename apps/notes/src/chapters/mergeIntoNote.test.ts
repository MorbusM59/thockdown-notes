import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNoteDocumentStore } from '../editorSection/noteDocumentStore'
import { mergeIntoNote } from './mergeIntoNote'

const append = (text: string) => `${text}\n\nchapter`

function openNote(persist: (noteId: string, text: string) => Promise<void>) {
  const store = createNoteDocumentStore({ persist, setTimer: () => 1, clearTimer: () => {} })
  store.bind('slot', store.beginLoad('note'), 'before', () => {})
  return store
}
const noDatabase = {
  loadNote: vi.fn(async () => ({ text: 'database copy' })),
  saveNote: vi.fn(async () => undefined),
}

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

describe('mergeIntoNote', () => {
  it('changes an open note in its live text, saved by the time it resolves', async () => {
    const saved: string[] = []
    const store = openNote(async (_id, text) => { saved.push(text) })
    await expect(mergeIntoNote(store, noDatabase, 'note', append)).resolves.toBe('before\n\nchapter')
    expect(saved).toEqual(['before\n\nchapter'])
    expect(noDatabase.saveNote).not.toHaveBeenCalled()
  })

  it('leaves an open note as it was when it cannot be saved, so merging again adds the text once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let full = true
    const store = openNote(async () => { if (full) throw new Error('disk full') })
    await expect(mergeIntoNote(store, noDatabase, 'note', append)).rejects.toThrow()
    expect(store.read('note')).toBe('before')
    full = false
    await expect(mergeIntoNote(store, noDatabase, 'note', append)).resolves.toBe('before\n\nchapter')
  })

  it('keeps what the reader typed into the merged text while the save was failing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const store: ReturnType<typeof openNote> = openNote(async () => {
      store.publish('slot', 'note', 'before\n\nchapter, edited')
      throw new Error('disk full')
    })
    await expect(mergeIntoNote(store, noDatabase, 'note', append)).rejects.toThrow()
    expect(store.read('note')).toBe('before\n\nchapter, edited')
  })

  it('changes the database copy of a note that is not open', async () => {
    const store = createNoteDocumentStore()
    await expect(mergeIntoNote(store, noDatabase, 'note', append)).resolves.toBe('database copy\n\nchapter')
    expect(noDatabase.saveNote).toHaveBeenCalledWith({ id: 'note', text: 'database copy\n\nchapter' })
  })
})
