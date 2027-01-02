/**
 * THE SECTIONS OF THE LIBRARY, in the order Notes has its own (noteSections.ts).
 * By folder lists every file where it lies; the Vault, the documents that
 * were sent from Notes, wherever they lie.
 */
import type { SectionSelectorEntry } from '@thockdown/interaction/SectionSelector'
import type { NoteEntry, NoteGroup } from './noteLibrary'

export type LibrarySection = 'pinned' | 'folder' | 'tag' | 'vault'

export const LIBRARY_SECTIONS: readonly SectionSelectorEntry<LibrarySection>[] = [
  { id: 'pinned', label: 'Pinned books', icon: 'fa-solid fa-thumbtack' },
  { id: 'folder', label: 'By folder', icon: 'fa-solid fa-folder' },
  { id: 'tag', label: 'By tag', icon: 'fa-solid fa-tags' },
  { id: 'vault', label: 'Vault', icon: 'fa-solid fa-vault' },
]

export const nameOfLibrarySection = (section: LibrarySection): string => LIBRARY_SECTIONS.find(({ id }) => id === section)!.label

export const sanitizeLibrarySection = (stored: unknown): LibrarySection => LIBRARY_SECTIONS.find(({ id }) => id === stored)?.id ?? 'folder'

/** The documents sent from Notes, the last sent first. */
export const vaultOf = (groups: readonly NoteGroup[]): NoteEntry[] =>
  groups.flatMap(({ notes }) => notes.filter(({ sent }) => sent !== null)).sort((a, b) => b.sent!.sentAt - a.sent!.sentAt)
