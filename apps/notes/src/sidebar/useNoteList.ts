import { useCallback, useEffect, useMemo, useRef } from 'react'
import { EMPTY_NOTE_LIST, listNotes, type NoteList, type NoteListInput } from './noteLists'
import type { SidebarListSection } from '../shared/sidebarSections'

/**
 * The list of the section on screen, and of no other: a save, a title being
 * typed and a tag change all change `notes`, and every list is built from the
 * whole of it. `section` is null while no note section is on screen; the list
 * then stays as it was last shown, so a sidebar that immersion only covers
 * keeps its rows and its scroll position.
 */
export function useNoteList(
  section: SidebarListSection | null,
  input: Omit<NoteListInput, 'readLowerCaseText'> & { readText: (noteId: string) => string },
): NoteList {
  const { notes, searchQuery, matchesDate, unlistedNoteIds, readText } = input

  // Kept from one letter of a search to the next, and only while there is one.
  const lowerCaseTextsRef = useRef(new Map<string, { text: string; lowerCase: string }>())
  const readLowerCaseText = useCallback((noteId: string) => {
    const text = readText(noteId)
    const kept = lowerCaseTextsRef.current.get(noteId)
    if (kept?.text === text) return kept.lowerCase
    const lowerCase = text.toLowerCase()
    lowerCaseTextsRef.current.set(noteId, { text, lowerCase })
    return lowerCase
  }, [readText])
  const isSearching = searchQuery.trim() !== ''
  useEffect(() => { if (!isSearching) lowerCaseTextsRef.current.clear() }, [isSearching])

  const shown = useMemo(
    () => (section === null ? null : listNotes(section, { notes, searchQuery, matchesDate, unlistedNoteIds, readLowerCaseText })),
    [section, notes, searchQuery, matchesDate, unlistedNoteIds, readLowerCaseText],
  )
  const lastShownRef = useRef<NoteList>(EMPTY_NOTE_LIST)
  if (shown) lastShownRef.current = shown
  return shown ?? lastShownRef.current
}
