import { useCallback, useSyncExternalStore } from 'react'
import type { ChapterEntry, ChapterListChange, ChaptersApi } from '@thockdown/notes/store/chapters'

/**
 * Every note's chapters, in order: the window's one copy of the `chapters`
 * table. The main process sends a note's whole list whenever its rows change,
 * whatever changed them, so every slot showing that note reads the same list
 * and none asks for it: a slot that fetched its own copy missed changes made
 * from another slot, and an answer that came late could land on the note the
 * slot had moved on to.
 */
export interface ChapterLists {
  /** Loads every list and follows the changes from then on. Later calls do nothing. */
  connect: (api: Pick<ChaptersApi, 'listAllChapters' | 'onChaptersChanged'>) => void
  /** The note's chapters in order, or null while the lists have not been read yet. The same array until they change. */
  of: (parentNoteId: string) => ChapterEntry[] | null
  /** Told which note's list changed, or null when all were read. */
  subscribe: (listener: (parentNoteId: string | null) => void) => () => void
}

const NO_CHAPTERS: ChapterEntry[] = []

export function createChapterLists(): ChapterLists {
  const lists = new Map<string, ChapterEntry[]>()
  const listeners = new Set<(parentNoteId: string | null) => void>()
  let isConnected = false
  let isLoaded = false

  const tell = (parentNoteId: string | null) => {
    for (const listener of [...listeners]) listener(parentNoteId)
  }
  const apply = ({ parentNoteId, chapters }: ChapterListChange) => {
    if (chapters.length > 0) lists.set(parentNoteId, chapters)
    else lists.delete(parentNoteId)
  }

  return {
    connect(api) {
      if (isConnected) return
      isConnected = true
      // A change that arrives before the lists do is newer than what they hold.
      const early: ChapterListChange[] = []
      api.onChaptersChanged((change) => {
        if (!isLoaded) {
          early.push(change)
          return
        }
        apply(change)
        tell(change.parentNoteId)
      })
      void api.listAllChapters().then((entries) => {
        for (const entry of entries) {
          const list = lists.get(entry.parentNoteId)
          if (list) list.push(entry)
          else lists.set(entry.parentNoteId, [entry])
        }
        early.forEach(apply)
        isLoaded = true
        tell(null)
      }).catch((error: unknown) => console.error('Failed to read the chapters', error))
    },
    of(parentNoteId) {
      return isLoaded ? lists.get(parentNoteId) ?? NO_CHAPTERS : null
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export const chapterLists = createChapterLists()

/** `parentNoteId`'s chapters as they stand now, or null while they are not known (or no note is given). */
export function useChapterList(parentNoteId: string | null): ChapterEntry[] | null {
  return useSyncExternalStore(
    chapterLists.subscribe,
    useCallback(() => (parentNoteId ? chapterLists.of(parentNoteId) : null), [parentNoteId]),
  )
}
