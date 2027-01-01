import { describe, expect, it, vi } from 'vitest'
import { createChapterLists } from './chapterLists'
import type { ChapterEntry, ChapterListChange } from '@thockdown/notes/store/chapters'

const entry = (parentNoteId: string, position: number, chapterNoteId: string): ChapterEntry => ({ parentNoteId, position, chapterNoteId, chapterId: null })

function connected(stored: ChapterEntry[]) {
  const lists = createChapterLists()
  let send: (change: ChapterListChange) => void = () => {}
  let answer: () => void = () => {}
  lists.connect({
    listAllChapters: () => new Promise((resolve) => { answer = () => resolve(stored) }),
    onChaptersChanged: (callback) => { send = callback; return () => {} },
  })
  return { lists, send: (change: ChapterListChange) => send(change), load: async () => { answer(); await Promise.resolve(); await Promise.resolve() } }
}

describe('chapterLists', () => {
  it('knows nothing before the lists are read, then every note, with and without chapters', async () => {
    const { lists, load } = connected([entry('a', 0, 'a1'), entry('a', 1, 'a2'), entry('b', 0, 'b1')])
    const listener = vi.fn()
    lists.subscribe(listener)
    expect(lists.of('a')).toBeNull()
    await load()
    expect(listener).toHaveBeenCalledWith(null)
    expect(lists.of('a')?.map((chapter) => chapter.chapterNoteId)).toEqual(['a1', 'a2'])
    expect(lists.of('none')).toEqual([])
    expect(lists.of('none')).toBe(lists.of('another'))
  })

  it('replaces the list of the note that changed and leaves the others the same array', async () => {
    const { lists, send, load } = connected([entry('a', 0, 'a1'), entry('b', 0, 'b1')])
    await load()
    const listener = vi.fn()
    lists.subscribe(listener)
    const other = lists.of('b')
    send({ parentNoteId: 'a', chapters: [entry('a', 0, 'a2'), entry('a', 1, 'a1')] })
    expect(lists.of('a')?.map((chapter) => chapter.chapterNoteId)).toEqual(['a2', 'a1'])
    expect(lists.of('b')).toBe(other)
    expect(listener.mock.calls).toEqual([['a']])
    send({ parentNoteId: 'a', chapters: [] })
    expect(lists.of('a')).toEqual([])
  })

  it('keeps a change that came before the lists were read', async () => {
    const { lists, send, load } = connected([entry('a', 0, 'a1')])
    send({ parentNoteId: 'a', chapters: [] })
    send({ parentNoteId: 'b', chapters: [entry('b', 0, 'b1')] })
    await load()
    expect(lists.of('a')).toEqual([])
    expect(lists.of('b')?.length).toBe(1)
  })
})
