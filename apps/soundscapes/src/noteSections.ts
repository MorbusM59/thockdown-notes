/**
 * THE SECTIONS NOTES HAS, the desktop's (sidebarSections.ts) with the pinned
 * notes before them, and which notes each lists in what order. What is in the
 * Trash is asked of the database; the others divide up the rest.
 */
import type { SectionSelectorEntry } from '@thockdown/interaction/SectionSelector'
import type { ListedNote } from '@thockdown/notes/store/noteIndex'
import { buildTagHierarchy, generalFirst, type TagPrimaryGroup } from '@thockdown/notes/store/tagHierarchy'
import { compareNames } from '@thockdown/visualizer/shared/compareNames'

export type NoteSection = 'pinned' | 'date' | 'category' | 'trash'

export const NOTE_SECTIONS: readonly SectionSelectorEntry<NoteSection>[] = [
  { id: 'pinned', label: 'Pinned notes', icon: 'fa-solid fa-thumbtack' },
  { id: 'date', label: 'By date', icon: 'fa-solid fa-clock' },
  { id: 'category', label: 'By category', icon: 'fa-solid fa-tags' },
  { id: 'trash', label: 'Trash', icon: 'fa-solid fa-trash-can' },
]

export const nameOfSection = (section: NoteSection): string => NOTE_SECTIONS.find(({ id }) => id === section)!.label

export const sanitizeNoteSection = (stored: unknown): NoteSection => NOTE_SECTIONS.find(({ id }) => id === stored)?.id ?? 'date'

/** The tag a pinned note has. Nothing in the app gives it to one yet; it is no category. */
const PINNED_TAG = 'pinned'

const byTitle = (a: ListedNote, b: ListedNote) => compareNames(a.title, b.title) || b.updatedAtMs - a.updatedAtMs

/** By primary tag, in it by secondary tag, there by title, as on the desktop. */
export const categoriesOf = (notes: readonly ListedNote[]): TagPrimaryGroup<ListedNote>[] =>
  buildTagHierarchy([...notes].sort(byTitle), ({ tags }) => tags.filter((tag) => tag !== PINNED_TAG))
    .map(({ name, secondary }) => ({ name, secondary: generalFirst(secondary) }))

/** Those of `notes`, which come last edited first, that `section` lists, in the order it has them. */
export function notesOfSection(section: NoteSection, notes: readonly ListedNote[]): readonly ListedNote[] {
  switch (section) {
    case 'pinned': return notes.filter(({ tags }) => tags.includes(PINNED_TAG))
    case 'category': return categoriesOf(notes).flatMap(({ secondary }) => secondary.flatMap(({ items }) => items))
    default: return notes
  }
}
