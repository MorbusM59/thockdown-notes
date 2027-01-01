import { sanitizeDocumentText } from '@thockdown/visualizer/shared/textSanitization'
import { reconcileExternalFile } from '../shared/externalFileReconcile'
import type { ExternalFilesApi } from '../shared/externalFiles'
import type { NoteLifecycleApi, NoteSummary, NoteSummaryWithContent } from '@thockdown/notes/store/noteLifecycle'
import type { NoteDocumentStore } from './noteDocumentStore'

const turns = new Map<string, Promise<unknown>>()

/**
 * Runs `work` once everything else touching this note's file has finished:
 * a reconciliation and an explicit save each read the file and the
 * from-disk baseline and then write one of them, so two at once would act
 * on what the other is in the middle of changing. One window, so one queue.
 */
export function withExternalFileTurn<T>(noteId: string, work: () => Promise<T>): Promise<T> {
  const previous = turns.get(noteId) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(work)
  turns.set(noteId, next)
  const settled = () => { if (turns.get(noteId) === next) turns.delete(noteId) }
  next.then(settled, settled)
  return next
}

export interface ExternalFileSyncOptions {
  noteDocuments: NoteDocumentStore
  externalFiles: Pick<ExternalFilesApi, 'watchNoteFiles' | 'readNoteFile' | 'onNoteFileChanged'>
  notes: Pick<NoteLifecycleApi, 'getFromDiskBaseline' | 'saveNoteSnapshot' | 'updateExternalNoteState'>
  /** The note's file was recorded as holding `text` -- its new baseline. */
  onBaseline: (noteId: string, text: string) => void
  /** The note's summary changed without its text changing (it became clean). */
  onSummary: (summary: NoteSummaryWithContent, text: string) => void
  /** The note's edits now stand against a newer file (true), or the note was brought into step with its file (false). */
  onConflict: (noteId: string, conflicted: boolean) => void
}

/**
 * Keeps every OPEN external note in step with its file
 * (src/shared/externalFileReconcile.ts has the rule). A note is reconciled
 * when its document opens -- which covers opening the file again, a slot
 * restored at launch, and choosing the note in the sidebar -- and whenever
 * the main process reports that its file changed while it is open. Closed
 * notes are not watched: the next open reconciles them.
 *
 * Returns the function that stops it.
 */
export function installExternalFileSync(options: ExternalFileSyncOptions): () => void {
  const { noteDocuments, externalFiles, notes, onBaseline, onSummary, onConflict } = options
  let stopped = false
  let open = new Set<string>()
  const reconcile = (noteId: string): Promise<void> => withExternalFileTurn(noteId, () => reconcileNow(noteId)).catch((error) => {
    console.error('[external-files] failed to reconcile a note with its file', { noteId, error })
  })

  const reconcileNow = async (noteId: string) => {
    if (stopped) return
    // Every note that opens comes through here, and most are not external:
    // the file is asked for first, and answers null for those at once.
    const file = await externalFiles.readNoteFile(noteId)
    // Not an external note, or its file is gone or unreadable: nothing to
    // compare with, and a missing file is no reason to touch the note.
    if (!file || stopped) return
    const baselineRow = await notes.getFromDiskBaseline({ id: noteId })
    // In the form the note's text is stored in (main's saveNote applies the
    // same function), or a file holding anything the note cannot hold would
    // never compare equal to the note it became.
    const disk = sanitizeDocumentText(file.content)
    const baseline = baselineRow ? sanitizeDocumentText(baselineRow.content) : null
    const liveBefore = noteDocuments.read(noteId)
    if (liveBefore === null) return
    if (reconcileExternalFile(baseline, disk, liveBefore) === 'unchanged') return

    // The file's text is recorded before anything is saved against it: a
    // save decides whether the note is clean by comparing with the newest
    // from-disk snapshot, so the snapshot has to be there first.
    await notes.saveNoteSnapshot({
      id: noteId,
      content: disk,
      isManual: true,
      isFromDisk: true,
      timestamp: new Date(file.modifiedAtMs).toISOString(),
    })
    onBaseline(noteId, disk)

    // Decided again on the text as it is NOW: the reader may have typed
    // while the snapshot was written, which makes a quiet adoption a
    // conflict. Against the OLD baseline, which is what "edited" means here.
    const live = noteDocuments.read(noteId)
    if (live === null) return
    const outcome = reconcileExternalFile(baseline, disk, live)
    if (outcome === 'adopt') {
      // Through the document, so every slot showing the note follows and
      // the write is the store's (it lands clean against the new baseline).
      noteDocuments.change(noteId, () => disk)
      onConflict(noteId, false)
    } else if (outcome === 'inSync') {
      const summary = await notes.updateExternalNoteState({ id: noteId, hasUnsavedChanges: false, syncMode: true })
      onSummary(summary, disk)
      onConflict(noteId, false)
    } else if (outcome === 'conflict') {
      // The note keeps its text; written again so it is judged against the
      // file's new version, which marks it unsaved.
      await noteDocuments.resave(noteId)
      onConflict(noteId, true)
    }
  }

  const syncOpenNotes = () => {
    if (stopped) return
    const now = new Set(noteDocuments.openNoteIds())
    const opened = [...now].filter((noteId) => !open.has(noteId))
    const changed = opened.length > 0 || [...open].some((noteId) => !now.has(noteId))
    open = now
    if (!changed) return
    // The main process ignores the ids of notes that are not external.
    void externalFiles.watchNoteFiles([...now]).catch((error) => {
      console.error('[external-files] failed to update the watched files', { error })
    })
    for (const noteId of opened) void reconcile(noteId)
  }

  const unsubscribeOpen = noteDocuments.subscribeOpenNotes(syncOpenNotes)
  const unsubscribeChanged = externalFiles.onNoteFileChanged((noteId) => {
    if (open.has(noteId)) void reconcile(noteId)
  })
  syncOpenNotes()

  return () => {
    stopped = true
    unsubscribeOpen()
    unsubscribeChanged()
    void externalFiles.watchNoteFiles([]).catch(() => {})
  }
}

