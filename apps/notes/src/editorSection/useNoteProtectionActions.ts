import { saveExternalNote } from './externalFileSync'
import { useCallback, useEffect, useRef } from 'react'
import type { MutableRefObject, PointerEvent } from 'react'
import type { NoteSummary } from '../shared/noteLifecycle'
import { isArchivedNote, isChapterOnlyNote, isDeletedNote, isExternalNote } from '../shared/noteLifecycle'
import { withSavedNote } from '../shared/noteContentStore'
import { applyProtectedTagDestination } from '../shared/protectedTagActions'
import { armHold, HOLD_CONFIRM_MS } from '@thockdown/interaction/holdTiming'
import type { NoteDocumentStore } from './noteDocumentStore'

type ProtectedQuickReleaseAction = 'remove-archived' | 'remove-deleted'

export interface UseNoteProtectionActionsOptions {
  notes: NoteSummary[]
  activeNoteId: string | null
  setNotes: (updater: (previous: NoteSummary[]) => NoteSummary[]) => void
  setActiveNoteId: (noteId: string | null) => void
  /** useDisplayedNoteText's writer. */
  commitEditorText: (text?: string) => void
  activateNote: (noteId: string, overrideCursorPos?: number) => Promise<void>
  /** Whether the slot is still to show that note (slotNoteRequests.ts), for what follows a wait. */
  wantsNote: (noteId: string) => boolean
  flushPendingSaveNow: () => Promise<void>
  persistenceReady: boolean
  refreshNotes: (preferredId?: string | null) => Promise<string | null>
  noteTransitionLockRef: MutableRefObject<boolean>
  externalNoteOriginalTextByIdRef: MutableRefObject<Map<string, string>>
  /** The open notes' live documents (noteDocumentStore.ts). */
  noteDocuments: NoteDocumentStore
  /** Called once a note is *permanently* removed from the DB (not archived/trashed) -- lets EditorSection.tsx evict any per-note-id caches (edit-mode restore snapshot, etc.) that would otherwise hold onto that id forever. */
  onNotePermanentlyDeleted?: (noteId: string) => void
  /** The chapter-aware "menu identity" note currently open in this section -- see useNoteChapters.ts's own doc comment. Used only to know whether a just-restored chapter's parent is the family currently on screen, so its chapter bar can be refreshed. */
  menuIdentityNoteId: string | null
  /** useNoteChapters.ts's own re-fetch -- called after restoring a deleted chapter whose parent is menuIdentityNoteId, so the chapter bar picks up the reattached chapter without waiting for an unrelated refresh. */
  refreshChapters: () => Promise<void>
}

/**
 * The note actions a sidebar row offers (archive, trash, restore, delete for
 * good, save and close for a note from a file), each carried out by a HOLD
 * on its icon (packages/interaction/HoverActions.tsx), and the Trash section button's
 * hold that empties the trash. Nothing is primed: a hold is the decision.
 */
