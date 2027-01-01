import { useCallback, useEffect, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { useNoteSnapshots } from '../editor/useNoteSnapshots'
import { contentKeyMatcher } from '@thockdown/notes/store/snapshotFacts'
import type { PreviewedSnapshot } from './usePreviewedSnapshot'
import type { NoteSnapshotEntry } from '@thockdown/notes/store/noteLifecycle'
import type { PlacedSnapshot } from '../editor/SnapshotTimelineCurve'
import { ZERO_EDITOR_SELECTION, ZERO_VIEWPORT_LINES, type EditRestoreSnapshot } from '../editor/EditRestoreMath'
import { DEFAULT_EDITOR_SECTION_ID } from '../shared/sections'

const MERGE_ADJACENCY_THRESHOLD_PX = 10

/** A snapshot with its text, or null for the live text: asked for as null, or deleted meanwhile. */
async function readSnapshot(entry: NoteSnapshotEntry | undefined): Promise<PreviewedSnapshot | null> {
  const content = entry ? await window.thockdownNotes?.readNoteSnapshot({ snapshotId: entry.id }) : null
  return entry && typeof content === 'string' ? { id: entry.id, noteId: entry.noteId, content } : null
}

/**
 * The snapshots standing so close to a newer one on the rail that they are
 * folded into it. Never the newest record of an external note's file: it is
 * what the note is compared with to tell whether it has unsaved changes
 * (databaseService.ts's getLatestFromDiskSnapshot, which likewise means the
 * one recorded last, whatever its time says).
 */
export function computeSnapshotsToDelete(
  placements: readonly PlacedSnapshot[],
  trackLengthPx: number,
  automaticOnly: boolean,
): number[] {
  if (placements.length < 2 || trackLengthPx <= 0) return []

  const sortedByNewestFirst = [...placements].sort((a, b) => {
    if (a.ageMs !== b.ageMs) return a.ageMs - b.ageMs
    return b.timestamp.localeCompare(a.timestamp)
  })

  const toDelete: number[] = []
  let anchor = sortedByNewestFirst[0]

  for (let i = 1; i < sortedByNewestFirst.length; i += 1) {
    const candidate = sortedByNewestFirst[i]
    const isAdjacent = (anchor.ratio - candidate.ratio) * trackLengthPx <= MERGE_ADJACENCY_THRESHOLD_PX

    if (!isAdjacent) {
      anchor = candidate
      continue
    }

    const anchorIsManual = anchor.isManual
    const candidateIsManual = candidate.isManual
    const oneManualOneAutomatic = anchorIsManual !== candidateIsManual
    const bothManual = anchorIsManual && candidateIsManual

    if (oneManualOneAutomatic) {
      const automaticSnapshot = anchorIsManual ? candidate : anchor
      const latestSnapshot = sortedByNewestFirst[0]
      if (automaticSnapshot.id === latestSnapshot.id) {
        // Never delete the latest snapshot, even if it's automatic and
        // adjacent to a manual snapshot. Continue compacting from the
        // manual snapshot instead.
        if (automaticSnapshot === anchor) {
          anchor = candidate
        }
        continue
      }

      toDelete.push(automaticSnapshot.id)
      if (automaticSnapshot === anchor) {
        anchor = candidate
      }
      continue
    }

    if (automaticOnly && bothManual) {
      anchor = candidate
      continue
    }

    // Same type (both manual or both automatic): delete the older snapshot.
    toDelete.push(candidate.id)
  }

  const fileBaselineId = Math.max(...placements.map((placement) => (placement.isFromDisk ? placement.id : -1)))
  return toDelete.filter((id) => id !== fileBaselineId)
}

export interface UseNoteSnapshotTimelineOptions {
  activeNoteId: string | null
  /** The live text and its version -- see useDisplayedNoteText.ts for why it is never passed as a string. */
  readEditorText: () => string
  editorTextVersion: number
  /**
   * Written here, during render, with the previewed snapshot (null when
   * showing the live note). Owned by the caller because
   * useEditorSectionMount, declared before this hook, reads it too.
   */
  previewedSnapshotRef: MutableRefObject<PreviewedSnapshot | null>
  /** usePreviewedSnapshot's. */
  previewedSnapshot: PreviewedSnapshot | null
  showSnapshot: (snapshot: null | Promise<PreviewedSnapshot | null>) => void
  letGoOfSnapshots: (snapshotIds: readonly number[]) => void
  /** Saves where the reader is in what is shown, the live text or a snapshot, before it is left. */
  persistActiveNoteEditModeStateNow: () => Promise<void>
  /** Saves the shown snapshot's own position before it is left (see docs/editor-contract.md's Viewport Model section). */
  savePreviewedSnapshotPosition: () => Promise<boolean>
  flushPendingSaveNow: () => Promise<void>
  applyEditRestoreSnapshot: (
    snapshot: EditRestoreSnapshot,
    options?: { restoreFullSelection?: boolean; focusAfterApply?: boolean; onComplete?: () => void },
  ) => void
  editModeSnapshotByNoteIdRef: MutableRefObject<Map<string, EditRestoreSnapshot>>
  refreshNotes: () => Promise<void>
  activateNote: (noteId: string, overrideCursorPos?: number) => Promise<void>
  /** True while viewing the auto-TOC or auto-Open-Items chapter -- their content is a materialized view regenerated from live state (EditorSection.tsx's handleManualSaveOrRefresh), not something a person edits, so a snapshot history for it is meaningless. Suppresses the periodic automatic-snapshot capture and both auto-compaction passes below; the manual-save button stays live but is rewired by the caller to trigger a regeneration instead of a snapshot. */
  isViewingEphemeralAutoChapter: boolean
  /** True while viewing a frozen (isTimeless) note -- its entire snapshot history was already permanently deleted the moment it was frozen (databaseService.ts's freezeNoteFamily), and every write to `note_snapshots` for it is rejected at the database layer (assertNotTimeless) until it's unfrozen. Suppresses the periodic automatic-snapshot capture below the same way isViewingEphemeralAutoChapter does, so the interval doesn't keep retrying a write that can only ever fail -- found live as a steady stream of uncaught "is timeless and cannot be altered" errors from notes left open and frozen. */
  isViewingTimelessNote: boolean
}

/**
 * Time Machine snapshot state and history-compaction logic for one editor
 * section -- extracted verbatim from App.tsx with zero behavior change.
 */
export function useNoteSnapshotTimeline({
  activeNoteId,
  readEditorText,
  editorTextVersion,
  previewedSnapshotRef,
  previewedSnapshot,
  showSnapshot,
  letGoOfSnapshots,
  persistActiveNoteEditModeStateNow,
  savePreviewedSnapshotPosition,
  flushPendingSaveNow,
  applyEditRestoreSnapshot,
  editModeSnapshotByNoteIdRef,
  refreshNotes,
  activateNote,
  isViewingEphemeralAutoChapter,
  isViewingTimelessNote,
}: UseNoteSnapshotTimelineOptions) {
  const [timelineCurveConstant, setTimelineCurveConstant] = useState(10)
  const [timelineTrackLengthPx, setTimelineTrackLengthPx] = useState(0)
  const noteSnapshots = useNoteSnapshots(DEFAULT_EDITOR_SECTION_ID, activeNoteId, readEditorText, editorTextVersion, timelineCurveConstant)
  const { latestContentKey, refresh: refreshSnapshots } = noteSnapshots
  const lastAutoCompactNoteIdRef = useRef<string | null>(null)

  useEffect(() => {
    setTimelineCurveConstant(16)
  }, [activeNoteId])

  // What the section DISPLAYS: the previewed snapshot's content while one is
  // being browsed, otherwise the live text. Published as a reader and a key
  // rather than as a string, for useDisplayedNoteText.ts's reason. The ref is
  // written during render (not in an effect) so everything reading it on
  // this commit sees the snapshot that is shown.
  const isPreviewingSnapshot = previewedSnapshot !== null
  previewedSnapshotRef.current = previewedSnapshot
  const readDisplayedText = useCallback(
    () => previewedSnapshotRef.current?.content ?? readEditorText(),
    [previewedSnapshotRef, readEditorText],
  )
  /**
   * Changes exactly when `readDisplayedText()` may return something new: on
   * every live commit, and on entering, leaving or moving between snapshots.
   * A live edit while previewing is not displayed (useEditorSectionMount's
   * onTextChange ignores the editor while it shows history), so the version
   * is not part of a snapshot's key.
   */
  const displayedTextKey = previewedSnapshot ? `snapshot:${previewedSnapshot.id}` : `live:${editorTextVersion}`

  const { snapshotsById } = noteSnapshots
  const handleNavigateSnapshot = useCallback((snapshotId: number | null) => {
    if (snapshotId !== null && !snapshotsById.has(snapshotId)) return
    // Where the reader is in what is shown now, the live text or another
    // snapshot, is saved before it is replaced: afterwards the editor no
    // longer knows, and the note may be left from the snapshot. For the live
    // text it is also what returning to the present restores.
    const positionSaved = persistActiveNoteEditModeStateNow()
      .catch((error: unknown) => console.warn('Failed to save the position before showing a snapshot', error))
    // So is an edit not yet written -- browsing history never drops one.
    const saved = Promise.all([positionSaved, flushPendingSaveNow()])
    showSnapshot(readSnapshot(snapshotsById.get(snapshotId ?? -1)).then((snapshot) => saved.then(() => snapshot)))
  }, [flushPendingSaveNow, persistActiveNoteEditModeStateNow, showSnapshot, snapshotsById])

  const compactAutomaticSnapshots = useCallback(async () => {
    if (!activeNoteId || timelineTrackLengthPx <= 0 || noteSnapshots.placements.length < 2 || !window.thockdownNotes) return

    const compactDeletes = computeSnapshotsToDelete(noteSnapshots.placements, timelineTrackLengthPx, true)
    if (compactDeletes.length === 0) return

    await window.thockdownNotes.deleteNoteSnapshots({ snapshotIds: compactDeletes })

    await noteSnapshots.refresh()
    letGoOfSnapshots(compactDeletes)
  }, [activeNoteId, noteSnapshots, timelineTrackLengthPx, letGoOfSnapshots])

  const handleCreateManualSnapshot = useCallback(async () => {
    // The save point is of the live text, so that is what is shown.
    showSnapshot(null)
    await noteSnapshots.createManualSnapshot()
    await compactAutomaticSnapshots()
  }, [compactAutomaticSnapshots, noteSnapshots, showSnapshot])

  const handleMergeAdjacentSnapshots = useCallback(async () => {
    if (!activeNoteId || timelineTrackLengthPx <= 0 || noteSnapshots.placements.length < 2 || !window.thockdownNotes) return

    const toDelete = computeSnapshotsToDelete(noteSnapshots.placements, timelineTrackLengthPx, false)

    await window.thockdownNotes.deleteNoteSnapshots({ snapshotIds: toDelete })

    await noteSnapshots.refresh()
    letGoOfSnapshots(toDelete)
  }, [activeNoteId, noteSnapshots, timelineTrackLengthPx, letGoOfSnapshots])

  useEffect(() => {
    if (!activeNoteId || isPreviewingSnapshot || isViewingEphemeralAutoChapter || isViewingTimelessNote) return
    const notesApi = window.thockdownNotes
    if (!notesApi) return

    const takeAutomaticSnapshot = async () => {
      const currentText = readEditorText()

      if (noteSnapshots.placements.length >= 2 && timelineTrackLengthPx > 0) {
        const automaticDeletes = computeSnapshotsToDelete(noteSnapshots.placements, timelineTrackLengthPx, true)
        if (automaticDeletes.length > 0) {
          await notesApi.deleteNoteSnapshots({ snapshotIds: automaticDeletes })
          await refreshSnapshots()
        }
      }

      if (latestContentKey === null || !contentKeyMatcher(currentText).matches(latestContentKey)) {
        await notesApi.saveNoteSnapshot({ id: activeNoteId, content: currentText, isManual: false })
        await refreshSnapshots()
      }
    }
    // Once, a minute after the last change to anything it reads: a second
    // look at the same text and the same marks could only find the same
    // answer, at the cost of two passes over the whole note. A failed one is
    // tried again.
    let timeoutId: number
    let isStopped = false
    const arm = () => {
      timeoutId = window.setTimeout(() => {
        takeAutomaticSnapshot().catch((error) => {
          console.error('[time-machine] taking an automatic snapshot failed', error)
          if (!isStopped) arm()
        })
      }, 60 * 1000)
    }
    arm()

    return () => {
      isStopped = true
      window.clearTimeout(timeoutId)
    }
    // editorTextVersion is not read: listing it restarts the minute on every
    // edit, so an automatic snapshot waits for a minute without one.
  }, [activeNoteId, editorTextVersion, latestContentKey, noteSnapshots.placements, refreshSnapshots, isPreviewingSnapshot, timelineTrackLengthPx, readEditorText, isViewingEphemeralAutoChapter, isViewingTimelessNote])

  const handleReturnToPresent = useCallback(() => {
    if (isPreviewingSnapshot) {
      // Leaving this snapshot for the present -- persist its own canonical
      // BLOCK first, same as handleNavigateSnapshot, so it's restored to
      // the same spot next time it's opened.
      void savePreviewedSnapshotPosition()
    }
    // Also while the live text is still shown: a snapshot may be about to be.
    showSnapshot(null)

    // Ensure the editor is returned to edit mode even when the note text
    // itself didn't change (e.g. the selected snapshot was identical to
    // the present). Reapply the cached edit-mode snapshot and focus the
    // editor so that contentEditable and input handlers are active.
    if (activeNoteId) {
      const cached = editModeSnapshotByNoteIdRef.current.get(activeNoteId)
      applyEditRestoreSnapshot(
        cached ?? {
          noteId: activeNoteId,
          collapsedSelection: ZERO_EDITOR_SELECTION,
          fullSelection: ZERO_EDITOR_SELECTION,
          viewport: ZERO_VIEWPORT_LINES,
        },
        { restoreFullSelection: Boolean(cached), focusAfterApply: true },
      )
    }
  }, [isPreviewingSnapshot, activeNoteId, applyEditRestoreSnapshot, savePreviewedSnapshotPosition, editModeSnapshotByNoteIdRef, showSnapshot])

  const handleBranchOpened = useCallback(async (newNoteId: string) => {
    showSnapshot(null)
    await refreshNotes()
    void activateNote(newNoteId)
  }, [activateNote, refreshNotes, showSnapshot])

  const handleBranchError = useCallback((message: string) => {
    console.error('Snapshot branch failed:', message)
  }, [])

  useEffect(() => {
    if (!activeNoteId || isPreviewingSnapshot || isViewingEphemeralAutoChapter || timelineTrackLengthPx <= 0 || noteSnapshots.placements.length < 2 || !window.thockdownNotes) return
    if (lastAutoCompactNoteIdRef.current === activeNoteId) return

    lastAutoCompactNoteIdRef.current = activeNoteId
    void compactAutomaticSnapshots()
  }, [activeNoteId, compactAutomaticSnapshots, isPreviewingSnapshot, isViewingEphemeralAutoChapter, noteSnapshots.placements.length, timelineTrackLengthPx])

  return {
    noteSnapshots,
    timelineCurveConstant,
    setTimelineCurveConstant,
    timelineTrackLengthPx,
    setTimelineTrackLengthPx,
    isPreviewingSnapshot,
    readDisplayedText,
    displayedTextKey,
    handleNavigateSnapshot,
    handleCreateManualSnapshot,
    handleMergeAdjacentSnapshots,
    handleReturnToPresent,
    handleBranchOpened,
    handleBranchError,
  }
}
