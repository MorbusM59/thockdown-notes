import { memoWithStableCallbacks } from '@thockdown/interaction/stableProps'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PlacedSnapshot } from './SnapshotTimelineCurve'
import { clusterPlacements } from './SnapshotTimelineCurve'
import { SnapshotMark } from './SnapshotMark'
import type { NoteSnapshotEntry } from '@thockdown/notes/store/noteLifecycle'
import { useNonPassiveWheel } from '@thockdown/interaction/useNonPassiveWheel'

// Reuses the same rail visual language as CompactScrollbarSlider (the
// filter/settings sliders) via the shared .utility-setting-scrollbar-*
// classes -- this is meant to look like a sibling of that component, not a
// new visual idiom.
//
// All marks (including the synthetic "present" mark) share ONE position
// formula (markLeftStyle, below), inset by half a mark's width on each end
// so a mark at ratio 0 or 1 stays fully inside the rail instead of having
// its center sit exactly on the boundary (which pushes half of it outside).
// There's deliberately no separately-positioned "thumb" element: earlier
// versions had one, positioned with a different formula than the marks, so
// the two could only ever coincide by coincidence. The viewed mark's own
// inner fill is the selection indicator, so there's nothing to keep in sync.
// What a mark's layers mean is written once, at .timeline-mark in packages/interaction/interaction.css.

export type SnapshotTimelineSliderProps = {
  sourceNoteId: string
  placements: PlacedSnapshot[]
  snapshotsById: Map<number, NoteSnapshotEntry>
  /** null = viewing the live present text. A snapshot id = previewing history (read-only). */
  activeSnapshotId: number | null
  onNavigate: (snapshotId: number | null) => void
  onBranchOpened: (newNoteId: string) => void
  onBranchError?: (message: string) => void
  curveConstant: number
  onCurveConstantChange: (nextCurveConstant: number) => void
  onTrackLengthChange?: (trackLength: number) => void
}

// A mark is the rail's thickness less 2px at each side (interaction.css's
// --timeline-mark-size, which this restates for the spacing arithmetic, from
// the measured rail, so the two read the same number). A mark's centre is pulled in from each rail end by half
// the rail's height plus 2px, which keeps the end marks clear of the ends.
const MARK_INSET_CSS = 'calc(var(--canonical-scroll-thickness) / 2 + 2px)'

function markInsetPx(railHeightPx: number): number {
  return (railHeightPx / 2) + 2
}

function markSizePx(railHeightPx: number): number {
  return railHeightPx - 4
}

/** Before the rail is measured: the same position, unrounded, for one frame. */
function markLeftStyle(ratio: number): string {
  return `calc(${MARK_INSET_CSS} + (${ratio} * (100% - 2 * ${MARK_INSET_CSS})) - var(--timeline-mark-size) / 2)`
}

const MINUTES_PER_HOUR = 60
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR
const MINUTES_PER_MONTH = 30 * MINUTES_PER_DAY
const MINUTES_PER_YEAR = 12 * MINUTES_PER_MONTH

// The wheel-zoom range for the timeline's cut-off: 30 minutes at the
// narrowest, 10 years at the widest. curveConstant is a log2(minutes)
// exponent (see SnapshotTimelineCurve.ts), so these are derived rather than
// separately hand-picked, to stay exactly in sync with whatever the minute
// conversion constants above say a "minute" is.
const MIN_CURVE_CONSTANT = Math.log2(30)
const MAX_CURVE_CONSTANT = Math.log2(10 * MINUTES_PER_YEAR)

function formatTimescaleLabel(curveConstant: number): string {
  const timescaleMinutes = Math.pow(2, curveConstant)

  // Each unit hands off to the next once the value reaches double the next
  // unit's own conversion factor (e.g. 2 days = 48 hours, 2 months = 60
  // days, 2 years = 24 months) -- the same "switch once you'd otherwise show
  // a number >= 2 of the next unit" rule at every step.
  if (timescaleMinutes >= 2 * MINUTES_PER_YEAR) {
    const years = Math.round(timescaleMinutes / MINUTES_PER_YEAR)
    return `${years} year${years === 1 ? '' : 's'}`
  }

  if (timescaleMinutes >= 2 * MINUTES_PER_MONTH) {
    const months = Math.round(timescaleMinutes / MINUTES_PER_MONTH)
    return `${months} month${months === 1 ? '' : 's'}`
  }

  if (timescaleMinutes >= 2 * MINUTES_PER_DAY) {
    const days = Math.round(timescaleMinutes / MINUTES_PER_DAY)
    return `${days} day${days === 1 ? '' : 's'}`
  }

  if (timescaleMinutes >= 2 * MINUTES_PER_HOUR) {
    const hours = Math.round(timescaleMinutes / MINUTES_PER_HOUR)
    return `${hours} hour${hours === 1 ? '' : 's'}`
  }

  const minutes = Math.round(timescaleMinutes)
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}

