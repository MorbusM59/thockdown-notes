import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { MutableRefObject, ReactNode } from 'react'
import type { PreviewMarkdownBlock as PreviewBlock } from '../text/PreviewBlockSplit'
import { isPlannedScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { scrollSpaceChanged } from '@thockdown/interaction/scrollWrites'
import { traceScroll } from '@thockdown/interaction/scrollTrace'
import {
  findBlockAtChar,
  findBlockAtPixel,
  resolveLastScreenChars,
  resolvePreviewCharViewport,
  type PreviewBlockMeasurement,
  type PreviewCharViewport,
} from './previewCharPosition'
import {
  clampPreviewWindowRange,
  isPreviewWindowRangeUsable,
  isWithinPreviewWindow,
  planPreviewWindowAround,
  resolvePreviewWindowAdjustment,
  type PreviewWindowRange,
} from './previewWindow'
import { BeforeCommit } from './BeforeCommit'
import { measurePreviewBlockGeometry, resolvePreviewEdgeBlockClass } from './previewBlockGeometry'

/**
 * The windowed preview: the scroller holds a moving run of blocks, and
 * nothing else exists.
 *
 * See previewWindow.ts for what a window is and why the runway is sized the
 * way it is. This module is the part that touches the DOM: it renders the
 * window, measures it, moves it, and answers where the reader is.
 *
 * WHAT IS DIFFERENT FROM THE VIRTUALIZED PATH
 *  - Blocks are laid out by the browser in ordinary flow, not placed by us at
 *    a computed offset. There is no arithmetic to be wrong: `offsetTop` is
 *    where the block IS.
 *  - `scrollTop` is window-local and means nothing outside it. Every position
 *    that outlives a frame is a character offset (previewCharPosition.ts),
 *    which is the same currency the scrollbar already speaks.
 *  - Nothing is estimated. The one guess in the whole design -- the mean block
 *    height, used to decide how many blocks to add in one pass -- can only
 *    cost an extra pass, never a wrong landing.
 *
 * Each block keeps a wrapper with `display: flow-root`. That is not cosmetic:
 * the virtualized path gives every block an absolutely positioned box, so
 * adjacent blocks never collapse their margins into each other. Wrappers in
 * ordinary flow would, and every gap in the document would close up by the
 * smaller of its two margins. `flow-root` makes each wrapper its own block
 * formatting context, which reproduces the virtualized spacing exactly while
 * letting the browser do the positioning.
 */

/** How the reader's position is carried across a window change. */
interface PreviewWindowAnchor {
  blockIndex: number
  /** The block's own top, in the window's pixel space, before the change. */
  startPx: number
  /** Where the viewport sat, in that same space, before the change. */
  scrollTopPx: number
}

/**
 * How many trailing blocks to render when measuring the document's last screen,
 * and the ceiling on that search.
 *
 * It doubles until the measured tail covers a viewport, so the starting number
 * only decides how many passes an ordinary document takes -- eight covers a
 * screen of prose in one. The ceiling is what stops a document of empty blocks
 * from mounting itself entirely in the name of measuring its own end.
 */
const PREVIEW_TAIL_PROBE_INITIAL_BLOCKS = 8
const PREVIEW_TAIL_PROBE_MAX_BLOCKS = 512

/**
 * How long the document has to stop changing before the tail probe re-runs.
 *
 * Long enough that a burst of typing costs one probe rather than one per
 * character (see the edit-triggered effect below for why that matters), short
 * enough that a reader who pauses and reaches for the scrollbar finds it
 * already correct. Ordinary typing never leaves a gap this long.
 */
const PREVIEW_TAIL_PROBE_SETTLE_MS = 400

/** A scroll that can only be performed once a particular window is mounted. */
interface PendingWindowScroll {
  blockIndex: number
  /** How far into the block to land, 0..1. */
  fraction: number
}

export interface PreviewWindowApi {
  /** Null when the window cannot answer yet -- nothing mounted, no geometry. */
  readCharViewport: () => PreviewCharViewport | null
  /** The mounted blocks' measured geometry, in document indices. */
  readMeasurements: () => readonly PreviewBlockMeasurement[]
  /** Puts `charOffset` at the top of the viewport, re-anchoring if it has to. */
  scrollToChar: (charOffset: number) => void
  /**
   * The same, then settles the window, and reports where the reader ended up.
   *
   * For a caller that has to AIM at the result -- the bridged journey's
   * ramp-down, which plays out over the next couple of hundred milliseconds and
   * needs a pixel that will still mean the same thing when it gets there.
   *
   * Landing alone is not enough for that. A window mounted around a target sits
   * with the target a third of the way in, so its backward runway is short, and
   * the very next adjustment pass grows it and compensates `scrollTop` to keep
   * the reader still. That compensation is correct and invisible normally --
   * but an animation already aiming at the pre-compensation pixel will overwrite
   * it every frame and land the reader wherever the old number pointed.
   * Measured: a track click that should have arrived at block 34 arrived at
   * block 16, one screenful short, every single time.
   *
   * So this runs the adjustment to a standstill first. It is a synchronous
   * commit or three, at the one moment they cost nothing: the pane is covered
   * by the curtain.
   */
  landOnChar: (charOffset: number) => number | null
  /**
   * The window-local scrollTop that puts `charOffset` at the top of the pane,
   * or null when a plain scroll cannot get there and the window has to be
   * re-anchored instead. For a caller that needs a pixel it can animate to
   * rather than a place to be put.
   *
   * Reachable means mounted AND inside `0..maxScrollTop` -- except where the
   * mounted run already ends at the document's last block: past `maxScrollTop`
   * there is no more document to mount, so the clamp IS the destination and
   * the answer is `maxScrollTop`. Treating that as unreachable sent every
   * travel to a target in the document's last screenful (a find hit a few
   * lines below the view, a track click near the bottom) through the
   * re-anchoring curtain, for a hop of a few lines.
   */
  resolveReachableCharPx: (charOffset: number) => number | null
  /**
   * How many characters the document's last screenful holds.
   *
   * The scrollbar's span is `totalChars - this`, which is what makes the thumb
   * reach both ends of its track exactly. Measured once per document and
   * geometry from the real tail; null until that measurement has landed, so a
   * caller can stand in an estimate for a frame rather than be handed one
   * dressed up as a fact.
   */
  readLastScreenChars: () => number | null
  /**
   * A scroll offset that keeps counting across window changes.
   *
   * `scrollTop` alone jumps every time the front edge moves, so anything glued
   * to the content by it -- the paper texture's mask position -- would slip by
   * the compensated amount at every shift. This adds up what the compensations
   * took out, so the sum moves only when the reader does.
   */
  readContinuousScrollOffsetPx: () => number
  /**
   * Whether the scroller's end in `direction` is the DOCUMENT's end.
   *
   * A windowed scroller runs out of room constantly -- that is what a runway
   * being consumed looks like from the outside -- and anything that treats
   * running out of room as "the reader has arrived" will stop them dead in the
   * middle of the document. Only this can tell the two apart.
   */
  isAtDocumentEdge: (direction: -1 | 1) => boolean
  /**
   * Whether the mounted run begins at the document's first block.
   *
   * Distinct from `isAtDocumentEdge(-1)`, which also asks where the READER is.
   * This asks only what is mounted, and it exists for one question: how much
   * document sits above a block, which a landing needs (see previewLanding.ts)
   * and which is unanswerable from pixels alone on a windowed pane -- the run's
   * own top pixel looks identical whether the document starts there or a
   * hundred blocks earlier.
   */
  isRunAtDocumentStart: () => boolean
}

export interface UsePreviewWindowOptions {
  enabled: boolean
  /**
   * Whether the pane is actually on screen.
   *
   * A hidden pane still needs a window (so showing it is instant), but it does
   * not need to keep re-measuring itself while the reader types in the editor.
   * See the edit-triggered tail-probe effect for what that cost. */
  isPaneVisible: boolean
  previewScrollRef: MutableRefObject<HTMLDivElement | null>
  previewBlocks: readonly PreviewBlock[]
  blockCharOffsetsRef: MutableRefObject<Float64Array | null>
  /** The whole document's length in that character space (previewCharPosition.ts's `resolveDocumentChars`). */
  documentCharsRef: MutableRefObject<number>
  /**
   * Whether `previewBlocks` is the whole document or only its top so far. The
   * tail probe measures the LAST blocks as the document's last screen, which
   * only they are once the split is complete.
   */
  isSplitComplete: boolean
  /**
   * Renders one block. Supplied by the caller rather than built here so the
   * windowed path mounts the SAME memoized component the virtualized path
   * does -- a second copy would have its own memo cache and would reparse
   * every block this one had already rendered.
   */
  renderBlock: (block: PreviewBlock, documentIndex: number) => ReactNode
  /**
   * Rendered as the window's first child, before any block.
   *
   * For the typography probe, which the thumb's line metrics are read from
   * and which therefore has to exist on this path too. It must sit INSIDE
   * this container rather than in the scroller: the scroller is
   * position:relative and carries --preview-edge-padding, so an absolutely
   * positioned probe attached there resolves `width: 100%` against the
   * padding box and reads 36px wider than a real block -- which would put
   * too many characters on every line and size the thumb from a document
   * that looks shorter than it is.
   */
  overlay?: ReactNode
  /**
   * An element whose box changes when the TYPOGRAPHY does -- the character
   * ruler in the overlay above.
   *
   * The last screen's character count depends on the pane's geometry, so it has
   * to be re-measured when that geometry moves. Watching the ruler rather than
   * the window's own container is deliberate: the container's height changes
   * every time the window shifts, which is constantly, and restarting the tail
   * probe on each of those would be a measurement running forever. The ruler
   * moves only when the font, its size, its letter spacing or the pane's width
   * do -- which is exactly the set of changes that invalidate the answer.
   */
  geometryProbeRef?: MutableRefObject<HTMLElement | null>
  /** Changes whenever the rendered document does (useNoteSnapshotTimeline's `displayedTextKey`), so the window can reset. */
  displayedTextKey: string
  activeNoteId: string | null
}

/**
 * The scrollTop that puts a place in a block at the pane's top. The start of
 * the document is the top of the page, its padding included: the first
 * block's own start left the thumb dragged to the top of the track a padding
 * short of it.
 */
function placeInBlockPx(measurement: { index: number; start: number; size: number }, fraction: number): number {
  return measurement.index === 0 && fraction === 0 ? 0 : measurement.start + (measurement.size * fraction)
}

export function usePreviewWindow(options: UsePreviewWindowOptions): {
  element: ReactNode
  api: PreviewWindowApi
} {
  const {
    enabled,
    isPaneVisible,
    previewScrollRef,
    previewBlocks,
    blockCharOffsetsRef,
    documentCharsRef,
    isSplitComplete,
    renderBlock,
    overlay,
    geometryProbeRef,
    displayedTextKey,
    activeNoteId,
  } = options

  const containerRef = useRef<HTMLDivElement | null>(null)
  /**
   * The window's element as STATE as well as a ref, because its arriving is
   * an event the window must react to. The pane can show the scroller before
   * it mounts the window (a note still being split, a view still settling),
   * and adjustment passes run against the scroller all the while. With no
   * window to measure they used to see "no content" and grow the range by a
   * screenful's worth of blocks per pass -- on a 2MB note, ~110 passes to the
   * whole document, rendered in one commit the moment the element mounted:
   * ~22,000 nodes laid out synchronously, a 3-4s freeze, on every reopen of a
   * large external file in render view. A pass now declines while there is
   * no window, and the element mounting is what runs the first real one.
   */
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null)
  const attachContainer = useCallback((element: HTMLDivElement | null) => {
    containerRef.current = element
    setContainerEl(element)
  }, [])
  const [range, setRange] = useState<PreviewWindowRange>({ startIndex: 0, endIndex: -1 })
  const rangeRef = useRef(range)
  rangeRef.current = range

  const previewBlocksRef = useRef(previewBlocks)
  previewBlocksRef.current = previewBlocks
  // Written during render for the same reason: whether the last block here is
  // the document's last, which the tail probe and the edge test both ask.
  const isSplitCompleteRef = useRef(isSplitComplete)
  isSplitCompleteRef.current = isSplitComplete

  // Rebuilt in a layout effect after every window change and on any resize of
  // the mounted content. Read on every scroll frame, so it must never force a
  // layout of its own -- flow geometry does not move between those rebuilds.
  const measurementsRef = useRef<PreviewBlockMeasurement[]>([])
  const contentHeightRef = useRef(0)
  const averageBlockHeightRef = useRef(0)
  /**
   * The container's box when `measurementsRef` was taken, as `WxH`. The
   * measurements describe that box and no other, so the adjustment pass compares it
   * before reading them against a live `scrollTop`.
   */
  const measuredBoxRef = useRef('')

  // The tail probe: a hidden, bounded render of the document's last blocks,
  // just to learn how many characters its final screen holds. Nothing like the
  // survey this design replaced -- it measures the end of the document once,
  // not all of it, and its answer is used as an exact offset rather than as an
  // estimate of anything.
  const [tailProbeBlocks, setTailProbeBlocks] = useState(0)
  const tailProbeRef = useRef<HTMLDivElement | null>(null)
  const lastScreenCharsRef = useRef<number | null>(null)

  /** Set by a window move whose front edge moved: the reader must be carried across its commit. */
  const carryPendingRef = useRef(false)
  /** Where the reader was just before that commit; see captureCarryAnchor. */
  const carryAnchorRef = useRef<PreviewWindowAnchor | null>(null)
  const pendingScrollRef = useRef<PendingWindowScroll | null>(null)
  /**
   * Whether a window change is committed but not yet measured.
   *
   * Adjustments must be serialized, and this is not a nicety. `adjust` runs on
   * every scroll event, which during a continuous scroll is every frame --
   * faster than React commits. A second adjustment computed before the first
   * has landed reads the OLD measurements while `rangeRef` already holds the
   * NEW range, so its anchor is captured against geometry that no longer
   * describes the window it is about to be applied to. Measured live: the
   * front edge moved 32 blocks while the compensation was computed for 6, the
   * reader was thrown 2,655px instead of 1,376px, the backward runway fell
   * under its own grow threshold, and the window spent the rest of the scroll
   * oscillating -- start index swinging 55 -> 87 -> 54 -> 93 -> 46 on
   * consecutive frames while the reader bounced with it.
   */
  const pendingCommitRef = useRef(false)
  /** True only inside settleWindow, where commits must be synchronous. */
  const settlingRef = useRef(false)
  /** See readContinuousScrollOffsetPx. */
  const originPxRef = useRef(0)
  const scheduledAdjustRef = useRef<number | null>(null)

  const readMeasurements = useCallback(() => measurementsRef.current, [])

  /**
   * Reads the window's geometry straight from the DOM.
   *
   * One forced layout for the whole window (~110 blocks), paid on a window
   * change or a resize -- not per frame.
   */
  const rebuildMeasurements = useCallback(() => {
    const container = containerRef.current
    if (!container) {
      measurementsRef.current = []
      contentHeightRef.current = 0
      return
    }
    // Shared with the continuous pane, correction and all -- see
    // measurePreviewBlockGeometry.
    const { measurements: next, totalHeightPx: total } = measurePreviewBlockGeometry(container)
    measuredBoxRef.current = `${container.offsetWidth}x${container.offsetHeight}`
    measurementsRef.current = next
    // The scroller's own number, not the container's: it is what `scrollTop`
    // is bounded by, padding included, and the runway is a statement about
    // exactly that space.
    const scroller = previewScrollRef.current
    contentHeightRef.current = scroller?.scrollHeight ?? container.offsetHeight
    // Measured again means laid out again: a finger or a coast on the way
    // through reads where it is afresh, after whatever this pass corrects.
    if (scroller) scrollSpaceChanged(scroller)
    averageBlockHeightRef.current = next.length > 0 ? total / next.length : 0
  }, [previewScrollRef])

  /**
   * The browser's own height for a mounted block, by document block index.
   *
   * The planner trims with this rather than with the mean, so a trim lands
   * where it aimed -- see `measuredBlockHeightPx` in `previewWindow.ts`. The
   * mounted blocks are a contiguous run in document order, so their position
   * in the measurement array is pure arithmetic; the index is still checked,
   * because a stale measurement array during a re-anchor would otherwise
   * silently answer with a neighbour's height.
   */
  const readMeasuredBlockHeight = useCallback((blockIndex: number): number | undefined => {
    const measurements = measurementsRef.current
    if (measurements.length === 0) return undefined
    const entry = measurements[blockIndex - measurements[0].index]
    return entry !== undefined && entry.index === blockIndex ? entry.size : undefined
  }, [])

  /** Measures again if the mounted blocks' box is not the one that was measured. Free while the layout is clean. */
  const remeasureIfLaidOutAgain = useCallback(() => {
    const container = containerRef.current
    if (container && measuredBoxRef.current !== `${container.offsetWidth}x${container.offsetHeight}`) rebuildMeasurements()
  }, [rebuildMeasurements])

  /** The block at the top of the viewport, and where its own top sits. */
  const readAnchor = useCallback((): PreviewWindowAnchor | null => {
    const scroller = previewScrollRef.current
    const measurements = measurementsRef.current
    if (!scroller || measurements.length === 0) return null
    const position = findBlockAtPixel(measurements, scroller.scrollTop)
    if (position < 0) return null
    const measurement = measurements[position]
    return { blockIndex: measurement.index, startPx: measurement.start, scrollTopPx: scroller.scrollTop }
  }, [previewScrollRef])

  const readContinuousScrollOffsetPx = useCallback(() => (
    originPxRef.current + (previewScrollRef.current?.scrollTop ?? 0)
  ), [previewScrollRef])

  const isAtDocumentEdge = useCallback((direction: -1 | 1) => {
    const scroller = previewScrollRef.current
    if (!scroller) return true
    const blockCount = previewBlocksRef.current.length
    if (direction > 0) {
      const atWindowEnd = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1
      return atWindowEnd && isSplitCompleteRef.current && rangeRef.current.endIndex >= blockCount - 1
    }
    return scroller.scrollTop <= 1 && rangeRef.current.startIndex <= 0
  }, [previewScrollRef])

  /**
   * Moves the window, carrying the reader with it.
   *
   * This only ASKS for the change: React commits it when it gets to it, on a
   * busy machine a frame or more later, and the reader may go on scrolling
   * until then. So where they are is read when the commit happens
   * (captureCarryAnchor), not here. Applying it is the layout effect's job,
   * after the browser has laid the new blocks out -- but before it paints,
   * which is what makes the correction invisible rather than a jump.
   */
  const moveWindow = useCallback((next: PreviewWindowRange, options?: { synchronous?: boolean }) => {
    if (pendingCommitRef.current) return
    const current = rangeRef.current
    if (next.startIndex === current.startIndex && next.endIndex === current.endIndex) return
    // Only a change at the FRONT edge moves the content under the reader.
    // Appending or dropping at the tail leaves every mounted block's offset
    // exactly where it was, so there is nothing to compensate.
    if (next.startIndex !== current.startIndex && pendingScrollRef.current === null) carryPendingRef.current = true
    traceScroll(() => `win move    ${current.startIndex}..${current.endIndex} -> ${next.startIndex}..${next.endIndex}`
      + ` top=${Math.round(previewScrollRef.current?.scrollTop ?? -1)}`
      + `${next.startIndex !== current.startIndex ? ' FRONT' : ''}${options?.synchronous ? ' sync' : ''}`)
    pendingCommitRef.current = true
    rangeRef.current = next
    if (options?.synchronous) {
      flushSync(() => setRange(next))
      return
    }
    setRange(next)
  }, [previewScrollRef])

  /**
   * Reads where the reader is in the moment before the new window replaces
   * the old one: the last moment the measured geometry is true, and the only
   * one at which no scrolling can come between the reading and the correction.
   *
   * It was read when the move was asked for, and the correction then put the
   * reader back to where they had been at that time: with the CPU slowed four
   * times, a wheel spin's text stepped back by 80-90px.
   */
  const captureCarryAnchor = useCallback(() => {
    if (!carryPendingRef.current) return
    // A font step may have come in between, too.
    remeasureIfLaidOutAgain()
    carryAnchorRef.current = readAnchor()
  }, [readAnchor, remeasureIfLaidOutAgain])

  /**
   * Re-anchoring: mount a window around a block the reader is not near.
   *
   * SYNCHRONOUS when it moves the reader, and that is the whole difference
   * between this landing where it was asked to and landing somewhere near it.
   * Mounting a window is a React state update, and the scroll that follows it
   * can only be applied once the new blocks have been committed and measured --
   * a layout effect, one commit later. A caller that asks to be put at a
   * character and then reads back where it ended up gets the OLD position.
   *
   * That caller exists: the bridged journey's cut (NonQuantizedSmoothScroll's
   * onBridgeCut) re-anchors under the curtain and needs the new scroll offset
   * immediately, to aim its ramp-down. Measured before this flush, on a
   * 400,000-character note: a click near the top of the track moved the window
   * from blocks 1669..1794 to 347..489 while scrollTop sat unchanged at 1982,
   * so the reader arrived 45 blocks into the new window instead of at the
   * character they asked for -- and it took four clicks to walk to the top of
   * the document one journey at a time.
   *
   * `flushSync` needs a caller OUTSIDE React's render and commit phases: an
   * event handler, an animation frame, a microtask or an await continuation.
   * Called from inside an effect it cannot flush -- React warns and defers the
   * update, and a caller reading back the landing gets the old window. The
   * restore on a mode toggle was exactly that caller until it moved its call
   * into a microtask (useEditorSectionMount's preview restore). For the
   * bridged journey it is also the cheapest possible moment for a synchronous
   * commit: the pane is covered by the curtain.
   */
  const anchorWindowOn = useCallback((blockIndex: number, fraction: number, moveReader: boolean) => {
    const blockCount = previewBlocksRef.current.length
    if (blockCount === 0) return
    const next = planPreviewWindowAround(blockIndex, blockCount)
    if (moveReader) {
      pendingScrollRef.current = { blockIndex, fraction }
      // A landing overrides a carry: the reader is being moved on purpose.
      carryPendingRef.current = false
    }
    if (next.startIndex === rangeRef.current.startIndex && next.endIndex === rangeRef.current.endIndex) {
      // Already mounted -- nothing will re-render, so the pending scroll would
      // never be applied. Do it now instead.
      if (moveReader) applyPendingScroll()
      return
    }
    pendingCommitRef.current = true
    rangeRef.current = next
    if (moveReader) {
      flushSync(() => setRange(next))
      return
    }
    setRange(next)
  // applyPendingScroll is declared below and reached through the ref pattern
  // this file uses for the same reason the rest of the codebase does: a direct
  // reference here is a temporal dead zone error.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyPendingScroll = useCallback(() => {
    const pending = pendingScrollRef.current
    const scroller = previewScrollRef.current
    if (!pending || !scroller) return
    const measurement = measurementsRef.current.find((entry) => entry.index === pending.blockIndex)
    if (!measurement) return
    pendingScrollRef.current = null
    const target = placeInBlockPx(measurement, pending.fraction)
    traceScroll(() => `win land    block=${pending.blockIndex} frac=${pending.fraction.toFixed(3)}`
      + ` top=${Math.round(scroller.scrollTop)} -> ${Math.round(target)}`)
    // A landing is a deliberate move to somewhere else in the document, so the
    // texture is entitled to jump with it -- what it must not do is drift on
    // an ordinary shift. Re-basing here keeps the offset finite over a long
    // session rather than accumulating every jump ever made.
    originPxRef.current = 0
    const previousBehavior = scroller.style.scrollBehavior
    scroller.style.scrollBehavior = 'auto'
    scroller.scrollTop = target
    scroller.style.scrollBehavior = previousBehavior
  }, [previewScrollRef])

  // Everything that must happen between React's commit and the browser's
  // paint: learn the new geometry, then either carry the reader across the
  // change or land them where they asked to be.
  useLayoutEffect(() => {
    if (!enabled) return
    rebuildMeasurements()
    pendingCommitRef.current = false
    // Now that the new geometry is known, ask again -- on a frame of its own,
    // not inside this commit. Two reasons it cannot be skipped: one pass may
    // not have grown far enough (the step size comes from a mean block
    // height, so it under-reaches on a run of tall blocks), and a STALLED
    // reader produces no further scroll events to trigger a pass with, so
    // without this the window would never grow back out from under them.
    scheduleAdjust()

    const anchor = carryAnchorRef.current
    carryAnchorRef.current = null
    carryPendingRef.current = false
    if (pendingScrollRef.current) {
      applyPendingScroll()
      return
    }
    if (!anchor) return
    const scroller = previewScrollRef.current
    if (!scroller) return
    const measurement = measurementsRef.current.find((entry) => entry.index === anchor.blockIndex)
    // The anchor block was itself trimmed away -- only possible if the reader
    // scrolled back by more than the runway the window keeps, between the move
    // being asked for and its commit. Leaving scrollTop alone is the safe
    // answer: they are somewhere plausible rather than somewhere computed.
    if (!measurement) return

    // ABSOLUTE, not `scrollTop += delta`.
    //
    // The incremental form was correct exactly once. Applied a second time --
    // and it was, because the browser's own clamp on a shrinking scroller and
    // this correction are two separate writes to the same number -- it moved
    // the reader by the removed height twice. Measured live at 6x: a 33-block
    // trim that removed 1,422px threw the reader 2,741px, from block 124 back
    // to 93, and the window then spent the next frames growing back out to
    // where it had been. Restating the anchor's position outright cannot do
    // that: run it twice and the second run is a no-op.
    const target = measurement.start + (anchor.scrollTopPx - anchor.startPx)
    traceScroll(() => `win carry   block=${anchor.blockIndex} was=${Math.round(anchor.startPx)}@${Math.round(anchor.scrollTopPx)}`
      + ` now=${Math.round(measurement.start)} top=${Math.round(scroller.scrollTop)} -> ${Math.round(target)}`)
    // Whatever the move took out of scrollTop, the continuous offset puts back
    // -- the reader did not move, the window did. Before the check below, not
    // after it: on a trim the browser's own scroll anchoring has often moved
    // scrollTop to the target already, and leaving this out then slipped the
    // paper texture by the height of the blocks removed.
    originPxRef.current += anchor.scrollTopPx - target
    if (Math.abs(scroller.scrollTop - target) < 0.5) return
    const previousBehavior = scroller.style.scrollBehavior
    scroller.style.scrollBehavior = 'auto'
    scroller.scrollTop = target
    scroller.style.scrollBehavior = previousBehavior
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, range, containerEl, rebuildMeasurements, applyPendingScroll, previewScrollRef])

  const readLastScreenChars = useCallback(() => lastScreenCharsRef.current, [])

  const restartTailProbe = useCallback(() => {
    lastScreenCharsRef.current = null
    // Until the split is complete the last delivered blocks are the middle of
    // the document, and their screen says nothing about its last one. No
    // answer is the honest one: the caller stands in the grid capacity.
    const blockCount = isSplitCompleteRef.current ? previewBlocksRef.current.length : 0
    setTailProbeBlocks(blockCount > 0 ? Math.min(PREVIEW_TAIL_PROBE_INITIAL_BLOCKS, blockCount) : 0)
  }, [])

  // A new document is the obvious trigger, and it is immediate: nothing the
  // probe learned about the previous document's tail is true of this one. The
  // split completing is the same event arriving late -- the first moment the
  // document's tail exists to be measured -- so it is immediate too.
  useEffect(() => {
    if (!enabled) return
    restartTailProbe()
  }, [enabled, activeNoteId, isSplitComplete, restartTailProbe])

  // An edit to the document already on screen is the other trigger, and it is
  // deliberately NOT immediate.
  //
  // Restarting the probe mounts the document's last blocks into the hidden
  // host and measures them -- eight full markdown parses at the first step,
  // and more each time it has to double. This used to run on every keystroke
  // (it shared the dependency list above), which on a 400,000-character note
  // meant 8 of the 40 blocks remounted per character while the pane was not
  // even visible.
  //
  // What the probe answers is how many characters the document's LAST SCREEN
  // holds, which is what sizes the scrollbar's span. That number moves by a
  // character or two per keystroke and nothing reads it mid-edit, so being a
  // beat stale cannot be seen; a reader who stops typing gets the exact answer
  // one settle later. Debouncing also collapses a burst of typing into a
  // single probe instead of one per character, which is where most of the
  // saving is.
  useEffect(() => {
    // Not while the pane is hidden. The probe renders the document's LAST
    // blocks into a hidden host and measures them, and on list-structured
    // markdown that can mean rendering an enormous block: measured at ~680ms
    // per Enter on a 300,000-character document of list items, deferred off
    // the keystroke but still blocking the main thread, which is audible as
    // an irregular gap in the typing sound at every line break.
    //
    // What it answers -- how many characters the last screen holds -- sizes
    // the RENDER VIEW's scrollbar span. Nobody can see that while editing, so
    // it is recomputed when the pane becomes visible instead (this effect
    // re-runs on isPaneVisible, and restartTailProbe is what it does then).
    if (!enabled || !isPaneVisible) return undefined
    const handle = window.setTimeout(restartTailProbe, PREVIEW_TAIL_PROBE_SETTLE_MS)
    return () => window.clearTimeout(handle)
  }, [enabled, isPaneVisible, previewBlocks, displayedTextKey, restartTailProbe])

  // A change of typography or pane width is the subtle one, and it was missed
  // on the first pass: the answer is a count of characters in one SCREEN, so it
  // is only true for the geometry it was taken at. Without this a font-size
  // change left the scrollbar's span describing the old one until the note was
  // reopened.
  useEffect(() => {
    if (!enabled) return undefined
    const probe = geometryProbeRef?.current
    if (!probe) return undefined
    let last = `${probe.offsetWidth}x${probe.offsetHeight}`
    const observer = new ResizeObserver(() => {
      const next = `${probe.offsetWidth}x${probe.offsetHeight}`
      if (next === last) return
      last = next
      restartTailProbe()
    })
    observer.observe(probe)
    return () => observer.disconnect()
  }, [enabled, geometryProbeRef, restartTailProbe, overlay])

  // Measure whatever the probe just rendered, and either widen the search or
  // finish. useLayoutEffect so the read happens in the same frame the blocks
  // were committed -- the host is hidden, so there is nothing to see, but
  // measuring after a paint would let a style change land in between.
  useLayoutEffect(() => {
    if (!enabled || tailProbeBlocks === 0) return
    const host = tailProbeRef.current
    const scroller = previewScrollRef.current
    const blockCount = previewBlocksRef.current.length
    if (!host || !scroller || blockCount === 0) return

    const nodes = host.querySelectorAll<HTMLElement>(':scope > [data-tail-index]')
    const measurements: PreviewBlockMeasurement[] = []
    let heightPx = 0
    nodes.forEach((node) => {
      const index = Number(node.getAttribute('data-tail-index'))
      if (!Number.isFinite(index)) return
      const size = node.offsetHeight
      measurements.push({ index, start: heightPx, size })
      heightPx += size
    })

    // Not enough tail to cover a screen yet, and more of the document to try.
    if (heightPx < scroller.clientHeight && tailProbeBlocks < blockCount) {
      setTailProbeBlocks(Math.min(blockCount, PREVIEW_TAIL_PROBE_MAX_BLOCKS, tailProbeBlocks * 2))
      return
    }

    lastScreenCharsRef.current = resolveLastScreenChars({
      offsets: blockCharOffsetsRef.current,
      measurements,
      blockCount,
      clientHeightPx: scroller.clientHeight,
    })
    // Unmount it. These are real rendered markdown blocks; left in the DOM they
    // would cost layout on every frame the reader scrolls, which is the exact
    // cost the design this replaced was built to avoid.
    setTailProbeBlocks(0)
  }, [enabled, tailProbeBlocks, previewScrollRef, blockCharOffsetsRef])

  /**
   * One adjustment pass. Cheap by construction: pure arithmetic over the
   * cached measurements, no DOM reads, safe to call on every scroll frame.
   */
  const adjust = useCallback(() => {
    if (!enabled) return
    const scroller = previewScrollRef.current
    if (!scroller) return

    // Never move the window while a travel animation owns the scroller.
    //
    // Such an animation recomputes `scrollTop` from its own plan on every
    // frame, so any correction made underneath it is overwritten before it can
    // be seen -- including the front-edge compensation that keeps the reader
    // still when the window grows. The two together do not merely cancel out,
    // they leave the reader somewhere neither intended: measured on a track
    // click aimed at character 301,375, the landing was exact and then the
    // ramp-down's own scroll writes let the window adjust and be stomped
    // repeatedly, ending at character 231,146 -- a sixth of the document short.
    //
    // Deferring costs nothing. A journey is a few hundred milliseconds inside a
    // runway measured in screenfuls, and the pass is re-queued for the frame
    // after it ends. The one caller that must not be deferred is the cut's own
    // settle, which runs DURING the animation on purpose and is exempt.
    if (!settlingRef.current && isPlannedScrollActive(scroller)) {
      // Silent until now, and the first thing to suspect when a travel across
      // a large note stalls: for the whole of a journey the window does not
      // move, so a reader carried past its edge is carried into unmounted
      // space and the scroller has nothing left to give.
      traceScroll(() => `win defer   journey owns scroller,`
        + ` top=${Math.round(scroller.scrollTop)}`
        + ` max=${Math.round(Math.max(0, scroller.scrollHeight - scroller.clientHeight))}`
        + ` win=${rangeRef.current.startIndex}..${rangeRef.current.endIndex}`)
      scheduleAdjustRef.current?.()
      return
    }
    // No window mounted: there is nothing to size, only a scroller holding
    // something else. See `containerEl`; its arrival runs the pass that counts.
    if (!containerRef.current) {
      traceScroll(() => `win wait    no window mounted, win=${rangeRef.current.startIndex}..${rangeRef.current.endIndex}`)
      return
    }
    // The measurements must describe the layout scrollTop is read from. A
    // typography change re-lays every block out, and the browser's scroll
    // anchoring moves scrollTop in the same layout, firing a scroll event
    // (and so this pass) BEFORE the ResizeObserver below has re-measured.
    // Read against the old geometry, that live scrollTop decided window moves
    // and captured carry anchors at block offsets that no longer existed:
    // one font step at a time usually produced no move and so went unnoticed,
    // several in quick succession moved the window and threw the reader
    // dozens of blocks. Comparing the container's box is free here (the
    // layout is already clean when a scroll event is dispatched) and makes
    // the pass re-measure exactly when the box it measured has changed.
    remeasureIfLaidOutAgain()
    traceScroll(() => `win adjust  top=${Math.round(scroller.scrollTop)} h=${Math.round(contentHeightRef.current)} win=${rangeRef.current.startIndex}..${rangeRef.current.endIndex} avg=${Math.round(averageBlockHeightRef.current)}`)
    const blockCount = previewBlocksRef.current.length
    const next = resolvePreviewWindowAdjustment(rangeRef.current, blockCount, {
      scrollTopPx: scroller.scrollTop,
      clientHeightPx: scroller.clientHeight,
      contentHeightPx: contentHeightRef.current,
      averageBlockHeightPx: averageBlockHeightRef.current,
      measuredBlockHeightPx: readMeasuredBlockHeight,
    })
    if (next) {
      moveWindow(next, { synchronous: settlingRef.current })
      return
    }
    // The other silent branch: the pass ran and decided the window is already
    // right. Worth a line because "the window did not move" and "the window
    // was never asked" look identical from outside, and only one of them is a
    // bug. `headroom` is how much scrolling the mounted window can still
    // absorb -- when that reaches zero and the window still holds, the reader
    // is against a boundary the window is refusing to open.
    traceScroll(() => {
      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      return `win hold    top=${Math.round(scroller.scrollTop)}`
        + ` headroom=${Math.round(maxTop - scroller.scrollTop)}/${Math.round(maxTop)}`
        + ` win=${rangeRef.current.startIndex}..${rangeRef.current.endIndex}/${blockCount}`
    })
  }, [enabled, previewScrollRef, moveWindow, readMeasuredBlockHeight, remeasureIfLaidOutAgain])

  const adjustRef = useRef(adjust)
  adjustRef.current = adjust
  // adjust() needs to re-queue itself while a journey owns the scroller, and
  // scheduleAdjust is declared below it -- a direct reference is a temporal
  // dead zone error, the same reason readLineMetricsRef exists next door.
  const scheduleAdjustRef = useRef<(() => void) | null>(null)

  /** At most one queued pass, on the next frame. */
  const scheduleAdjust = useCallback(() => {
    if (scheduledAdjustRef.current !== null) return
    scheduledAdjustRef.current = window.requestAnimationFrame(() => {
      scheduledAdjustRef.current = null
      adjustRef.current()
    })
  }, [])
  scheduleAdjustRef.current = scheduleAdjust

  useEffect(() => () => {
    if (scheduledAdjustRef.current !== null) window.cancelAnimationFrame(scheduledAdjustRef.current)
  }, [])

  // The window has to keep up with a reader who is moving, so this listens on
  // the scroller itself rather than waiting for React. `passive`, because it
  // never prevents the scroll -- it only decides what to mount next.
  useEffect(() => {
    if (!enabled) return undefined
    const scroller = previewScrollRef.current
    if (!scroller) return undefined
    const onScroll = () => adjust()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [enabled, previewScrollRef, adjust, range])

  // Content that changes height after it mounts (a font finishing loading, an
  // image, a details element opening) invalidates every offset below it.
  //
  // Keyed on the ELEMENT, not on the window's range: the container is the same
  // element across window moves, and re-subscribing on every move cost a
  // fresh observer's initial callback -- a full re-measure and an extra pass
  // -- on each one. What does need a new subscription is the element itself
  // arriving or being replaced, which `containerEl` says directly.
  useEffect(() => {
    if (!enabled || !containerEl) return undefined
    // A window move resizes the container too, and its layout effect has
    // already measured the new blocks by the time this is called, so the
    // blocks are measured again only when their box is not the one measured.
    // Before the pass, which declines while a travel owns the scroller.
    const observer = new ResizeObserver(() => {
      remeasureIfLaidOutAgain()
      adjust()
    })
    observer.observe(containerEl)
    return () => observer.disconnect()
  }, [enabled, remeasureIfLaidOutAgain, adjust, containerEl])

  // A NEW DOCUMENT starts a new window. The same document, edited, does not.
  //
  // This effect used to say "or the same one re-rendered" and list
  // the rendered text and `previewBlocks` in its dependencies -- both of
  // which change on every keystroke. So every keystroke re-planned the window
  // around block 0 at PREVIEW_WINDOW_INITIAL_BLOCKS, and the adjustment pass
  // immediately trimmed it back to what the viewport actually needs. Measured
  // on a 400,000-character note, typing one character in EDIT MODE with this
  // pane hidden: the window cycled 0..47 -> 0..15 -> 0..47 and 40 blocks were
  // unmounted and remounted per character -- every one of them a fresh
  // ReactMarkdown parse of text that had not changed. That was ~90ms of
  // scheduled work per keystroke on a modern machine, against an editor whose
  // own commit cost 1-3ms, and it was the whole of the typing regression the
  // windowed preview introduced. A remount is invisible to prop-level
  // memoization, which is why it survived a pane whose per-block memo was
  // otherwise carefully correct: React was not asked to compare props, it was
  // asked to build the subtree again.
  //
  // The reader's position is restored by whoever owns it (the source-anchor
  // restore in useEditorSectionMount), so a new document only has to open
  // somewhere sane and let the adjustment pass size it from real geometry.
  // An edit keeps the window it has -- the blocks it holds are the same blocks
  // -- and is clamped only if the document shrank out from under it.
  const plannedForNoteRef = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    const blockCount = previewBlocks.length
    const isNewDocument = plannedForNoteRef.current !== (activeNoteId ?? null)
    plannedForNoteRef.current = activeNoteId ?? null

    if (!isNewDocument) {
      const current = rangeRef.current
      if (isPreviewWindowRangeUsable(current, blockCount)) return
      const clamped = clampPreviewWindowRange(current, blockCount)
      rangeRef.current = clamped
      setRange(clamped)
      return
    }

    const next = planPreviewWindowAround(0, blockCount)
    rangeRef.current = next
    carryPendingRef.current = false
    pendingScrollRef.current = null
    setRange(next)
  }, [enabled, activeNoteId, previewBlocks])

  // ---------------------------------------------------------------------
  // Position, in the character space everything outside this module speaks.
  // ---------------------------------------------------------------------

  const readCharViewport = useCallback((): PreviewCharViewport | null => {
    const scroller = previewScrollRef.current
    if (!scroller) return null
    return resolvePreviewCharViewport({
      offsets: blockCharOffsetsRef.current,
      totalChars: documentCharsRef.current,
      measurements: measurementsRef.current,
      scrollTop: scroller.scrollTop,
      clientHeight: scroller.clientHeight,
    })
  }, [previewScrollRef, blockCharOffsetsRef, documentCharsRef])

  const resolveCharTarget = useCallback((charOffset: number): { blockIndex: number; fraction: number } | null => {
    const offsets = blockCharOffsetsRef.current
    if (!offsets || offsets.length < 2) return null
    const blockIndex = findBlockAtChar(offsets, charOffset)
    const blockChars = offsets[blockIndex + 1] - offsets[blockIndex]
    const fraction = blockChars > 0
      ? Math.min(1, Math.max(0, (charOffset - offsets[blockIndex]) / blockChars))
      : 0
    return { blockIndex, fraction }
  }, [blockCharOffsetsRef])

  const resolveCharOffsetPx = useCallback((charOffset: number): number | null => {
    const target = resolveCharTarget(charOffset)
    if (!target) return null
    const measurement = measurementsRef.current.find((entry) => entry.index === target.blockIndex)
    if (!measurement) return null
    return placeInBlockPx(measurement, target.fraction)
  }, [resolveCharTarget])

  const resolveReachableCharPx = useCallback((charOffset: number): number | null => {
    const scroller = previewScrollRef.current
    const target = resolveCharTarget(charOffset)
    if (!scroller || !target || !isWithinPreviewWindow(rangeRef.current, target.blockIndex)) return null
    const px = resolveCharOffsetPx(charOffset)
    if (px === null || px < 0) return null
    const maxScrollTopPx = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    if (px <= maxScrollTopPx) return px
    return rangeRef.current.endIndex >= previewBlocksRef.current.length - 1 ? maxScrollTopPx : null
  }, [resolveCharTarget, resolveCharOffsetPx, previewScrollRef])

  const scrollToChar = useCallback((charOffset: number) => {
    const target = resolveCharTarget(charOffset)
    if (!target) return
    const scroller = previewScrollRef.current
    if (!scroller) return

    // Mounted AND reachable: an ordinary scroll within the window, landing on
    // a measured pixel. Being mounted is not enough on its own -- the last
    // screenful of the window cannot be brought to the top of the pane,
    // because nothing is mounted below it to scroll into, so asking for that
    // pixel clamps and lands short. Anything the scroller cannot reach is
    // re-anchored instead, which is the same rule the animated path follows
    // (useReaderPane's smoothScrollToChar).
    const px = resolveReachableCharPx(charOffset)
    if (px !== null) {
      // A window move asked for just before this landing needs nothing said
      // to it: it reads where the reader is when it commits, which is here.
      // Read when the move was asked for, it put the reader back to where
      // they had been BEFORE the landing: a note switch into a windowed note
      // walked the note forward by eight paragraphs, every time.
      const previousBehavior = scroller.style.scrollBehavior
      scroller.style.scrollBehavior = 'auto'
      scroller.scrollTop = px
      scroller.style.scrollBehavior = previousBehavior
      adjust()
      return
    }
    anchorWindowOn(target.blockIndex, target.fraction, true)
  }, [resolveCharTarget, resolveReachableCharPx, previewScrollRef, adjust, anchorWindowOn])

  /**
   * Runs adjustment passes until the window stops changing.
   *
   * Bounded: each pass either grows or trims by a step, and the thresholds have
   * hysteresis, so a handful converges. The cap is there because a loop that
   * cannot converge must not become an infinite one -- if it is ever hit, the
   * window is merely not yet at its full runway, which the next scroll event
   * fixes.
   */
  const settleWindow = useCallback(() => {
    settlingRef.current = true
    try {
      settleWindowPasses()
    } finally {
      settlingRef.current = false
    }
  }, [])

  const settleWindowPasses = () => {
    for (let pass = 0; pass < 4; pass += 1) {
      const before = rangeRef.current
      adjustRef.current()
      const after = rangeRef.current
      if (after.startIndex === before.startIndex && after.endIndex === before.endIndex) return
    }
  }

  const landOnChar = useCallback((charOffset: number): number | null => {
    scrollToChar(charOffset)
    settleWindow()
    // Re-read the target's own offset rather than trusting the scrollTop the
    // landing wrote: the settle passes above may have compensated it, which is
    // exactly the movement this exists to get ahead of.
    return resolveCharOffsetPx(charOffset) ?? previewScrollRef.current?.scrollTop ?? null
  }, [scrollToChar, settleWindow, resolveCharOffsetPx, previewScrollRef])

  const isRunAtDocumentStart = useCallback(() => rangeRef.current.startIndex <= 0, [])

  const api = useMemo<PreviewWindowApi>(() => ({
    readCharViewport,
    readMeasurements,
    scrollToChar,
    landOnChar,
    resolveReachableCharPx,
    readLastScreenChars,
    readContinuousScrollOffsetPx,
    isAtDocumentEdge,
    isRunAtDocumentStart,
  }), [readCharViewport, readMeasurements, scrollToChar, landOnChar, resolveReachableCharPx, readLastScreenChars, readContinuousScrollOffsetPx, isAtDocumentEdge, isRunAtDocumentStart])

  const element = useMemo(() => {
    if (!enabled) return null
    const blocks: ReactNode[] = []
    for (let index = range.startIndex; index <= range.endIndex; index += 1) {
      const block = previewBlocks[index]
      if (!block) continue
      blocks.push(
        <div
          key={index}
          data-index={index}
          // Marks the document's own edge blocks for the page-margin rule in
          // reader.css -- by class rather than by DOM position, because the
          // window's first child is whichever block is mounted, not block 0.
          className={resolvePreviewEdgeBlockClass(index, previewBlocks.length)}
          style={{ display: 'flow-root' }}
        >
          {renderBlock(block, index)}
        </div>,
      )
    }
    // The tail probe sits in its own hidden, zero-height host INSIDE the
    // window, so its blocks wrap at exactly the width the real ones do.
    const tail: ReactNode[] = []
    if (tailProbeBlocks > 0) {
      const from = Math.max(0, previewBlocks.length - tailProbeBlocks)
      for (let index = from; index < previewBlocks.length; index += 1) {
        const block = previewBlocks[index]
        if (!block) continue
        tail.push(
          <div key={`tail-${index}`} data-tail-index={index} style={{ display: 'flow-root' }}>
            {renderBlock(block, index)}
          </div>,
        )
      }
    }

    return (
      <div ref={attachContainer} className="preview-window">
        {overlay}
        {tail.length > 0 ? (
          <div
            ref={tailProbeRef}
            aria-hidden="true"
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: 0, overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none', zIndex: -1 }}
          >
            {tail}
          </div>
        ) : null}
        {blocks}
        <BeforeCommit on={range} run={captureCarryAnchor} />
      </div>
    )
  }, [enabled, range, previewBlocks, renderBlock, overlay, tailProbeBlocks, attachContainer, captureCarryAnchor])

  return { element, api }
}
