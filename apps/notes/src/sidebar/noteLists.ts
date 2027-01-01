import { compareNames } from '@thockdown/visualizer/shared/compareNames'
import { isArchivedNote, isChapterOnlyNote, isDeletedNote, isExternalNote, type NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import { noteSearchOf } from '../shared/noteSearch'
import { buildTagHierarchy, type TagPrimaryGroup } from '@thockdown/notes/store/tagHierarchy'
import type { SidebarListSection } from '../shared/sidebarSections'

export interface NoteListInput {
  notes: readonly NoteSummary[]
  searchQuery: string
  /** Whether a note's time passes the month and year filter; null while neither is set. */
  matchesDate: ((timestampMs: number) => boolean) | null
  /** Notes no list ever shows: the User Guide's family, reachable by its own button alone. */
  unlistedNoteIds: ReadonlySet<string>
  /** A note's whole text in lower case, for the search. */
  readLowerCaseText: (noteId: string) => string
}

export interface NoteList {
  /** The paged sections (Date, Trash, External): their notes, newest first. */
  notes: readonly NoteSummary[]
  /** The tree sections (Category, Archive): their notes by tag, then by title. */
  groups: ReadonlyArray<TagPrimaryGroup<NoteSummary>>
  /**
   * Archive only: the archived chapters of parents that are not archived
   * themselves, by parent. They are detached (see detachChapter), so they have
   * no row in the `chapters` table and would be unreachable anywhere else.
   */
  archivedChaptersByParentId: ReadonlyMap<string, readonly NoteSummary[]>
}

export const EMPTY_NOTE_LIST: NoteList = { notes: [], groups: [], archivedChaptersByParentId: new Map() }

const newestFirst = (a: NoteSummary, b: NoteSummary) => b.updatedAtMs - a.updatedAtMs
const byTitle = (a: NoteSummary, b: NoteSummary) => compareNames(a.title, b.title) || newestFirst(a, b)

/**
 * What one section of the sidebar's Notes view lists. Each note is asked what
 * costs nothing first (its section, the date filter) and its text last: the
 * search reads whole notes.
 */
export function listNotes(section: SidebarListSection, { notes, searchQuery, matchesDate, unlistedNoteIds, readLowerCaseText }: NoteListInput): NoteList {
  const search = noteSearchOf(searchQuery)
  const inDate = (note: NoteSummary) => matchesDate === null || matchesDate(note.updatedAtMs)
  const isFound = (note: NoteSummary) => (
    !unlistedNoteIds.has(note.id)
    && (search === null || search({ title: note.title, fileName: note.fileName, tags: note.tags, readLowerCaseText: () => readLowerCaseText(note.id) }))
  )
  const treeOf = (listed: NoteSummary[]) => buildTagHierarchy(listed.sort(byTitle), (note) => note.tags)
  // An external note is listed in External alone, wherever else it would fit.
  const isLive = (note: NoteSummary) => !isDeletedNote(note) && !isArchivedNote(note) && !isExternalNote(note)

  switch (section) {
    case 'date':
      // A chapter is reached through its parent's chapter bar and is listed
      // only as the hit of a search (see NoteListItem's chapterParentTitle).
      // The generated contents chapter is not even that: it repeats headings
      // the chapters themselves are found by, and is brought up to date only
      // when it is opened, so its stored text can name headings long gone.
      return { ...EMPTY_NOTE_LIST, notes: notes.filter((note) => (
        isLive(note) && (search !== null ? !note.isAutoToc : !isChapterOnlyNote(note)) && inDate(note) && isFound(note)
      )).sort(newestFirst) }
    case 'trash':
      // The one list a deleted chapter shows in: it has left its parent's
      // chapter bar. The date filter does not apply here.
      return { ...EMPTY_NOTE_LIST, notes: notes.filter((note) => isDeletedNote(note) && !isExternalNote(note) && isFound(note)).sort(newestFirst) }
    case 'external':
      return { ...EMPTY_NOTE_LIST, notes: notes.filter((note) => isExternalNote(note) && !isDeletedNote(note) && inDate(note) && isFound(note)).sort(newestFirst) }
    case 'category':
      // Grouped by tag, and a chapter has no tags of its own: a search finds
      // it in Date.
      return { ...EMPTY_NOTE_LIST, groups: treeOf(notes.filter((note) => isLive(note) && !isChapterOnlyNote(note) && inDate(note) && isFound(note))) }
    case 'archive': {
      const archivedChaptersByParentId = new Map<string, NoteSummary[]>()
      for (const note of notes) {
        if (!note.chapterOnly || !note.detachedChapterParentId || !isArchivedNote(note) || !isFound(note)) continue
        const chapters = archivedChaptersByParentId.get(note.detachedChapterParentId)
        if (chapters) chapters.push(note)
        else archivedChaptersByParentId.set(note.detachedChapterParentId, [note])
      }
      // By title rather than by the place they will be restored to: this is a
      // fold-out of the tree, not the chapter bar.
      for (const chapters of archivedChaptersByParentId.values()) chapters.sort(byTitle)
      // A parent that is not archived itself is listed for its archived
      // chapters, folded out under it.
      return { notes: [], archivedChaptersByParentId, groups: treeOf(notes.filter((note) => (
        (isArchivedNote(note) || archivedChaptersByParentId.has(note.id))
        && !isDeletedNote(note) && !isExternalNote(note) && !isChapterOnlyNote(note) && inDate(note) && isFound(note)
      ))) }
    }
  }
}