export const SnapshotTimelineSlider = memoWithStableCallbacks(function SnapshotTimelineSlider({
  sourceNoteId,
  placements,
  snapshotsById,
  activeSnapshotId,
  onNavigate,
  onBranchOpened,
  onBranchError,
  curveConstant,
  onCurveConstantChange,
  onTrackLengthChange,
}: SnapshotTimelineSliderProps) {
  const railRef = useRef<HTMLDivElement | null>(null)
  const [railWidthPx, setRailWidthPx] = useState(0)
  const [railHeightPx, setRailHeightPx] = useState(0)

  useLayoutEffect(() => {
    const rail = railRef.current
    if (!rail) return

    const updateWidth = () => {
      const { width, height } = rail.getBoundingClientRect()
      setRailWidthPx(width)
      setRailHeightPx(height)
      onTrackLengthChange?.(Math.max(0, width - markInsetPx(height) * 2))
    }
    updateWidth()

    const observer = new ResizeObserver(() => updateWidth())
    observer.observe(rail)
    return () => observer.disconnect()
  }, [onTrackLengthChange])

  const automaticClusters = useMemo(
    () => clusterPlacements(placements.filter((placement) => !placement.isManual)),
    [placements],
  )
  const manualMarks = useMemo(
    () => placements.filter((placement) => placement.isManual),
    [placements],
  )

  // Manual snapshots should always render individually; only automatic
  // history marks get clustered to reduce visual clutter.
  const historyMarks = useMemo(() => {
    const fromClusters = automaticClusters.map((cluster) => cluster[0])
    return [...manualMarks, ...fromClusters].sort((a, b) => {
      if (a.ratio !== b.ratio) return a.ratio - b.ratio
      const timeCompare = a.timestamp.localeCompare(b.timestamp)
      if (timeCompare !== 0) return timeCompare
      return a.id - b.id
    })
  }, [automaticClusters, manualMarks])

  const historyMarksToRender = historyMarks

  const orderedNavTargets = useMemo(
    () => [...historyMarks.map((m) => m.id as number | null), null],
    [historyMarks],
  )


  const historyMarkLeftStyles = useMemo(() => {
    const marks = historyMarksToRender
    if (railWidthPx <= 0 || railHeightPx <= 0 || marks.length === 0) {
      return marks.map((mark) => markLeftStyle(mark.ratio))
    }

    const MARK_INSET_PX = markInsetPx(railHeightPx)
    const usableWidth = Math.max(0, railWidthPx - MARK_INSET_PX * 2)
    // Every mark has the same footprint whatever its state, so neighbours
    // are kept one mark plus 2px apart, centre to centre.
    const markSize = markSizePx(railHeightPx)
    const minGap = markSize + 2
    const renderedCenters = marks.map((mark) => MARK_INSET_PX + mark.ratio * usableWidth)

    // Two passes keep every pair of neighbours at least minGap apart.
    // Right to left: a mark crowded by its right neighbour yields leftwards,
    // and the last mark never passes the right edge. Left to right: marks
    // that the first pass pushed past the left edge -- typically several
    // snapshots older than the cut-off, which all have ratio 0 -- are pushed
    // back rightwards, so they stack at the far end at the minimum spacing
    // instead of collapsing onto one point. Only when the marks cannot fit
    // on the rail at all do they overrun the right edge.
    const last = marks.length - 1
    renderedCenters[last] = Math.min(renderedCenters[last], railWidthPx - MARK_INSET_PX)
    for (let i = last - 1; i >= 0; i -= 1) {
      renderedCenters[i] = Math.min(renderedCenters[i], renderedCenters[i + 1] - minGap)
    }
    renderedCenters[0] = Math.max(renderedCenters[0], MARK_INSET_PX)
    for (let i = 1; i <= last; i += 1) {
      renderedCenters[i] = Math.max(renderedCenters[i], renderedCenters[i - 1] + minGap)
    }

    // The left EDGE is rounded, not the centre: a mark is a whole number of
    // pixels wide, so a whole-pixel edge keeps every ring on the pixel grid.
    return renderedCenters.map((center) => `${Math.round(center - markSize / 2)}px`)
  }, [historyMarksToRender, railWidthPx, railHeightPx])

  const handleKeyDown = useCallback((event: React.KeyboardEvent) => {
    const currentIndex = orderedNavTargets.findIndex((id) => id === activeSnapshotId)
    const safeIndex = currentIndex === -1 ? orderedNavTargets.length - 1 : currentIndex

    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      const prev = orderedNavTargets[Math.max(0, safeIndex - 1)]
      onNavigate(prev)
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      const next = orderedNavTargets[Math.min(orderedNavTargets.length - 1, safeIndex + 1)]
      onNavigate(next)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      onNavigate(orderedNavTargets[0])
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      onNavigate(null)
    }
  }, [activeSnapshotId, onNavigate, orderedNavTargets])

  const handleWheel = useCallback(
    (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()

      const delta = event.deltaY
      if (delta === 0) return

      const nextCurveConstant = delta < 0 ? curveConstant / 1.1 : curveConstant * 1.1
      onCurveConstantChange(Math.min(MAX_CURVE_CONSTANT, Math.max(MIN_CURVE_CONSTANT, nextCurveConstant)))
    },
    [curveConstant, onCurveConstantChange],
  )

  useNonPassiveWheel(railRef, handleWheel)

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Snapshot history"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={orderedNavTargets.length - 1}
      aria-valuenow={orderedNavTargets.findIndex((id) => id === activeSnapshotId)}
      className="utility-setting-scrollbar-shell snapshot-timeline-shell"
      onKeyDown={handleKeyDown}
    >
      <div
        className="utility-setting-scrollbar-rail snapshot-timeline-rail"
        ref={railRef}
        data-tooltip={`Cut-off: ${formatTimescaleLabel(curveConstant)}`}
      >
        {historyMarksToRender.map((mark, index) => (
          <SnapshotMark
            key={mark.id}
            sourceNoteId={sourceNoteId}
            placement={mark}
            snapshotRecord={snapshotsById.get(mark.id)}
            isActive={mark.id === activeSnapshotId}
            onNavigate={onNavigate}
            onBranchOpened={onBranchOpened}
            onBranchError={onBranchError}
            leftStyle={historyMarkLeftStyles[index]}
          />
        ))}
      </div>
    </div>
  )
})
