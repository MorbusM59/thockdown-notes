import type { NoteDocumentStore } from '../editorSection/noteDocumentStore'

/**
 * Changes note `noteId`'s text to `merge(text)` and resolves with it once it
 * is SAVED; rejects, the note as it was, when it could not be. For a change
 * whose source is deleted afterwards (a chapter merged into the one before
 * it), so a failure must neither lose the text nor leave it standing in both.
 *
 * The note may be open in another slot, with typing there not yet written:
 * it is then changed in its live text, which that slot shows, rather than in
 * the database copy that slot would later write over.
 */
export async function mergeIntoNote(
  noteDocuments: Pick<NoteDocumentStore, 'change' | 'flushSave' | 'hasFailedWrite'>,
  notes: {
    loadNote: (request: { id: string }) => Promise<{ text: string }>
    saveNote: (request: { id: string; text: string }) => Promise<unknown>
  },
  noteId: string,
  merge: (text: string) => string,
): Promise<string> {
  let textBefore = ''
  let mergedText = ''
  const isOpen = noteDocuments.change(noteId, (text) => {
    textBefore = text
    mergedText = merge(text)
    return mergedText
  })
  if (!isOpen) {
    mergedText = merge((await notes.loadNote({ id: noteId })).text)
    await notes.saveNote({ id: noteId, text: mergedText })
    return mergedText
  }
  await noteDocuments.flushSave(noteId)
  if (noteDocuments.hasFailedWrite(noteId)) {
    // Taken back, unless the reader has edited the merged text meanwhile:
    // then it is theirs. Left standing, merging again would add it twice.
    noteDocuments.change(noteId, (text) => (text === mergedText ? textBefore : text))
    throw new Error('The merged note could not be saved')
  }
  return mergedText
}