export interface ExternalNoteSaveOptions {
  noteDocuments: Pick<NoteDocumentStore, 'read' | 'resave'>
  externalFiles: Pick<ExternalFilesApi, 'readNoteFile'>
  notes: Pick<NoteLifecycleApi, 'loadNote' | 'getFromDiskBaseline' | 'saveNoteSnapshot' | 'syncExternalNoteToFile' | 'saveNote'>
  /** The note's file was recorded as holding `text` -- its new baseline. */
  onBaseline: (noteId: string, text: string) => void
  /** A note no slot shows was written to the database (an open one's write is the document store's to report). */
  onSaved: (summary: NoteSummary, text: string) => void
}

/**
 * Writes an external note into its file, at the reader's request. False when
 * the file could not be written; the note then stays unsaved.
 *
 * Everything is looked up by the note's id: the text from its document, or
 * the database when no slot shows it, and the file by the main process. A
 * slot's own text is not the note's (it may have moved on to another note by
 * the time this runs, and saving that put one note's text in another's file).
 *
 * Nothing is written back into the document. The save takes many awaits and
 * the reader types through all of them; what it wrote is the text it read at
 * the start, and a note typed into since is unsaved again, which `resave`
 * finds by judging the live text against the new baseline.
 */
export function saveExternalNote(noteId: string, options: ExternalNoteSaveOptions): Promise<boolean> {
  const { noteDocuments, externalFiles, notes, onBaseline, onSaved } = options
  // In the note's turn with the file: the watcher reports this save's own
  // write, and reconciling it before the new baseline is recorded would take
  // the reader's save for a conflict.
  return withExternalFileTurn(noteId, async () => {
    const text = noteDocuments.read(noteId) ?? (await notes.loadNote({ id: noteId })).text

    const recordFile = async (file: { content: string; modifiedAtMs: number }): Promise<string> => {
      const content = sanitizeDocumentText(file.content)
      await notes.saveNoteSnapshot({
        id: noteId,
        content,
        isManual: true,
        isFromDisk: true,
        timestamp: new Date(file.modifiedAtMs).toISOString(),
      })
      onBaseline(noteId, content)
      return content
    }

    // A version of the file this app has not seen goes on the timeline
    // before it is overwritten. Failing at that must not stop the save: the
    // reader's own text is what must not be lost here.
    let fileHoldsText = false
    try {
      const before = await externalFiles.readNoteFile(noteId)
      if (before) {
        const held = sanitizeDocumentText(before.content)
        const baseline = await notes.getFromDiskBaseline({ id: noteId })
        if (!baseline || sanitizeDocumentText(baseline.content) !== held) await recordFile(before)
        fileHoldsText = held === text
      }
    } catch (error) {
      console.error('[external-files] could not record the file before saving over it', { noteId, error })
    }

    // A file that already says what the note says is left alone: writing it
    // could only take out what a note cannot hold (a tab, an emoji).
    if (!fileHoldsText) {
      if (!(await notes.syncExternalNoteToFile({ id: noteId, content: text }))) {
        console.error('[external-files] could not write a note into its file', { noteId })
        return false
      }
      const after = await externalFiles.readNoteFile(noteId)
      if (after && await recordFile(after) !== text) {
        console.error('[external-files] the file holds something else after the save', { noteId })
      }
    }

    // Last, because main's saveNote calls the note clean by comparing it
    // with the newest from-disk snapshot: before that one was recorded it
    // would store the note as unsaved.
    const resaving = noteDocuments.resave(noteId)
    if (resaving) await resaving
    else onSaved(await notes.saveNote({ id: noteId, text }), text)
    return true
  })
}
