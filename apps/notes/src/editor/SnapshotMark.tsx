import { useCallback, useMemo } from 'react'
import type { PlacedSnapshot } from './SnapshotTimelineCurve'
import { useHoldToBranch } from './useHoldToBranch'
import type { NoteSnapshotRecord } from './useNoteSnapshots'
import { countWords } from './WordCount'

const ONE_DAY_MS = 24 * 60 * 60 * 1000

function formatSnapshotTooltip(record: NoteSnapshotRecord): string {
  const timestamp = new Date(record.timestamp)
  const now = new Date()
  const isSameDay =
    timestamp.getFullYear() === now.getFullYear() &&
    timestamp.getMonth() === now.getMonth() &&
    timestamp.getDate() === now.getDate()

  const elapsedMs = Math.max(0, now.getTime() - timestamp.getTime())
  const days = Math.floor(elapsedMs / ONE_DAY_MS)
  const hours = String(timestamp.getHours()).padStart(2, '0')
  const minutes = String(timestamp.getMinutes()).padStart(2, '0')
  const wordCount = countWords(record.content)
  const dayPrefix = isSameDay ? '' : `[${days}] `
  return `${dayPrefix}${hours}:${minutes} (${wordCount})`
}

type SnapshotMarkProps = {
  sourceNoteId: string
  placement: PlacedSnapshot
  snapshotRecord?: NoteSnapshotRecord
  isActive: boolean
  leftStyle: string
  onNavigate: (snapshotId: number | null) => void
  onBranchOpened: (newNoteId: string) => void
  onBranchError?: (message: string) => void
}

export function SnapshotMark({
  sourceNoteId,
  placement,
  snapshotRecord,
  isActive,
  leftStyle,
  onNavigate,
  onBranchOpened,
  onBranchError,
}: SnapshotMarkProps) {
  const doBranch = useCallback(() => {
    if (!window.thockdownNotes) return
    window.thockdownNotes
      .branchNoteFromSnapshot({ sourceNoteId, snapshotId: placement.id })
      .then((branched) => onBranchOpened(branched.id))
      .catch((err: unknown) => {
        onBranchError?.(err instanceof Error ? err.message : 'Could not branch this snapshot.')
      })
  }, [onBranchError, onBranchOpened, placement.id, sourceNoteId])

  const { isHolding, progress, handlers } = useHoldToBranch(doBranch)

  // formatSnapshotTooltip runs a full regex word-count over the snapshot's
  // entire content (up to the size of the whole note, e.g. ~1.5MB) -- inlined
  // directly in the `title` attribute below, it was being recomputed on
  // every render of this component, not just when a tooltip is actually
  // shown. Every keystroke re-renders the whole editor tree (setActiveNoteText
  // et al.), so this mark -- unrelated to the current edit -- was paying that
  // cost on every single keystroke too. snapshotRecord is a stable object
  // reference across re-renders unless the underlying snapshots list itself
  // changes (see useNoteSnapshots.ts's snapshotsById, keyed on the same
  // `snapshots` array), so memoizing on it is safe and exact -- not a
  // caching heuristic with a hazard class, just avoiding redundant work on
  // an unchanged input.
  const tooltip = useMemo(
    () => (snapshotRecord ? formatSnapshotTooltip(snapshotRecord) : undefined),
    [snapshotRecord],
  )

  return (
    <div
      className={[
        'timeline-mark snapshot-timeline-mark',
        // A from-disk snapshot can be manual or automatic as well; what marks
        // it out is where its CONTENT came from, and it reads as the heaviest
        // of the three whichever it is.
        placement.isManual || placement.isFromDisk ? 'has-outer-ring' : '',
        placement.isFromDisk ? 'has-band' : '',
        isActive ? 'has-inner-fill' : '',
      ].filter(Boolean).join(' ')}
      style={{ left: leftStyle }}
      onClick={(event: React.MouseEvent) => {
        if (event.button !== 0) return
        event.stopPropagation()
        onNavigate(placement.id)
      }}
      data-tooltip={tooltip}
      {...handlers}
    >
      {isHolding && (
        <span
          className="timeline-mark-hold"
          style={{ '--hold-progress': progress, '--hold-arcs': 1 } as React.CSSProperties}
          aria-hidden="true"
        />
      )}
    </div>
  )
}
