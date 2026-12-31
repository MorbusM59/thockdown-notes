import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useUnchanged } from '@thockdown/interaction/stableProps'
import type { NoteSnapshotEntry } from '@thockdown/notes/store/noteLifecycle'
import { contentKeyMatcher } from '@thockdown/notes/store/snapshotFacts'
import {
  type PlacedSnapshot,
  computeSnapshotPlacements,
} from './SnapshotTimelineCurve'

const NO_SNAPSHOTS: NoteSnapshotEntry[] = []

export type UseNoteSnapshotsResult = {
  /** All snapshots for the note, placed on the 0..1 rail. Empty while loading or if noteId is null. */
  placements: PlacedSnapshot[]
  /** Raw records, newest first -- what the timeline shows of each mark, without its text. */
  snapshotsById: Map<number, NoteSnapshotEntry>
  /** Snapshot ids whose content matches the current live present text (contentKey). */
  snapshotIdsMatchingPresent: Set<number>
  /** True while the initial fetch for the current noteId is in flight. */
  isLoading: boolean
  /** The content key of the most recent snapshot, whether manual or automatic; null if there is none. */
  latestContentKey: string | null
  /** Whether the live text differs from the latest manual snapshot (or there is no manual snapshot at all). */
  hasPendingManualChanges: boolean
  /** Re-fetches from the DB -- call after a save or a branch so the rail reflects the new snapshot immediately. */
  refresh: () => Promise<void>
  /** Records a manual snapshot of the live text and refreshes. */
  createManualSnapshot: () => Promise<void>
}

/**
 * Fetches and derives everything the snapshot timeline needs for one note.
 * Deliberately does not know about pixels, sliders, or DOM -- see
 * SnapshotTimelineSlider.tsx for the rendering layer that consumes this.
 *
 * `sectionId` isn't read internally yet -- there's only one call site today,
 * and snapshots are looked up by `noteId` alone -- but it's part of the
 * signature now (mirroring useActiveNoteId/useSectionTabs) so the call site
 * already reads as "this section's timeline" rather than "the app's
 * timeline," and so a consistency check can confirm it matches the
 * sectionId every sibling section-scoped hook was given.
 */
/**
 * The live text arrives as a reader and a version rather than as a string,
 * for the reason useDisplayedNoteText.ts gives: a string here would be a
 * variable of this hook's render scope, and every memoized callback below
 * would keep one copy of the note alive per keystroke.
 */
export function useNoteSnapshots(
  sectionId: string,
  noteId: string | null,
  readLiveText: () => string,
  liveTextVersion: number,
  curveConstant = 10,
): UseNoteSnapshotsResult {
  void sectionId
  // With the note they are of: another note's are not shown while this one's load.
  const [loaded, setLoaded] = useState<{ noteId: string | null; rows: NoteSnapshotEntry[] }>({ noteId: null, rows: NO_SNAPSHOTS })
  const snapshots = loaded.noteId === noteId ? loaded.rows : NO_SNAPSHOTS
  const noteIdRef = useRef(noteId)
  const [isLoading, setIsLoading] = useState(false)
  const requestIdRef = useRef(0)

  const fetchSnapshots = useCallback(async () => {
    // A refresh asked for after a change to a note no longer shown.
    if (noteIdRef.current !== noteId || !noteId || !window.thockdownNotes) return
    const notesApi = window.thockdownNotes
    const requestId = ++requestIdRef.current
    setIsLoading(true)
    try {
      const rows = await notesApi.listNoteSnapshots({ id: noteId })
      if (requestIdRef.current === requestId) {
        setLoaded({ noteId, rows })
      }
    } catch (error) {
      // Previously uncaught: a rejected listNoteSnapshots call (e.g. a
      // database/IPC failure) surfaced as an "Uncaught (in promise)" that no
      // user would ever see, and just left the timeline silently empty.
      console.error('[useNoteSnapshots] failed to fetch snapshots for note', noteId, error)
      if (requestIdRef.current === requestId) {
        setLoaded({ noteId, rows: NO_SNAPSHOTS })
      }
    } finally {
      if (requestIdRef.current === requestId) {
        setIsLoading(false)
      }
    }
  }, [noteId])

  useEffect(() => {
    noteIdRef.current = noteId
    void fetchSnapshots()
  }, [fetchSnapshots, noteId])

  const placements = useMemo(() => {
    return computeSnapshotPlacements(snapshots, Date.now(), { curveConstant })
  }, [curveConstant, snapshots])

  const snapshotsById = useMemo(() => {
    const map = new Map<number, NoteSnapshotEntry>()
    for (const snap of snapshots) map.set(snap.id, snap)
    return map
  }, [snapshots])

  // snapshots come back newest first
  const latestManualContentKey = snapshots.find((snapshot) => snapshot.isManual)?.contentKey ?? null

  // Debounced rather than tracking every edit: the comparison
  // goes through the whole text, and snapshotIdsMatchingPresent/
  // hasPendingManualChanges below (its only consumers) purely drive the Time
  // Machine timeline's "present" dot -- a passive display, not editor state or
  // save logic -- so recomputing it synchronously on every keystroke (measured
  // live on a 1.5M-character note: ~2.9ms/keystroke mean, real but avoidable)
  // buys no correctness the debounced value doesn't already provide. Same
  // "deferred/off-critical-path work" fix as EditorSection.tsx's
  // activeNoteDocumentStats (see docs/large-document-performance-handover.md).
  // What is debounced is the VERSION; the text is read once it settles.
  const [settledLiveTextVersion, setSettledLiveTextVersion] = useState(liveTextVersion)
  useEffect(() => {
    const timeoutId = window.setTimeout(() => setSettledLiveTextVersion(liveTextVersion), 200)
    return () => window.clearTimeout(timeoutId)
  }, [liveTextVersion])

  // Both answers come out of one pass so the matcher, which holds the live
  // text, is only ever a local of this factory: held in a variable of the
  // hook's scope it would be captured, and retained, the way the raw text would.
  const { snapshotIdsMatchingPresent, hasPendingManualChanges } = useMemo(() => {
    const liveText = contentKeyMatcher(readLiveText())
    return {
      snapshotIdsMatchingPresent: new Set(snapshots.filter((snapshot) => liveText.matches(snapshot.contentKey)).map((snapshot) => snapshot.id)),
      // Nothing to be "on" yet when there is no manual snapshot.
      hasPendingManualChanges: latestManualContentKey === null || !liveText.matches(latestManualContentKey),
    }
    // settledLiveTextVersion is not read: it is the signal that the text
    // readLiveText returns has settled on a new value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshots, latestManualContentKey, readLiveText, settledLiveTextVersion])

  const latestContentKey = snapshots[0]?.contentKey ?? null

  const createManualSnapshot = useCallback(async () => {
    if (!noteId || !window.thockdownNotes) return
    await window.thockdownNotes.saveNoteSnapshot({ id: noteId, content: readLiveText(), isManual: true })
    await fetchSnapshots()
  }, [fetchSnapshots, readLiveText, noteId])

  return useUnchanged({
    placements,
    snapshotsById,
    snapshotIdsMatchingPresent,
    isLoading,
    hasPendingManualChanges,
    latestContentKey,
    refresh: fetchSnapshots,
    createManualSnapshot,
  })
}
