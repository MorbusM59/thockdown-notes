import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'

export type NoteListMetaCandidate = Pick<NoteSummary, 'assignedId' | 'updatedAtMs'>
export type NoteListMetaKind = 'id' | 'created'

export function getNoteListMetaKind(note: NoteListMetaCandidate): NoteListMetaKind {
  return note.assignedId ? 'id' : 'created'
}
