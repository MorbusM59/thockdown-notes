import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { EditorAdapter } from '@thockdown/notes/editor/EditorContract'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import {
  resolveDocumentFindDirective,
  applyPreserveCase,
  createFindScanner, findSnippetOf,
  isWholeWordMatch,
  type FindMatching,
  type DocumentFindDirective,
  type DocumentFindHit,
  type SourceRange,
  findSourceMatches,
  replaceMatches,
} from '@thockdown/notes/text/FindReplaceEngine'
import { requestVisibleMatches } from '@thockdown/notes/text/documentFactsClient'
import { scrollToNonQuantizedSmooth } from '@thockdown/interaction/NonQuantizedSmoothScroll'
import { isSmoothScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { revealSideways } from '../scroll/sidewaysScroll'
import { resolvePreviewHitRange, resolveSourceLineForOffset } from './PreviewFindHitLocator'
import { traceFindMarking } from './findMarkingTrace'
import type { PreviewDocumentPositionApi, PreviewScrollToSourceLineFn } from '@thockdown/notes/reader/useReaderPane'
import { clamp } from '@thockdown/interaction/clamp'

/**
 * How much of a screen is left above a hit on arrival.
 *
 * A hit landed flush against the top edge is correct and unreadable -- the
 * sentence it belongs to starts off-screen. This is the same third-of-a-screen
 * the old post-arrival correction used, applied to the aim instead.
 */
const FIND_HIT_LEAD_VIEWPORT_FRACTION = 0.35

/** Marks the one match the reader picked from a card. See markPreviewHitInPlace. */
const PREVIEW_HIT_MARK_CLASS = 'search-hit-picked'

/**
 * How far off the ideal position a landing is allowed to be before the
 * correction bothers to move it. A couple of pixels is under one line's
 * leading -- invisible to read, and cheaper to leave than to snap.
 */
const FIND_HIT_CORRECTION_DEADBAND_PX = 2


export interface UseDocumentFindNavigationOptions {
  previewScrollRef: MutableRefObject<HTMLDivElement | null>
  /**
   * Forces the preview pane's virtualizer to mount the block covering a
   * given source line. Needed for jumping, not just for anchors: the
   * rendered pane only keeps the visible window (plus a small overscan) in
   * the DOM, so a hit further down the document has no element to measure
   * until its own block is scrolled into range.
   */
  previewScrollToSourceLineRef: MutableRefObject<PreviewScrollToSourceLineFn | null>
  /** The pane's position in ratios -- see packages/notes/reader/documentPosition.ts. */
  previewDocumentPositionRef: MutableRefObject<PreviewDocumentPositionApi | null>
  /**
   * The scrollbar's own journey, published by useCanonicalScroller. A hit
   * further down the document is a long jump like any other, and gets the
   * bridge and the stretched thumb every other long jump gets.
   */
  travelPreviewToRatio: (ratio: number) => boolean
  documentFindDirective: DocumentFindDirective
  documentFindHits: DocumentFindHit[]
  findMatching: FindMatching
  preserveCase: boolean
  /**
   * How many blocks the rendered pane has. Not used for anything except as a
   * DEPENDENCY: it is what decides whether the pane can answer which source
   * lines are on screen, and it changes as the progressively-delivered split
   * arrives.
   */
  previewBlockCount: number
  /** The section's live text, read when needed (see useDisplayedNoteText.ts for why it is never a string here). */
  readEditorText: () => string
  activeNoteIdRef: MutableRefObject<string | null>
  syncPreviewCustomScrollbar: () => void
  isPreviewMode: boolean
  adapterRef: MutableRefObject<EditorAdapter | null>
  documentFindQuery: string
  documentReplaceQuery: string
  isDocumentReplaceMode: boolean
  applyProgrammaticEditorText: (nextText: string, selectionStart: number, selectionEnd: number) => void
  /** Gives this slot's editor the keyboard (edit view only; a no-op when it already has it). */
  focusEditorInEditMode: (options?: { restoreSelection?: boolean }) => void
}

export interface UseDocumentFindNavigationResult {
  /**
   * The hits the reader can currently see in the rendered pane, as an index
   * range into `documentFindHits` (`to` exclusive), or null when none are.
   *
   * A range rather than a set of ids because hits are in document order and
   * the viewport is one contiguous stretch of the document, so the visible
   * ones are always contiguous too -- two numbers instead of a per-hit lookup
   * on a list that can run to thousands of cards.
   */
  visibleDocumentFindHitRange: { from: number; to: number } | null
  /** The marked hit's position in the hit list, or null when none is marked. */
  markedFindHitPosition: number | null
  jumpToDocumentFindHitAt: (position: number) => void
  handleJumpToDocumentFindHit: (hit: DocumentFindHit) => void
  replaceDocumentFindHit: (hit: DocumentFindHit) => void
  replaceAllDocumentFindHits: () => void
  /**
   * The find panel's Replace button: replaces the hit the editor's selection
   * covers exactly; with no hit selected, marks the first hit from the caret
   * on (wrapping to the first), so the next press replaces it.
   */
  /** Replaces the marked hit, or marks the next one; returns the position in the hit list of the hit it marked, if any, so a paged list can follow it. */
  replaceSelectedDocumentFindHit: () => number | null
  /** Marks the next (1) or previous (-1) hit, wrapping at either end; returns its position in the hit list. */
  stepDocumentFindHit: (direction: 1 | -1) => number | null
}

/**
 * Jump-to-hit scrolling (preview pane vs. edit-mode selection) and single/
 * all replace actions for the document-find bar.
 */
export function useDocumentFindNavigation({
  previewBlockCount,
  previewScrollRef,
  previewScrollToSourceLineRef,
  previewDocumentPositionRef,
  travelPreviewToRatio,
  documentFindDirective,
  documentFindHits,
  findMatching,
  preserveCase,
  readEditorText,
  activeNoteIdRef,
  syncPreviewCustomScrollbar,
  isPreviewMode,
  adapterRef,
  documentFindQuery,
  documentReplaceQuery,
  isDocumentReplaceMode,
  applyProgrammaticEditorText,
  focusEditorInEditMode,
}: UseDocumentFindNavigationOptions): UseDocumentFindNavigationResult {
  /**
   * Scrolls the rendered pane to a hit.
   *
   * Anchored on the hit's own *source line*, not on "the Nth occurrence of
   * the needle in the pane's text" -- which is what this used to do, and
   * why clicking a card could land on a different match. That ordinal was
   * wrong twice over: the hit list was built from the markdown source,
   * where invisible syntax (`[anchor](#anchor)`) contributes matches the
   * rendered text doesn't have, so every later hit's ordinal was shifted;
   * and the pane is virtualized, so a DOM walk only ever sees the mounted
   * window, making "the Nth match in the DOM" a different match from "the
   * Nth match in the document" for anything below the fold. Hits now come
   * from the visible-text projection (fixing the first half), and this
   * resolves position through the block owning the hit's source line
   * (fixing the second), using an occurrence ordinal that is local to that
   * one block.
   */
  /**
   * Every hit's source line, in one pass over the text.
   *
   * Resolved here rather than per hit at the moment it is needed: working out
   * a line by counting newlines is linear in the offset, so asking it of a
   * thousand cards on every scroll frame is quadratic in the document. The
   * hits arrive in document order, so one walk of the text answers all of
   * them, and the result stays sorted -- which is what lets the visible span
   * below be found with two binary searches instead of a scan.
   */
  const hitSourceLines = useMemo(() => {
    const sourceText = readEditorText()
    const lines = new Int32Array(documentFindHits.length)
    let line = 0
    let cursor = 0
    for (let hitIndex = 0; hitIndex < documentFindHits.length; hitIndex += 1) {
      const target = Math.min(Math.max(0, documentFindHits[hitIndex].index), sourceText.length)
      while (cursor < target) {
        if (sourceText.charCodeAt(cursor) === 10) line += 1
        cursor += 1
      }
      lines[hitIndex] = line
    }
    return lines
    // The hit list is what changes with the text: it is recomputed on every
    // text version, so it is the dependency that stands for both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentFindHits])

  const [visibleDocumentFindHitRange, setVisibleDocumentFindHitRange] = useState<{ from: number; to: number } | null>(null)

  /** First index whose line is >= `line`, over the sorted line array. */
  const lowerBound = useCallback((line: number) => {
    let low = 0
    let high = hitSourceLines.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (hitSourceLines[mid] < line) low = mid + 1
      else high = mid
    }
    return low
  }, [hitSourceLines])

  /**
   * Which cards to light up: the hits whose source line falls inside the
   * lines the pane is currently showing.
   *
   * Recomputed on the pane's own scroll events, coalesced to one animation
   * frame -- a scroll fires far more often than the answer changes. The state
   * is only written when the range actually moves, so an ordinary scroll
   * through a stretch with no hits in it re-renders nothing at all.
   */
  useEffect(() => {
    const situation = () => `hits=${documentFindHits.length} preview=${isPreviewMode} blocks=${previewBlockCount}`
    if (documentFindHits.length === 0) {
      // ONE line per effect run, not one per decision. Two lines per run made
      // the idle case alternate between two texts, which no consecutive-repeat
      // collapse can fold -- and 1000 runs a second then read as 2000
      // unrelated events rather than one condition.
      traceFindMarking(() => `effect: ${situation()} -> declined, nothing to mark`)
      setVisibleDocumentFindHitRange(null)
      return undefined
    }

    // Both views answer the same question, in the same units, through their
    // own machinery: the rendered pane off its block measurements, the editor
    // off CM6's height map. Which one is asked is the only difference here.
    const scroller = isPreviewMode ? previewScrollRef.current : null
    const readRange = isPreviewMode
      ? () => previewDocumentPositionRef.current?.readVisibleSourceLineRange() ?? null
      : () => adapterRef.current?.readVisibleSourceLineRange() ?? null

    if (isPreviewMode && !scroller) {
      traceFindMarking(() => `effect: ${situation()} -> declined, preview pane has no scroller element yet`)
      setVisibleDocumentFindHitRange(null)
      return undefined
    }

    traceFindMarking(() => `effect: ${situation()} -> watching`)

    let frameId: number | null = null

    /**
     * Asked ONCE per commit that could change the answer, a frame later so
     * the layout this reads has happened.
     *
     * This used to retry for 30 frames when the pane could not answer, and
     * then give up for the rest of the session -- nothing in this effect's
     * dependencies changed when the pane became able to answer, so the cards
     * simply never lit up until the reader happened to scroll. That was
     * survivable only while the block split was synchronous, so the pane
     * always could answer by the time find ran. Once the split started
     * arriving progressively, half a second of retries stopped being enough
     * on a large note and the marking went reliably blind.
     *
     * `previewBlockCount` is the dependency that replaces the retry: the
     * pane cannot answer with no blocks, and when it gets some, this effect
     * runs again. Wait until the information is there, rather than asking
     * repeatedly in the hope that it has arrived.
     */
    const recompute = () => {
      frameId = null
      const lines = readRange()
      const next = lines === null
        ? null
        : (() => {
          const from = lowerBound(lines.fromLine)
          const to = lowerBound(lines.toLine + 1)
          return to > from ? { from, to } : null
        })()
      traceFindMarking(() => {
        const span = lines === null
          ? 'lines=NULL (the pane could not answer)'
          : `lines=${lines.fromLine}..${lines.toLine}`
        const first = documentFindHits.length > 0 ? hitSourceLines[0] : -1
        const last = documentFindHits.length > 0 ? hitSourceLines[documentFindHits.length - 1] : -1
        return `recompute: ${span} range=${next ? `${next.from}..${next.to}` : 'NULL'}`
          + ` hitLines=${first}..${last} hits=${documentFindHits.length}`
      })

      setVisibleDocumentFindHitRange((current) => {
        if (current === null && next === null) return current
        if (current !== null && next !== null && current.from === next.from && current.to === next.to) return current
        return next
      })
    }

    const schedule = () => {
      if (frameId !== null) return
      frameId = requestAnimationFrame(recompute)
    }

    schedule()

    let unsubscribe: (() => void) | null = null
    let attachFrameId: number | null = null
    if (scroller) {
      scroller.addEventListener('scroll', schedule, { passive: true })
      unsubscribe = () => scroller.removeEventListener('scroll', schedule)
    } else {
      // The adapter can be a frame or two behind this effect on a note or
      // section switch, and an attach that quietly failed would leave the
      // cards frozen on whatever was visible when find opened.
      let attachAttemptsLeft = 30
      const attach = () => {
        attachFrameId = null
        unsubscribe = adapterRef.current?.subscribeToViewportChange(schedule) ?? null
        if (unsubscribe) {
          schedule()
          return
        }
        if (attachAttemptsLeft > 0) {
          attachAttemptsLeft -= 1
          attachFrameId = requestAnimationFrame(attach)
        }
      }
      attach()
    }

    return () => {
      unsubscribe?.()
      if (attachFrameId !== null) cancelAnimationFrame(attachFrameId)
      if (frameId !== null) cancelAnimationFrame(frameId)
    }
    // documentFindHits is a dependency because a new hit list re-indexes
    // everything, and it is also how a change to the text reaches this;
    // previewBlockCount because it is what makes the pane answerable at all
    // (see recompute).
  }, [isPreviewMode, documentFindHits, previewBlockCount, lowerBound, hitSourceLines, previewScrollRef, previewDocumentPositionRef, adapterRef])

  /**
   * The match this card refers to, set in small caps where it stands.
   *
   * For a hit already on screen there is nowhere to travel, and scrolling the
   * pane anyway to say "this one" would move the very text the reader is
   * looking at. Marking it in place answers the question without taking the
   * page away from them.
   *
   * Written straight onto the DOM rather than through the markdown render:
   * the mark belongs to one span for as long as that span is on screen, and
   * routing it through React would re-render the block -- and every block --
   * on a click whose whole point is that nothing moves. The two ways it can
   * lapse both come for free: a changed query re-renders the highlights, and
   * a block scrolled out of the virtualized window is unmounted. Only a
   * second pick has to be cleared by hand.
   */
  /**
   * The hit's own range in the mounted DOM, or null when its block is not
   * currently rendered. One resolution shared by everything below, so the
   * decision to mark, the aim of a jump and the correction after it can never
   * be talking about different matches.
   */
  const resolveHitRange = useCallback((hit: DocumentFindHit): Range | null => {
    const scroller = previewScrollRef.current
    const normalizedNeedle = normalizeInternalText(documentFindDirective.findText)
    if (!scroller || !normalizedNeedle) return null
    return resolvePreviewHitRange({
      scroller,
      sourceText: readEditorText(),
      hit,
      hits: documentFindHits,
      needle: normalizedNeedle,
      matching: findMatching,
    })
  }, [readEditorText, documentFindDirective.findText, documentFindHits, findMatching, previewScrollRef])

  /**
   * The `.search-hit` span a hit is rendered as.
   *
   * The highlight plugin wraps every match in one, so the range the locator
   * returns always sits inside one -- and it is the only element in the pane
   * safe to restyle: a match can be part of a word inside a link, a heading
   * or a table cell, and any of those would be the wrong thing to change.
   */
  const resolveMarkTarget = useCallback((hit: DocumentFindHit): HTMLElement | null => {
    const range = resolveHitRange(hit)
    if (!range) return null
    const startElement = range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement
    return startElement?.closest<HTMLElement>('.search-hit') ?? null
  }, [resolveHitRange])

  const markedPreviewHitRef = useRef<HTMLElement | null>(null)
  const markPreviewHitInPlace = useCallback((hit: DocumentFindHit): boolean => {
    const scroller = previewScrollRef.current
    if (!scroller) return false

    const range = resolveHitRange(hit)
    if (!range) return false

    // Whether it is on screen is asked of the match itself, not of the card's
    // highlight state. The highlight is block-granular and refreshed a frame
    // behind the scroll; this is the actual rectangle, and it is the thing the
    // reader is looking at when they decide the match is one they can see.
    const rect = range.getBoundingClientRect()
    if (rect.height <= 0 && rect.width <= 0) return false
    const scrollerRect = scroller.getBoundingClientRect()
    if (rect.bottom <= scrollerRect.top || rect.top >= scrollerRect.bottom) return false

    const marked = resolveMarkTarget(hit)
    if (!marked) return false
    revealSideways(range, scroller)

    markedPreviewHitRef.current?.classList.remove(PREVIEW_HIT_MARK_CLASS)
    marked.classList.add(PREVIEW_HIT_MARK_CLASS)
    markedPreviewHitRef.current = marked

    // A class written onto the DOM does not survive that DOM being rebuilt,
    // and a click is exactly the kind of event that can commit a render
    // elsewhere in the app. So the mark is put back once, on the next frame,
    // if the element it was written to is no longer in the document -- enough
    // to outlive a synchronous re-render, and nothing at all when there isn't
    // one, which is the ordinary case.
    requestAnimationFrame(() => {
      const current = markedPreviewHitRef.current
      if (current !== marked || marked.isConnected) return
      const replacement = resolveMarkTarget(hit)
      if (!replacement) return
      replacement.classList.add(PREVIEW_HIT_MARK_CLASS)
      markedPreviewHitRef.current = replacement
    })
    return true
  }, [previewScrollRef, resolveHitRange, resolveMarkTarget])

  /**
   * Scrolls the rendered pane to a hit, on the scrollbar's own journey.
   *
   * A hit in another part of the document is a long jump, and this app already
   * has one: the bridged journey the scrollbar's track click runs, with the
   * curtain over the cut and the thumb stretched across it. This used to
   * reinvent it -- `virtualizer.scrollToIndex(..., 'smooth')` to the owning
   * block, then a correction onto the match, each with its own retry loop --
   * and the reader saw the two halves as the pane arriving twice.
   *
   * So the hit is turned into a ratio and handed to that journey. The aim
   * already includes the third of a screen the correction used to add
   * afterwards, which leaves the correction below with nothing to do but
   * absorb the difference between modelled and real block heights.
   */
  const jumpToPreviewDocumentFindHit = useCallback((hit: DocumentFindHit) => {
    const scroller = previewScrollRef.current
    if (!scroller) return

    const normalizedNeedle = normalizeInternalText(documentFindDirective.findText)
    if (!normalizedNeedle) return

    const sourceText = readEditorText()
    const sourceLine = resolveSourceLineForOffset(sourceText, hit.index)

    /** Where the pane has to sit for this hit to read comfortably, in pixels. */
    const resolveTargetPxFromRange = (range: Range): number | null => {
      const rect = range.getBoundingClientRect()
      if (rect.height <= 0 && rect.width <= 0) return null
      const scrollerRect = scroller.getBoundingClientRect()
      const absoluteTop = scroller.scrollTop + (rect.top - scrollerRect.top)
      return absoluteTop - (scroller.clientHeight * FIND_HIT_LEAD_VIEWPORT_FRACTION)
    }

    const scrollToFallback = () => {
      // The hit's position is a CHARACTER ratio. Multiplying it by a pixel
      // height was always an approximation; on a windowed pane that height is
      // the mounted run, so it would aim inside whatever happens to be
      // mounted rather than at the hit. The document can place a ratio itself.
      const position = previewDocumentPositionRef?.current
      const ratio = clamp(hit.index / Math.max(1, sourceText.length), 0, 1)
      if (position?.isAtDocumentEdge) {
        position.travelToRatio(ratio)
        syncPreviewCustomScrollbar()
        return
      }
      const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      const target = maxScrollTop <= 0 ? 0 : ratio * maxScrollTop
      scrollToNonQuantizedSmooth(scroller, target, {
        onStep: () => syncPreviewCustomScrollbar(),
      })
    }

    // The correction that finishes the job when the aim could only be
    // modelled. Instant, because by then the reader has already arrived and an
    // animation would be a second journey.
    //
    // Held to a deadband, which is the whole difference between a correction
    // and a lurch: below a couple of pixels there is nothing to see and the
    // write is skipped entirely. Without it every jump ended with a hard snap
    // -- unnoticeable after a long journey, and on a short one the most
    // visible thing that happened.
    const scrollToMatch = (): boolean => {
      const range = resolveHitRange(hit)
      if (!range) return false
      const targetPx = resolveTargetPxFromRange(range)
      if (targetPx === null) return false

      if (Math.abs(targetPx - scroller.scrollTop) > FIND_HIT_CORRECTION_DEADBAND_PX) {
        const previousScrollBehavior = scroller.style.scrollBehavior
        scroller.style.scrollBehavior = 'auto'
        scroller.scrollTop = targetPx
        scroller.style.scrollBehavior = previousScrollBehavior
      }
      revealSideways(range, scroller)
      syncPreviewCustomScrollbar()
      return true
    }

    // Aim at the match itself whenever its block is already mounted -- which
    // is every short jump, and any long one into the overscan. A measured
    // rectangle is not an estimate, so converting it back into a ratio aims
    // the journey at the exact pixel it will land on and leaves the correction
    // above with nothing to do.
    //
    // The modelled aim below is for a hit whose block is not rendered yet: it
    // places the owning block by its character position, which is as good as
    // the height model, and the correction pays off the difference on arrival.
    const position = previewDocumentPositionRef.current ?? null
    const mountedRange = resolveHitRange(hit)
    const mountedTargetPx = mountedRange === null ? null : resolveTargetPxFromRange(mountedRange)
    const ratio = (mountedTargetPx !== null
      ? position?.ratioForScrollOffsetPx(mountedTargetPx)
      : position?.ratioForSourceLine(sourceLine, FIND_HIT_LEAD_VIEWPORT_FRACTION)) ?? null
    const didTravel = ratio !== null && travelPreviewToRatio(ratio)

    if (!didTravel) {
      // Through the pane's own landing, not a raw scrollTop write: this path
      // exists for the frames before the document can answer in ratios, and
      // the landing is what brings the target block into the mounted window.
      // It lands the block at the top; the centering is the in-block
      // correction below.
      const didScroll = previewScrollToSourceLineRef.current?.(sourceLine, { behavior: 'smooth' }) ?? false
      if (!didScroll) {
        scrollToFallback()
        return
      }
    }

    // The target block mounts (and measures) asynchronously, so the exact
    // in-block correction is retried across a few frames rather than given
    // up on after one -- same retry shape, and same attempt budget, as
    // scrollToRenderedElement's own. Landing on the block without the
    // correction is already a correct-enough result, which is what happens
    // when every attempt is used up.
    //
    // With the journey aiming at the hit itself this is no longer how the
    // reader gets there, only how the last few pixels of modelling error are
    // paid off -- and when the aim was measured rather than modelled, the
    // deadband means it does nothing at all.
    const refine = (attemptsLeft: number) => {
      // Never correct while the block-scroll animation is still travelling:
      // it recomputes scrollTop from its own captured start/target every
      // frame, so a correction landing mid-flight is erased on the next one
      // (see isSmoothScrollActive). Waiting isn't a failed
      // attempt, so it doesn't consume the budget.
      if (isSmoothScrollActive(scroller)) {
        requestAnimationFrame(() => refine(attemptsLeft))
        return
      }
      if (scrollToMatch()) return
      if (attemptsLeft <= 0) {
        syncPreviewCustomScrollbar()
        return
      }
      requestAnimationFrame(() => refine(attemptsLeft - 1))
    }
    requestAnimationFrame(() => refine(30))
  }, [
    readEditorText,
    documentFindDirective.findText,
    syncPreviewCustomScrollbar,
    previewScrollRef,
    previewScrollToSourceLineRef,
    previewDocumentPositionRef,
    travelPreviewToRatio,
    resolveHitRange,
  ])

  // The hit last marked by a card, Enter or Replace. The reader view marks a
  // hit in its pane and never in the editor's selection, so this is what its
  // Replace button replaces. After a replacement it is the empty place behind
  // the new text, which is where the reader view goes on from.
  const markedHitRef = useRef<DocumentFindHit | null>(null)
  // Bumped whenever a hit is marked, so the position below is re-derived.
  const [markedHitVersion, setMarkedHitVersion] = useState(0)

  /**
   * Where the marked hit stands in the hit list, or null when no listed hit
   * is marked. Derived from the marked hit's OFFSET against the current list
   * rather than stored, so a list rebuilt by an edit (a replace, typing in
   * the note) still answers for the hit at that offset, and a marked hit
   * that is no longer a match answers null.
   */
  const markedFindHitPosition = useMemo(() => {
    const marked = markedHitRef.current
    if (!marked || documentFindHits.length === 0) return null
    let low = 0
    let high = documentFindHits.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (documentFindHits[middle].index < marked.index) low = middle + 1
      else high = middle
    }
    return marked.matchLength > 0 && documentFindHits[low]?.index === marked.index ? low : null
    // markedHitVersion stands for markedHitRef, which a memo cannot watch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentFindHits, markedHitVersion])

  const handleJumpToDocumentFindHit = useCallback((hit: DocumentFindHit, { takeKeyboard = true }: { takeKeyboard?: boolean } = {}) => {
    markedHitRef.current = hit
    setMarkedHitVersion((version) => version + 1)
    if (isPreviewMode) {
      // A hit the reader can already see is not a journey. Travelling to it
      // would move the page under the very words they are reading to put them
      // somewhere marginally different; marking it says which match the card
      // meant and leaves everything where it is.
      //
      // The question is put to the match's own rectangle rather than to the
      // card's highlight: the highlight is block-granular and a frame behind
      // the scroll, so gating the behaviour on it would have made a click do
      // one thing while the card said the other.
      if (markPreviewHitInPlace(hit)) return

      jumpToPreviewDocumentFindHit(hit)
      return
    }

    const adapter = adapterRef.current
    if (!adapter) return

    // The same rule the rendered pane follows: a hit the reader can already
    // see is not a journey. Selecting it is what says "this one" in the edit
    // view -- the selection is the mark here -- so the page has no reason to
    // move underneath the words they are reading.
    //
    // Asked of the editor's own visible range rather than of the card's
    // highlight, for the reason the preview's does: the highlight is one frame
    // behind the scroll, and a click must not do one thing while the card says
    // another.
    const visibleLines = adapter.readVisibleSourceLineRange()
    const hitLine = resolveSourceLineForOffset(readEditorText(), hit.index)
    const isVisible = visibleLines !== null
      && hitLine >= visibleLines.fromLine
      && hitLine <= visibleLines.toLine

    // The selection IS the mark here, and the editor draws a selection only
    // while it holds the keyboard -- so a card pressed with the keyboard
    // elsewhere (the find field, another slot) must hand it to this editor
    // first. Synchronous, not scheduled: a press does not move focus
    // (focusOwnership.ts), so nothing the browser does afterwards undoes it.
    // A search marking its first hit by itself leaves the keyboard in the
    // field being typed in: the selection waits, and shows once the editor
    // has the keyboard back.
    if (takeKeyboard) focusEditorInEditMode({ restoreSelection: false })
    adapter.applySnapshot({
      selection: {
        anchor: hit.index,
        focus: hit.index + hit.matchLength,
        start: hit.index,
        end: hit.index + hit.matchLength,
        isCollapsed: false,
      },
      selectionScrollBehavior: isVisible ? 'preserve-scroll' : 'center-caged',
    })
  }, [isPreviewMode, jumpToPreviewDocumentFindHit, adapterRef, focusEditorInEditMode, markPreviewHitInPlace, readEditorText])

  const replaceDocumentFindHit = useCallback((hit: DocumentFindHit) => {
    const sourceText = readEditorText()
    const directive = resolveDocumentFindDirective(documentFindQuery, documentReplaceQuery, isDocumentReplaceMode)

    // Right-click should still behave like a normal jump when replace mode is not active.
    if (!directive.isReplaceMode || !directive.findText) {
      handleJumpToDocumentFindHit(hit)
      return
    }

    // The hit must still be a match under the same rule that found it (case
    // and whole word alike); if content shifted since the hits were computed,
    // jump instead so a non-match is never replaced.
    const selectedText = sourceText.slice(hit.index, hit.index + hit.matchLength)
    const scanner = createFindScanner(directive.findText, findMatching)
    const isStillMatch = hit.visibleIndex === undefined
      ? scanner.fold(selectedText) === scanner.fold(directive.findText)
        && (!findMatching.wholeWord || isWholeWordMatch(sourceText, hit.index, directive.findText))
      // A Reader hit may be written otherwise than it is shown.
      : hit.written === selectedText && scanner.fold(findSnippetOf(sourceText, hit).snippetMatch) === scanner.fold(directive.findText.replace(/\s+/g, ' '))
    if (!isStillMatch) {
      handleJumpToDocumentFindHit(hit)
      return
    }

    const replacementText = preserveCase ? applyPreserveCase(hit.visibleIndex === undefined ? selectedText : findSnippetOf(sourceText, hit).snippetMatch, directive.replaceText) : directive.replaceText
    const nextText = `${sourceText.slice(0, hit.index)}${replacementText}${sourceText.slice(hit.index + hit.matchLength)}`
    const replacementEnd = hit.index + replacementText.length
    markedHitRef.current = { ...hit, index: replacementEnd, matchLength: 0 }
    applyProgrammaticEditorText(nextText, hit.index, replacementEnd)
  }, [applyProgrammaticEditorText, documentFindQuery, documentReplaceQuery, findMatching, handleJumpToDocumentFindHit, isDocumentReplaceMode, preserveCase, readEditorText])

  const replaceAllDocumentFindHits = useCallback(() => {
    const sourceText = readEditorText()
    const directive = resolveDocumentFindDirective(documentFindQuery, documentReplaceQuery, isDocumentReplaceMode)
    if (!directive.isReplaceMode || !directive.findText) {
      return
    }

    // Every match, not the listed ones: the hit list stops at MAX_FIND_HITS,
    // and a replace-all that stopped with it would leave the rest.
    const replace = (matches: readonly SourceRange[]) => {
      const replaced = replaceMatches(sourceText, matches, directive.replaceText, preserveCase)
      if (replaced) applyProgrammaticEditorText(replaced.text, replaced.first.start, replaced.first.end)
    }
    if (!isPreviewMode) {
      replace(findSourceMatches(sourceText, directive.findText, findMatching))
      return
    }
    // The Reader replaces what it shows, and leaves the rest of the Markdown
    // (a link's address) alone. What that is, is the worker's to say; by its
    // answer the slot may show another note, or the note another text.
    const { current: noteId } = activeNoteIdRef
    void requestVisibleMatches(sourceText, directive.findText, findMatching).then((matches) => {
      if (activeNoteIdRef.current === noteId && readEditorText() === sourceText) replace(matches)
    })
  }, [activeNoteIdRef, applyProgrammaticEditorText, documentFindQuery, documentReplaceQuery, findMatching, isDocumentReplaceMode, isPreviewMode, preserveCase, readEditorText])

  const replaceSelectedDocumentFindHit = useCallback((): number | null => {
    if (documentFindHits.length === 0) return null
    // Edit view: the selection. Reader view: the hit it last marked.
    const marked = markedHitRef.current
    const selection = isPreviewMode
      ? (marked ? { start: marked.index, end: marked.index + marked.matchLength } : null)
      : adapterRef.current?.getSnapshot()?.selection ?? null
    const selected = selection && selection.end > selection.start
      ? documentFindHits.find((hit) => hit.index === selection.start && hit.index + hit.matchLength === selection.end)
      : undefined
    // One the Reader cannot replace (formatting divides it) is stepped over.
    if (selected && (selected.visibleIndex === undefined || selected.written !== undefined)) {
      replaceDocumentFindHit(selected)
      return null
    }
    const caret = selection?.end ?? 0
    const position = Math.max(0, documentFindHits.findIndex((hit) => hit.index >= caret))
    handleJumpToDocumentFindHit(documentFindHits[position])
    return position
  }, [adapterRef, documentFindHits, handleJumpToDocumentFindHit, isPreviewMode, replaceDocumentFindHit])

  /**
   * Steps to the next (1) or previous (-1) hit, wrapping at either end. The
   * position stepped from is the same one Replace reads: the selection in the
   * edit view, the last marked hit in the reader view. A selection that is
   * not itself a hit steps from its edge, so Next goes to the first hit after
   * the caret and Previous to the last one before it.
   */
  const stepDocumentFindHit = useCallback((direction: 1 | -1): number | null => {
    if (documentFindHits.length === 0) return null
    const marked = markedHitRef.current
    const selection = isPreviewMode
      ? (marked ? { start: marked.index, end: marked.index + marked.matchLength } : null)
      : adapterRef.current?.getSnapshot()?.selection ?? null
    const count = documentFindHits.length
    // The first hit starting at or past `offset`, or `count` when none does
    // (hits are in document order, so a binary search).
    const firstAtOrAfter = (offset: number) => {
      let low = 0
      let high = count
      while (low < high) {
        const middle = (low + high) >>> 1
        if (documentFindHits[middle].index < offset) low = middle + 1
        else high = middle
      }
      return low
    }
    let position: number
    if (!selection) {
      position = direction === 1 ? 0 : count - 1
    } else if (direction === 1) {
      // Past the selection's end: a marked hit steps to the one after it, a
      // caret to a hit starting at it. (Hits never overlap, so a hit ending
      // at selection.end cannot start at or after it.)
      position = firstAtOrAfter(selection.end) % count
    } else {
      position = (firstAtOrAfter(selection.start) - 1 + count) % count
    }
    handleJumpToDocumentFindHit(documentFindHits[position])
    return position
  }, [adapterRef, documentFindHits, handleJumpToDocumentFindHit, isPreviewMode])

  // EVERY SEARCH MARKS ITS FIRST HIT, as soon as its hits are in (the
  // reader's arrive from the worker). Keyed on the search itself -- the term,
  // the matching, the slot's mode -- so an edit that rebuilds the hit list
  // under the same search does not move the mark, and a search with no hits
  // marks one when a later hit list has some.
  //
  // Except when only the MATCHING changed under the same term (switching
  // between find and find & replace flips the case rule): that is the same
  // search seen differently, so the mark stays where it was -- on the same
  // hit if it is still one, else on the next hit after it -- rather than
  // sending the reader back to the top of the note.
  const searchKey = `${documentFindDirective.findText}|${findMatching.caseSensitive}|${findMatching.wholeWord}|${isPreviewMode}`
  const termKey = `${documentFindDirective.findText}|${isPreviewMode}`
  const unmarkedSearchRef = useRef<{ searchKey: string; keepFrom: number | null } | null>(null)
  const lastTermKeyRef = useRef<string | null>(null)
  useEffect(() => {
    const sameTerm = lastTermKeyRef.current === termKey
    lastTermKeyRef.current = termKey
    const marked = markedHitRef.current
    unmarkedSearchRef.current = documentFindDirective.findText
      ? { searchKey, keepFrom: sameTerm && marked ? marked.index : null }
      : null
  }, [searchKey, termKey, documentFindDirective.findText])
  useEffect(() => {
    const pending = unmarkedSearchRef.current
    if (pending?.searchKey !== searchKey || documentFindHits.length === 0) return
    unmarkedSearchRef.current = null
    const kept = pending.keepFrom === null ? undefined : documentFindHits.find((hit) => hit.index >= pending.keepFrom!)
    handleJumpToDocumentFindHit(kept ?? documentFindHits[0], { takeKeyboard: false })
  }, [searchKey, documentFindHits, handleJumpToDocumentFindHit])

  /** Marks the hit at a position in the list (the pager's typed number, its holds). */
  const jumpToDocumentFindHitAt = useCallback((position: number) => {
    const hit = documentFindHits[position]
    if (hit) handleJumpToDocumentFindHit(hit)
  }, [documentFindHits, handleJumpToDocumentFindHit])

  return {
    visibleDocumentFindHitRange,
    markedFindHitPosition,
    jumpToDocumentFindHitAt,
    handleJumpToDocumentFindHit,
    replaceDocumentFindHit,
    replaceAllDocumentFindHits,
    replaceSelectedDocumentFindHit,
    stepDocumentFindHit,
  }
}
