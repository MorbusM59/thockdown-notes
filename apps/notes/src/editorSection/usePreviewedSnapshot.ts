import { useCallback, useEffect, useRef, useState } from 'react'

/** A Time Machine snapshot as it is shown: with its text, which the timeline itself does without. */
export interface PreviewedSnapshot {
  id: number
  noteId: string
  content: string
}

export interface UsePreviewedSnapshotResult {
  /** The Time Machine snapshot this section shows in place of the live text; null shows the live text. */
  previewedSnapshot: PreviewedSnapshot | null
  /**
   * Shows the snapshot a promise brings, or the live text for null, at once or
   * in a promise. A promised one is shown only if nothing else was asked for in
   * the meantime: another snapshot, the live text, another note.
   */
  showSnapshot: (snapshot: null | Promise<PreviewedSnapshot | null>) => void
  /** Snapshots that were deleted: back to the live text if one of them is shown, whatever was shown when they were chosen for deletion. */
  letGoOfSnapshots: (snapshotIds: readonly number[]) => void
}

/**
 * Which snapshot a section shows, driven by Time Machine browsing.
 *
 * Held as the snapshot itself, never as an id to look up: a list of snapshots
 * is fetched, and can be another note's or be missing the one named. The
 * editor then showed the live text while everything asking whether a snapshot
 * was up was told yes, so what was typed was neither shown elsewhere nor
 * saved. A snapshot of another note than the section's shows nothing.
 */
export function usePreviewedSnapshot(activeNoteId: string | null): UsePreviewedSnapshotResult {
  const [chosen, setChosen] = useState<PreviewedSnapshot | null>(null)
  const requestRef = useRef(0)

  const showSnapshot = useCallback((snapshot: null | Promise<PreviewedSnapshot | null>) => {
    const request = ++requestRef.current
    if (!snapshot) {
      setChosen(null)
      return
    }
    void snapshot.then((ready) => {
      if (request === requestRef.current) setChosen(ready)
    }).catch((error) => { console.error('Reading a Time Machine snapshot failed.', error) })
  }, [])

  const letGoOfSnapshots = useCallback((snapshotIds: readonly number[]) => {
    setChosen((current) => (current && snapshotIds.includes(current.id) ? null : current))
  }, [])

  // So that coming back to the note shows its live text.
  useEffect(() => showSnapshot(null), [activeNoteId, showSnapshot])

  return { previewedSnapshot: chosen !== null && chosen.noteId === activeNoteId ? chosen : null, showSnapshot, letGoOfSnapshots }
}