export function useNoteProtectionActions({
  notes,
  activeNoteId,
  setNotes,
  setActiveNoteId,
  commitEditorText,
  activateNote,
  wantsNote,
  flushPendingSaveNow,
  persistenceReady,
  refreshNotes,
  noteTransitionLockRef,
  externalNoteOriginalTextByIdRef,
  noteDocuments,
  onNotePermanentlyDeleted,
  menuIdentityNoteId,
  refreshChapters,
}: UseNoteProtectionActionsOptions) {
  const trashButtonHoldRef = useRef<(() => void) | null>(null)
  /** Set when the Trash button's hold completed: the click its release dispatches selects nothing. */
  const trashButtonHoldClaimedRef = useRef(false)

  const clearTrashButtonHold = useCallback(() => {
    if (trashButtonHoldRef.current === null) return
    trashButtonHoldRef.current()
    trashButtonHoldRef.current = null
  }, [])

  const applyProtectedNoteDestination = useCallback(async (noteId: string, destination: 'archived' | 'deleted') => {
    const summary = notes.find((note) => note.id === noteId)
    await applyProtectedTagDestination(noteId, summary?.tags ?? [], destination)

    // Trashing a parent un-archives any of its own archived chapters: an
    // archived chapter is only ever reachable through its parent's Archive
    // fold-out row (App.tsx's archivedChaptersByParentId), and a trashed
    // parent has no such row, so leaving them archived would strand them
    // out of sight until the parent came back. Reattaching them instead
    // (clear the tag, restoreDetachedChapter to their remembered position)
    // folds them back into the parent's own chapter family, so they travel
    // with it -- into Trash now, and back out again if it's restored.
    if (destination === 'deleted' && summary && !isChapterOnlyNote(summary) && window.thockdownNotes && window.thockdownChapters) {
      const archivedChapters = notes.filter((note) => (
        note.chapterOnly && note.detachedChapterParentId === noteId && isArchivedNote(note)
      ))
      for (const chapter of archivedChapters) {
        await window.thockdownNotes.removeTagFromNote({ id: chapter.id, tagName: 'archived' })
        await window.thockdownChapters.restoreDetachedChapter(chapter.id)
      }
      if (archivedChapters.length > 0 && noteId === menuIdentityNoteId) {
        await refreshChapters()
      }
    }
  }, [notes, menuIdentityNoteId, refreshChapters])

  /** Out of the Trash or the Archive, back where it was (a chapter into its parent's family). */
  const restoreNote = useCallback(async (noteId: string) => {
    const restored = notes.find((note) => note.id === noteId)
    if (!restored || (!isDeletedNote(restored) && !isArchivedNote(restored))) return
    const action: ProtectedQuickReleaseAction = isDeletedNote(restored) ? 'remove-deleted' : 'remove-archived'
    if (!window.thockdownNotes) return
    if (!persistenceReady) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    try {
      await flushPendingSaveNow()

      await window.thockdownNotes.removeTagFromNote({ id: noteId, tagName: action === 'remove-archived' ? 'archived' : 'deleted' })

      // Whichever protected tag was just cleared, a chapter carrying it was
      // detached (see detachChapter) -- reattach it at its remembered
      // position, and refresh the chapter bar if its parent is the family
      // currently on screen.
      const summary = notes.find((note) => note.id === noteId)
      const isChapterOnly = summary ? isChapterOnlyNote(summary) : false
      if (isChapterOnly && window.thockdownChapters) {
        const restored = await window.thockdownChapters.restoreDetachedChapter(noteId)
        if (restored && restored.parentNoteId === menuIdentityNoteId) {
          await refreshChapters()
        }
      }

      await refreshNotes(activeNoteId ?? noteId)
      if (wantsNote(noteId)) {
        await activateNote(noteId)
      }
    } catch (error) {
      console.error('Failed to restore note', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [activateNote, activeNoteId, flushPendingSaveNow, persistenceReady, refreshNotes, noteTransitionLockRef, notes, menuIdentityNoteId, refreshChapters, wantsNote])

  const closeExternalNoteWithoutSaving = useCallback(async (noteId: string) => {
    if (!window.thockdownNotes) return

    // Before the deletion, and of THIS note: the active one may be another.
    noteDocuments.cancelSave(noteId)

    externalNoteOriginalTextByIdRef.current.delete(noteId)

    try {
      await window.thockdownNotes.deleteNote({ id: noteId })
      onNotePermanentlyDeleted?.(noteId)
      setNotes((previous) => previous.filter((note) => note.id !== noteId))

      if (wantsNote(noteId)) {
        setActiveNoteId(null)
        commitEditorText('')
      }
    } catch (error) {
      console.error('Failed to delete external temp note', error)
    }
  }, [noteDocuments, externalNoteOriginalTextByIdRef, setNotes, setActiveNoteId, commitEditorText, onNotePermanentlyDeleted, wantsNote])

  const handleSaveButtonClick = useCallback(async (noteId: string) => {
    const summary = notes.find((note) => note.id === noteId)
    if (!summary || !isExternalNote(summary)) return
    if (!window.thockdownNotes || !window.thockdownExternalFiles) return

    if (activeNoteId !== noteId) {
      await activateNote(noteId)
    }

    try {
      await saveExternalNote(noteId, {
        noteDocuments,
        externalFiles: window.thockdownExternalFiles,
        notes: window.thockdownNotes,
        onBaseline: (id, text) => externalNoteOriginalTextByIdRef.current.set(id, text),
        onSaved: (saved, text) => setNotes((previous) => withSavedNote(previous, saved, text)),
      })
    } catch (error) {
      console.error('Failed to save external note', error)
    }
  }, [activateNote, activeNoteId, externalNoteOriginalTextByIdRef, noteDocuments, notes, setNotes])

  const handleCloseButtonClick = useCallback((noteId: string) => {
    void closeExternalNoteWithoutSaving(noteId)
  }, [closeExternalNoteWithoutSaving])

  const handleArchiveClick = useCallback(async (noteId: string) => {
    if (!window.thockdownNotes || !persistenceReady) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    try {
      await flushPendingSaveNow()
      await applyProtectedNoteDestination(noteId, 'archived')
      await refreshNotes(activeNoteId ?? noteId)
      if (wantsNote(noteId)) {
        setActiveNoteId(null)
        commitEditorText('')
      }
    } catch (error) {
      console.error('Failed to archive note', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [activeNoteId, applyProtectedNoteDestination, flushPendingSaveNow, persistenceReady, refreshNotes, noteTransitionLockRef, setActiveNoteId, commitEditorText, wantsNote])

  const handleTrashClick = useCallback(async (noteId: string) => {
    if (!window.thockdownNotes || !persistenceReady) return
    if (noteTransitionLockRef.current) return

    const summary = notes.find((note) => note.id === noteId)
    const isCurrentlyDeleted = summary ? isDeletedNote(summary) : false

    noteTransitionLockRef.current = true
    try {
      await flushPendingSaveNow()

      if (isCurrentlyDeleted) {
        await window.thockdownNotes.deleteNote({ id: noteId })
        onNotePermanentlyDeleted?.(noteId)
      } else {
        await applyProtectedNoteDestination(noteId, 'deleted')
      }

      await refreshNotes(activeNoteId ?? noteId)
      if (wantsNote(noteId)) {
        setActiveNoteId(null)
        commitEditorText('')
      }
    } catch (error) {
      console.error('Failed to trash note', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [activeNoteId, applyProtectedNoteDestination, flushPendingSaveNow, notes, persistenceReady, refreshNotes, noteTransitionLockRef, setActiveNoteId, commitEditorText, onNotePermanentlyDeleted, wantsNote])

  const purgeDeletedNotesPermanently = useCallback(async () => {
    if (!window.thockdownNotes) return
    if (!persistenceReady) return
    if (noteTransitionLockRef.current) return

    const deletedNoteIds = notes
      .filter((note) => isDeletedNote(note))
      .map((note) => note.id)

    if (deletedNoteIds.length === 0) {
      return
    }

    noteTransitionLockRef.current = true
    try {
      await flushPendingSaveNow()

      for (const noteId of deletedNoteIds) {
        await window.thockdownNotes.deleteNote({ id: noteId })
        onNotePermanentlyDeleted?.(noteId)
      }

      const activeDeleted = deletedNoteIds.some(wantsNote)
      await refreshNotes(activeDeleted ? null : activeNoteId)

      if (activeDeleted) {
        setActiveNoteId(null)
        commitEditorText('')
      }
    } catch (error) {
      console.error('Failed to permanently purge deleted notes', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [activeNoteId, flushPendingSaveNow, notes, persistenceReady, refreshNotes, noteTransitionLockRef, setActiveNoteId, commitEditorText, onNotePermanentlyDeleted, wantsNote])

  /** The Trash section button: a held left press empties the trash. */
  const handleTrashViewButtonPointerDown = useCallback((event: PointerEvent<HTMLButtonElement>) => {
    trashButtonHoldClaimedRef.current = false
    if (event.button !== 0 || !notes.some((note) => isDeletedNote(note))) return
    clearTrashButtonHold()
    trashButtonHoldRef.current = armHold(() => {
      trashButtonHoldRef.current = null
      trashButtonHoldClaimedRef.current = true
      void purgeDeletedNotesPermanently()
    }, HOLD_CONFIRM_MS)
  }, [clearTrashButtonHold, notes, purgeDeletedNotesPermanently])

  /** Leaving the button ends a hold, and a completed one's release then dispatches no click to swallow. */
  const leaveTrashViewButton = useCallback(() => {
    clearTrashButtonHold()
    trashButtonHoldClaimedRef.current = false
  }, [clearTrashButtonHold])

  /** True once for the click that ends a completed hold, which then does nothing else. */
  const consumeTrashViewHoldClick = useCallback(() => {
    const claimed = trashButtonHoldClaimedRef.current
    trashButtonHoldClaimedRef.current = false
    return claimed
  }, [])

  useEffect(() => clearTrashButtonHold, [clearTrashButtonHold])

  return {
    clearTrashButtonHold,
    consumeTrashViewHoldClick,
    leaveTrashViewButton,
    handleTrashViewButtonPointerDown,
    restoreNote,
    handleSaveButtonClick,
    handleCloseButtonClick,
    handleArchiveClick,
    handleTrashClick,
    purgeDeletedNotesPermanently,
  }
}

export type UseNoteProtectionActionsResult = ReturnType<typeof useNoteProtectionActions>
