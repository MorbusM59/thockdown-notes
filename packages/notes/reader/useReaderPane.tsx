/* eslint-disable react-refresh/only-export-components -- this hook module
   also defines PreviewMarkdownBlock, a small internal presentational
   component memoized for the pane's per-block rendering (see its own comment
   below); it isn't part of this module's public API, so there's nothing here
   for Fast Refresh to preserve identity of. */
/**
 * THE READER'S PANE: a note's Markdown as blocks, mounted whole or as a moving
 * window by the note's length, with everything that places it -- landing on a
 * source line, the scrollbar's document position, anchors. Shared by both
 * apps; it knows a text and a scroller and nothing of notes, editors or files.
 *
 * What the text's links and checkboxes DO is the host's: it hands in the
 * `components` that draw them (PreviewMarkdown.tsx's
 * `createPreviewMarkdownComponents`). The desktop's host is
 * apps/notes/src/editorSection/usePreviewMarkdownRendering.tsx.
 */
import { Component, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject, ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import {
  createPreviewMarkdownComponents,
  createPreviewSearchHighlightRehypePlugin,
  createPreviewSourceAnchorRehypePlugin,
  PREVIEW_MARKDOWN_REMARK_PLUGINS,
  previewUrlTransform,
} from './PreviewMarkdown'
import { parseHeadingAnchorFragment } from '../text/tableOfContentsText'
import { splitPreviewBlocksWithoutFullParse, type PreviewBlockSplitCache } from '../text/PreviewBlockSplit'
import { requestFullBlockSplit } from '../text/documentFactsClient'
import { resolvePreviewBlockIndexForSourceLine } from '../text/PreviewBlockIndex'
import { scrollToNonQuantizedSmooth } from '@thockdown/interaction/NonQuantizedSmoothScroll'
import { isSmoothScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { traceScroll } from '@thockdown/interaction/scrollTrace'
import {
  isContinuousDocument,
  resolveChunkedCharTarget,
  resolveChunkedScrollRatio,
  resolveChunkedThumbRatio,
  resolveViewportCharCapacity,
  resolveContinuousRatios,
  type DocumentPosition,
} from './documentPosition'
import { noteFrameCostScroll } from './previewFrameCostTrace'
import { usePreviewWindow, type PreviewWindowApi } from './usePreviewWindow'
import {
  buildBlockCharOffsets,
  resolveDocumentChars,
  resolveVisibleBlockIndexRange,
  resolveLastScreenChars,
  resolvePreviewCharScrollOffset,
  resolvePreviewCharViewport,
} from './previewCharPosition'
import { findBlockAtChar, type PreviewBlockMeasurement, type PreviewCharViewport } from './previewCharPosition'
import { countWordsFrom } from '../text/speedReadingChunks'
import {
  measurePreviewBlockGeometry,
  readPreviewEdgePaddingPx,
  resolvePreviewEdgeBlockClass,
} from './previewBlockGeometry'
import { resolvePreviewLandingScrollTop } from './previewLanding'
import { inputLagLog, traceInputLag } from '../text/inputLagTrace'

/**
 * The preview's position in character space, published for the scrollbar.
 *
 * Deliberately three small functions rather than a value: the scrollbar reads
 * this on every scroll event, and anything that had to be recomputed into
 * React state per frame would re-render the section instead.
 */
/**
 * What the preview hands the scrollbar.
 *
 * Deliberately nothing but `DocumentPosition` -- four methods, all in ratios.
 * The scrollbar is not told whether this document is being measured or
 * modelled, because a caller that could ask would eventually branch on the
 * answer, and then there would be two scrollbars again. See
 * packages/notes/reader/documentPosition.ts.
 */
export type PreviewDocumentPositionApi = DocumentPosition

/**
 * What the character ruler measures.
 *
 * Ordinary prose rather than a repeated glyph: the quantity wanted is the
 * average advance of a character in this document's alphabet, and 'M' repeated
 * would answer a question nobody asked. Long enough that one glyph's rounding
 * cannot move the average.
 */
const PREVIEW_CHAR_RULER_TEXT = 'the quick brown fox jumps over the lazy dog and then keeps going for a while longer so that one glyph cannot move the average'

/**
 * Scrolls the preview pane so the block covering `sourceLine` is mounted and
 * visible. Returns false only when there are no blocks to target at all
 * (e.g. an empty note) -- `opts.behavior` follows react-virtual's own
 * `ScrollBehavior` union ('auto'/instant by default, or 'smooth' to route
 * through this app's curve-based scroll engine -- see this hook's internal
 * `scrollToFn`).
 */
export type PreviewScrollToSourceLineFn = (
  sourceLine: number,
  opts?: {
    behavior?: 'auto' | 'smooth'
    /**
     * Opt-in: a landing the pane cannot serve YET is parked instead of
     * refused, and this is called once it has actually landed -- at once when
     * the block is already there, or when the split delivers it.
     *
     * "Cannot serve yet" means the pane has no block it can PROVE covers the
     * line: the split arrives in instalments, top of the document first, and
     * until a later block exists (or the split is complete) the last delivered
     * block would claim every line past it. Landing there is landing on the
     * wrong block, silently -- so without this option the call returns false.
     * It also waits until the pane knows whether it is windowed (see
     * isLayoutSettledRef), since that decision resets the scroller.
     *
     * At most one landing is parked; a newer one replaces it. Aborting
     * `signal` drops it, which is how a restore superseded by a note switch
     * keeps its landing from arriving on the next note's blocks.
     */
    whenReady?: () => void
    signal?: AbortSignal
    /**
     * How far below the pane's top edge to leave the block, in pixels.
     *
     * Omitted means flush at the top. A restore passes
     * `RESTORE_OFFSET_LINES` worth of the RENDER view's line height -- the
     * convention that a restored anchor sits one line below the border rather
     * than jammed against it. The offset is honoured against the DOCUMENT's
     * content, never against its page margin; see previewLanding.ts.
     */
    offsetPx?: number
  },
) => boolean

export interface UseReaderPaneOptions {
  /** The note shown, by any name that changes when another note is; its scroll window starts afresh with it. */
  activeNoteId: string | null
  /** Whether the pane is on screen; while it is not, its text is not split. */
  isPreviewMode: boolean
  /** How the note's elements are drawn, and what its links and checkboxes do. Keep its identity stable: a new one draws every block again. */
  components: ReturnType<typeof createPreviewMarkdownComponents>
  /** Marks the search's hits (PreviewMarkdown.tsx). Keep its identity stable too. */
  searchHighlightPlugin: ReturnType<typeof createPreviewSearchHighlightRehypePlugin>
  previewScrollRef: MutableRefObject<HTMLDivElement | null>
  /**
   * What the pane shows -- the live text, or the Time Machine snapshot being
   * browsed -- and the key that changes exactly when that may have changed
   * (useNoteSnapshotTimeline's `displayedTextKey`).
   */
  readDisplayedText: () => string
  displayedTextKey: string
  /**
   * Written (not read) by this hook so `useEditorSectionMount`'s scroll-
   * restore logic -- which mounts earlier in the same component and so
   * can't call this hook's own virtualizer directly -- can still force a
   * virtualized-out target block to mount before querying for it. See
   * `applyPreviewSourceAnchor` in useEditorSectionMount.ts.
   */
  previewScrollToSourceLineRef: MutableRefObject<PreviewScrollToSourceLineFn | null>
  /**
   * Filled in by this hook with the preview's position in CHARACTER space, for
   * the custom scrollbar to drive its thumb from -- see previewCharPosition.ts
   * for why the thumb is not a pixel quantity. Optional: without it the
   * scrollbar falls back to the pixel mapping it always used.
   */
  previewDocumentPositionRef?: MutableRefObject<PreviewDocumentPositionApi | null>
  /**
   * Optional warm-start cache from useEditorSectionMount's background parse.
   * When present and text matches, the preview pane skips its own expensive
   * first full remark parse and reuses the already-computed blocks + ranges.
   */
  previewBlockSplitCacheRef?: MutableRefObject<PreviewBlockSplitCache | null>
  /** Called in the layout phase after every commit of the preview block subtree, before paint. The settle gate uses it as its "the DOM may have moved" signal -- both to re-evaluate its own geometry fixed point and to let the scroll restore re-attempt its anchor lookup at exactly the moments the element could have appeared, instead of polling animation frames. */
  onPreviewCommitted?: () => void
  /** Where the reader has put the line between a pixel-measured scrollbar and a character-counting one, in BLOCKS -- shown to them as paragraphs (Options > Performance). See packages/notes/reader/documentPosition.ts for why blocks are the unit. */
  noteSizeThresholdBlocks: number
  /** Put every note on the character-counting side, whatever its size -- the reader's standing preference, which overrides the threshold rather than moving it. */
  forceCharacterScrollbarThumb: boolean
  /** Whether the settle gate is currently holding the preview hidden for a note load. The measurement survey's "stand aside for the reader" rule consults it, because a scroll fired while the pane is hidden is the restore's, not the reader's -- see the scroll listener below, and previewSettleGate.ts's isHolding. */
  isPreviewSettleHolding?: () => boolean
}

export interface ReaderPane {
  previewMarkdownElement: ReactNode
  /**
   * How many blocks the pane currently has -- see the return statement's own
   * note. Zero is an ordinary early state, not an error: the split arrives
   * progressively.
   */
  previewBlockCount: number
  /** Words of the note below the bottom of the pane, or null before the pane can say. */
  readWordsBelowView: () => number | null
  /** Lands on an anchor: a heading's (`heading:`) at the top of the pane, one the reader wrote in its middle, flashed. */
  scrollToAnchor: (anchorId: string, sourceLine: number, waitForNoteSwitch: boolean, instant: boolean) => void
}

interface PreviewMarkdownBlockProps {
  text: string
  lineOffset: number
  searchHighlightPlugin: ReturnType<typeof createPreviewSearchHighlightRehypePlugin>
  components: ReturnType<typeof createPreviewMarkdownComponents>
}

/**
 * Shows a block's source where its Markdown cannot be rendered. The parser and
 * the conversion to elements call themselves once per level of nesting, so a
 * line of some thousand `>` runs them out of stack. Thrown out of the pane,
 * that error takes the whole app off the screen, and again at every start
 * that opens the same text. An edit to the block tries it anew.
 */
class SourceWhereUnrenderable extends Component<{ text: string; lineOffset: number; children: ReactNode }, { text: string; failed: boolean }> {
  state = { text: this.props.text, failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  static getDerivedStateFromProps({ text }: { text: string }, shown: { text: string }) {
    return shown.text === text ? null : { text, failed: false }
  }

  render() {
    const { text, lineOffset, children } = this.props
    if (!this.state.failed) return children
    // The lines every rendered block names (createPreviewSourceAnchorRehypePlugin).
    const lastLine = lineOffset + text.split('\n').length - 1
    return <p className="reader-block-source" data-source-line={lineOffset} data-source-line-start={lineOffset} data-source-line-end={lastLine}>{text}</p>
  }
}

// Memoized on (text, lineOffset, searchHighlightPlugin, components) -- all
// either primitives or stable-until-actually-different references -- so a
// block whose own source text and position are unchanged skips
// ReactMarkdown's parse + hast-to-react conversion entirely, even though
// the parent recomputes the full block list on every keystroke. This is
// the actual perf win: editing inside one paragraph no longer reparses/
// reconciles the whole note. See PreviewBlockSplit.ts for the split itself.
const PreviewMarkdownBlock = memo(function PreviewMarkdownBlock({
  text,
  lineOffset,
  searchHighlightPlugin,
  components,
}: PreviewMarkdownBlockProps) {
  const sourceAnchorPlugin = useMemo(
    () => createPreviewSourceAnchorRehypePlugin(lineOffset),
    [lineOffset],
  )
  const rehypePlugins = useMemo(
    () => [searchHighlightPlugin, sourceAnchorPlugin],
    [searchHighlightPlugin, sourceAnchorPlugin],
  )

  return (
    <SourceWhereUnrenderable text={text} lineOffset={lineOffset}>
      <ReactMarkdown
        remarkPlugins={PREVIEW_MARKDOWN_REMARK_PLUGINS}
        rehypePlugins={rehypePlugins}
        components={components}
        urlTransform={previewUrlTransform}
      >
        {text}
      </ReactMarkdown>
    </SourceWhereUnrenderable>
  )
})

export function useReaderPane({
  activeNoteId,
  isPreviewMode,
  components: previewMarkdownComponents,
  searchHighlightPlugin: previewSearchHighlightPlugin,
  previewScrollRef,
  readDisplayedText,
  displayedTextKey,
  previewScrollToSourceLineRef,
  previewDocumentPositionRef,
  previewBlockSplitCacheRef,
  noteSizeThresholdBlocks,
  forceCharacterScrollbarThumb,
  onPreviewCommitted,
  isPreviewSettleHolding,
}: UseReaderPaneOptions): ReaderPane {
  // Recomputed on every displayed-text change to learn the current
  // block boundaries. The actual, expensive ReactMarkdown parse+render per
  // block is gated by PreviewMarkdownBlock's own memo, not by this -- but
  // the boundary recompute itself is a full remark parse of the whole
  // document if done naively, which is *not* cheap on a large note
  // (measured: seconds per keystroke on a ~12,000-line note). The
  // incremental split reuses the previous call's boundaries for whatever
  // span of the document the edit didn't touch, keyed on this hook's own
  // instance via splitCacheRef so concurrent panes/sections never share
  // state. See PreviewBlockSplit.ts for the reuse strategy and its safety
  // argument.
  const ownSplitCacheRef = useRef<PreviewBlockSplitCache | null>(null)
  const splitCacheRef = previewBlockSplitCacheRef ?? ownSplitCacheRef

  /**
   * The text the block split actually runs on.
   *
   * In RENDER VIEW it is the live text: the reader is looking at these blocks,
   * so they must be current, and this takes the live value in the SAME render
   * the mode flips in -- never a frame later, so the toggle cannot show a
   * stale pane.
   *
   * While the pane is HIDDEN the split does not run at all -- with one
   * exception worth naming, since the sentence above read as absolute and is
   * not: the key is SEEDED with the text present at mount, so the
   * first note a freshly-mounted section shows does get split even in edit
   * mode. That is not waste (the map is wanted anyway -- for the anchor, for
   * the toggle, and to persist) and it is not on the main thread, but it is
   * why a cold start requests a split the phrasing here would not lead you
   * to expect. Every note switch AFTER that leaves this text alone, which is
   * the part that matters: nothing on screen derives from these blocks in
   * edit mode, and the split is the single most expensive thing a keystroke
   * can trigger.
   *
   * It was first tried as a short settle (recompute ~180ms after typing
   * stops), on the reasoning that the incremental split is only cheap because
   * each call diffs against the previous one, so letting it fall far behind
   * would trade a per-keystroke cost for one big parse at the toggle. The
   * measurement said otherwise, and it is worth recording because the
   * reasoning was sound and wrong:
   *
   *   On LIST-structured markdown the split is pathologically slow whatever
   *   the delta. A 300,000-character document of list items produced a ~1
   *   SECOND task per Enter (`parseStructuralRanges`, CDP profile), and it
   *   made no difference whether the items formed one list node or were
   *   separated into thousands of individual blocks -- both ~950-1000ms. The
   *   settle therefore did not buy a cheap catch-up, it just moved a full
   *   second off the keystroke's own task and onto the next idle moment,
   *   where it still blocked the main thread. That is audible as an irregular
   *   gap in the typing sound at every line break, which is exactly how it
   *   was reported. Prose of five times the size produces no such task at all.
   *
   * So: pay it once, when the pane is actually about to be looked at. The
   * cost that remains is a real one and is the next thing to fix -- see the
   * handover doc -- but it belongs at a mode toggle, not between keystrokes.
   */
  // The text for that key, read once, in the first render that names the
  // key, and held in a ref rather than a variable: everything below that
  // needs it reads the ref, so no closure in this hook captures the text
  // (see useDisplayedNoteText.ts).
  //
  // While the pane is hidden the key is the one the ref already holds: the
  // last text shown, or the one present at mount. A ref rather than state,
  // which had to be brought up to date after every new text and so rendered
  // the Reader a second time for it.
  const splitSourceRef = useRef<{ key: string; text: string } | null>(null)
  const splitSourceKey = isPreviewMode ? displayedTextKey : splitSourceRef.current?.key ?? displayedTextKey
  if (splitSourceRef.current?.key !== splitSourceKey) {
    splitSourceRef.current = { key: splitSourceKey, text: readDisplayedText() }
  }
  // Warm-start from useEditorSectionMount's background prewarm if the text
  // matches. This avoids a second full remark parse on the first preview
  // render after edit mode had already parsed the document in the background.
  /**
   * The split, which this render DERIVES only when it can do so without a
   * full remark parse, and otherwise WAITS for.
   *
   * This used to call the total split here, in render. On a 2MB note that is
   * a 16-second remark parse inside a `useMemo`, on the main thread, inside
   * React's render phase -- the whole of a 26-second first open, measured in
   * a packaged build (scripts/perf/measureLargeNoteFirstOpen.mjs --mode=tree).
   * A worker had already been built for exactly this parse and could never
   * win, because a synchronous reader upstream of it always forced the answer
   * first. Moving work off the main thread cannot help while something in
   * render still demands it synchronously; the demand is the defect.
   *
   * So there are now three outcomes, and "not yet" is one of them:
   *   - the incremental path applies (a keystroke against a warm cache):
   *     sub-millisecond, stays here, because a worker round trip would be
   *     slower than the work.
   *   - the worker has already answered for this exact text: use it.
   *   - neither: PENDING. The pane renders no blocks, which is a real state
   *     and not a placeholder -- the editor chrome is its normal self and
   *     the text simply arrives, rather than appearing as raw source and
   *     then reflowing into formatted blocks.
   */
  const [workerSplit, setWorkerSplit] = useState<{ cache: PreviewBlockSplitCache; isComplete: boolean } | null>(null)
  const splitState = useMemo(
    () => {
      const cache = splitCacheRef.current
      const start = inputLagLog.isOn() ? performance.now() : 0
      const splitSourceText = splitSourceRef.current?.text ?? ''
      const incremental = splitPreviewBlocksWithoutFullParse(splitSourceText, cache)
      const fromWorker = workerSplit?.cache.text === splitSourceText ? workerSplit : null
      const resolved = incremental ? { cache: incremental, isComplete: true } : fromWorker
      if (inputLagLog.isOn()) {
        traceInputLag('[preview-block-cache] usePreviewMarkdownRendering split', {
          renderedLength: splitSourceText.length,
          hasMatchingCache: cache?.text === splitSourceText,
          cacheTextLength: cache?.text.length,
          ranges: cache?.ranges.length,
          source: incremental ? 'incremental' : fromWorker ? (fromWorker.isComplete ? 'worker' : 'worker-partial') : 'pending',
          resultRanges: resolved?.cache.ranges.length ?? 0,
          elapsedMs: Number((performance.now() - start).toFixed(2)),
        })
      }
      if (resolved) return resolved
      return { cache: { text: splitSourceText, ranges: [], blocks: [] } as PreviewBlockSplitCache, isComplete: false }
    },
    // splitSourceKey is not read: it names the text splitSourceRef holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [splitSourceKey, splitCacheRef, workerSplit],
  )
  const splitResult = splitState.cache

  /**
   * The only producer of a full split, and the thing that keeps a partial one
   * arriving.
   *
   * `isComplete` is the dependency rather than "is there anything yet",
   * deliberately: an instalment must not tear this effect down and restart
   * it, or the second instalment would arrive to a cancelled listener and the
   * document would stop filling in halfway. It re-runs exactly twice per
   * text -- once to ask, once when the answer is whole.
   */
  useEffect(() => {
    if (splitState.isComplete) return
    let cancelled = false
    // Withdrawn on cleanup, so a text this pane has moved past is never
    // parsed if it has not reached the worker yet.
    const withdrawn = new AbortController()
    void requestFullBlockSplit(splitSourceRef.current?.text ?? '', (partial) => {
      if (!cancelled) setWorkerSplit({ cache: partial, isComplete: false })
    }, withdrawn.signal).then((cache) => {
      if (!cancelled) setWorkerSplit({ cache, isComplete: true })
    })
    return () => {
      cancelled = true
      withdrawn.abort()
    }
  }, [splitState.isComplete, splitSourceKey])

  // Committed in an effect, not during the useMemo above, so this cache
  // update never happens during a render React might discard (Strict Mode's
  // double-invoke, an interrupted concurrent render) -- only once this
  // result has actually become what's on screen.
  //
  // An INCOMPLETE result is never committed. It describes the top of the
  // document and nothing below it, so the incremental path would diff the
  // next keystroke against a document it believes ends early, and
  // buildPersistedBlockMap would write that truncation to the database as if
  // it were the note's map.
  useLayoutEffect(() => {
    if (!splitState.isComplete) return
    splitCacheRef.current = splitResult
  }, [splitState.isComplete, splitResult, splitCacheRef])
  const previewBlocks = splitResult.blocks

  // Mirrors `previewBlocks` for callbacks below that resolve a block index
  // from a source line asynchronously (after a note switch, or an anchor
  // click) -- their own identity is kept stable across keystrokes (see
  // scrollToAnchorInPreview's deps), so they must read the *latest* blocks
  // through a ref rather than closing over a value from whenever they were
  // created.
  /**
   * Written DURING RENDER, not in an effect, and that is load-bearing.
   *
   * `useEditorSectionMount` is called BEFORE this hook (EditorSection.tsx
   * line ~492 against ~1575), and its scroll restore is a layout effect.
   * React runs every layout effect before any passive one, and layout effects
   * in declaration order -- so on the commit where preview mode turns on, the
   * restore reads this mirror while it still holds the PREVIOUS render's
   * blocks, whichever kind of effect updated it.
   *
   * That was a real defect and an ugly one: open a note in edit mode, jump to
   * a find hit, toggle to render -- and the pane stayed at the top. The
   * restore asked for line 10766, got -1 back because the mirror was still
   * empty, reported `landed=false`, and had already marked itself complete,
   * so nothing ever retried. It looked like the split not being ready and was
   * not: it happened long after the worker had finished, which is what ruled
   * that out.
   *
   * A ref that mirrors a rendered value has no reason to lag the render it
   * mirrors. Assigning here makes it current for every effect in the commit,
   * regardless of which hook declared them or in what order.
   */
  const previewBlocksRef = useRef(previewBlocks)
  previewBlocksRef.current = previewBlocks
  // Written during render for the same reason: a landing asked for in this
  // commit must know whether the blocks it sees are all there will be.
  const isSplitCompleteRef = useRef(splitState.isComplete)
  isSplitCompleteRef.current = splitState.isComplete

  // react-virtual's own scroll-correction loop (`reconcileScroll`)
  // re-invokes this whenever a target block's real, measured height
  // replaces its initial estimate mid-scroll -- both branches below must
  // stay correct when called repeatedly, with an updated offset, for what
  // is logically still the same scroll operation.
  /**
   * The one place this hook moves the continuous pane.
   *
   * Was react-virtual's `scrollToFn`, which received the scroller from the
   * virtualizer; it now takes it directly, because there is no virtualizer to
   * receive it from. Everything below the signature is unchanged, including
   * the reason it exists at all: both branches are things the browser's own
   * scrolling would do differently.
   */
  const scrollPreviewTo = useCallback((offset: number, behavior?: 'auto' | 'smooth') => {
    const scroller = previewScrollRef.current
    if (!scroller) return
    const target = offset

    if (behavior === 'smooth') {
      // This app's own curve-based motion (see NonQuantizedSmoothScroll.ts),
      // not native smooth-scroll.
      //
      // CAUTION: re-invoking this mid-flight is NOT free and NOT smooth. It
      // cancels the running animation and builds a fresh bell curve from the
      // current position, and a bell starts at zero velocity -- so a re-invoke
      // brings the scroll to a standstill and re-accelerates. It preserves
      // position, not velocity. (An earlier comment here claimed it "replans
      // smoothly from wherever the animation currently is"; that half-truth
      // cost this file a re-aiming loop that fired every frame.)
      //
      // react-virtual does re-invoke it while correcting a destination whose
      // target block has just been measured. That is tolerated because it is
      // rare and self-limiting -- a correction or two on arrival -- not
      // because it is smooth. If a caller needs to change a destination
      // mid-flight and keep the derivatives continuous, the tool for that is
      // buildContinuationPlan in ScrollCurvePlan.ts, which picks up from the
      // current velocity; this function is not it.
      scrollToNonQuantizedSmooth(scroller, target)
      return
    }

    // Deterministic, instant snap -- used for scroll *restoration* (note
    // open, edit/preview mode-switch), where an animated correction after
    // landing would read as jank, not polish. `.markdown-preview` has
    // `scroll-behavior: smooth` in CSS, so this must force `auto` itself or
    // the browser would animate this write too.
    const previousScrollBehavior = scroller.style.scrollBehavior
    scroller.style.scrollBehavior = 'auto'
    scroller.scrollTop = target
    scroller.style.scrollBehavior = previousScrollBehavior
  }, [previewScrollRef])

  // The windowed preview is created further down (it needs refs declared
  // between here and there), so callers up here reach it through a ref -- the
  // same reason readLineMetricsRef exists, and the same temporal dead zone
  // that forbids a direct reference. Null on a continuous document.
  const previewWindowApiRef = useRef<PreviewWindowApi | null>(null)

  // `smoothScrollToChar`, for the same reason and in the same way.
  const smoothScrollToCharRef = useRef<(charOffset: number) => unknown>(() => null)

  const parkedLandingRef = useRef<{ sourceLine: number; opts: NonNullable<Parameters<PreviewScrollToSourceLineFn>[1]> } | null>(null)

  const scrollPreviewToSourceLine = useCallback<PreviewScrollToSourceLineFn>((sourceLine, opts) => {
    const blocks = previewBlocksRef.current
    const index = resolvePreviewBlockIndexForSourceLine(blocks, sourceLine)
    // Covered only when a LATER block exists or the split is complete: until
    // then the last delivered block claims every line past it (see
    // `whenReady` on PreviewScrollToSourceLineFn).
    const isCovered = index >= 0 && (isSplitCompleteRef.current || index + 1 < blocks.length)
    // And only once the pane's strategy is final: a landing made in the
    // continuous pane is thrown away when it becomes windowed. Read at call
    // time; the ref is declared further down the file.
    if (!isCovered || !isLayoutSettledRef.current) {
      if (!opts?.whenReady || opts.signal?.aborted) return false
      parkedLandingRef.current = { sourceLine, opts }
      return true
    }

    const scrollerForLanding = previewScrollRef.current
    if (!scrollerForLanding) return false

    /**
     * The one landing arithmetic, applied to whichever pane found the block --
     * see previewLanding.ts for the rule and what it replaced.
     *
     * `offsetPx` is the caller's, not this function's: putting a block at the
     * top of the pane and putting it one line below the top are two different
     * intents, and only the restore has the second one. Find navigation asks
     * for a plain top-aligned travel and then does its own centering.
     */
    const land = (blockTopPx: number, contentAbovePx: number) => {
      const landing = resolvePreviewLandingScrollTop({
        blockTopPx,
        contentAbovePx,
        offsetPx: opts?.offsetPx ?? 0,
        maxScrollTopPx: scrollerForLanding.scrollHeight - scrollerForLanding.clientHeight,
      })
      scrollPreviewTo(landing, opts?.behavior === 'smooth' ? 'smooth' : 'auto')
    }

    // Windowed: there is no document-wide pixel space to scroll into, so the
    // block is mounted and landed on directly. No estimates to populate, no
    // measurement cache to invalidate, and no retry -- the answer is exact on
    // the first attempt, which is what the whole rest of this function is
    // trying and failing to be.
    const windowApi = previewWindowApiRef.current
    if (windowApi) {
      const offsets = blockCharOffsetsRef.current
      if (!offsets || index + 1 >= offsets.length) return false
      // landOnChar, not scrollToChar, AND its answer is used rather than
      // discarded -- both halves are load-bearing.
      //
      // scrollToChar alone leaves the very next adjustment pass free to
      // re-anchor the window and compensate scrollTop. That compensation
      // keeps the READER still, which is right when they are reading and
      // wrong here, because the reader is not where they are supposed to end
      // up yet -- so the target slid out from under the landing.
      //
      // landOnChar runs those passes to a standstill first and then REPORTS
      // the pixel the target ended up at; it does not go there. Ignoring that
      // report left the pane wherever the compensation had put it, which is
      // the note walking eight paragraphs on every switch. One write, to the
      // settled answer, is the landing.
      const landedPx = windowApi.landOnChar(offsets[index])
      if (landedPx === null) return false
      // How much document sits above the block: the run's own top pixel is the
      // page margin only while the run starts at block 0. Anywhere else there
      // is at least a window of document above it, which no one-line offset can
      // exhaust -- so say so rather than measuring a number that would be a
      // statement about the window instead of about the document.
      const contentAbovePx = windowApi.isRunAtDocumentStart()
        ? landedPx - readPreviewEdgePaddingPx(scrollerForLanding)
        : Number.POSITIVE_INFINITY
      land(landedPx, contentAbovePx)
      opts?.whenReady?.()
      return true
    }

    // Continuous: every block is mounted, so the block IS in the DOM and its
    // offset is a fact rather than a projection. One read, one write, no
    // retry -- the same shape the windowed branch above has always had.
    const measurement = continuousMeasurementsRef.current.find((entry) => entry.index === index)
    if (!measurement) return false
    // The whole document is in this scroller, so the content above the block is
    // simply everything between the page margin and it.
    land(measurement.start, measurement.start - readPreviewEdgePaddingPx(scrollerForLanding))
    opts?.whenReady?.()
    return true
  // blockCharOffsetsRef is deliberately absent from the deps: it is declared
  // further down the file, so naming it here would be a temporal dead zone
  // error, even though it is a stable ref the body may freely read at call
  // time. exhaustive-deps exempts refs, so this needs no suppression -- an
  // eslint-disable that sat here was reported as unused by the project's own
  // --report-unused-disable-directives lint run.
  }, [scrollPreviewTo, previewScrollRef])

  // See UsePreviewMarkdownRenderingOptions.previewScrollToSourceLineRef --
  // useEditorSectionMount's scroll-restore effect calls this via the ref, at
  // a point where it's already guaranteed to run after this hook's own
  // commit (it's deferred into requestAnimationFrame there).
  useLayoutEffect(() => {
    previewScrollToSourceLineRef.current = scrollPreviewToSourceLine
  }, [previewScrollToSourceLineRef, scrollPreviewToSourceLine])

  // Scrolls the currently rendered preview to a specific rendered element
  // (resolved lazily by `findTargetElement`, re-tried across animation
  // frames since switching notes re-renders ReactMarkdown asynchronously --
  // the target may not exist in the DOM yet on the frame this fires) and
  // flashes it. `sourceLine`, when known, is used to virtualizer-scroll to
  // the target's own block *before* the DOM query -- without this, a jump
  // into a block outside the currently-mounted window would silently find
  // nothing, since every block used to always be real DOM. Shared by both of
  // the app's two independent anchor mechanisms -- a manual
  // `[Anchor Text](#id)` definition (an inert `.note-anchor-marker` span)
  // and an automatic, on-the-fly heading anchor (the heading element itself,
  // via `data-source-line-start`) -- see scrollToAnchorInPreview/
  // scrollToHeadingAnchorInPreview below.
  const scrollToRenderedElement = useCallback((findTargetElement: () => HTMLElement | null, sourceLine: number | null, waitForNoteSwitch: boolean, instant: boolean, align: 'center' | 'start' = 'center') => {
    // On a note switch, previewBlocksRef.current can still hold the
    // *previous* note's (much shorter) block list for a few frames after
    // activateNote's promise resolves -- its own effect only commits once
    // React has actually re-rendered with the new note's text. The old code
    // resolved the block index exactly once, before the retry loop below,
    // so a resolution against a still-stale ref was never retried -- only
    // the DOM-element lookup was. Recomputing the index on every attempt
    // (cheap -- a binary search) closes that race: once the ref catches up,
    // the index changes and scrollToIndex finally targets the right block.
    let lastScrolledIndex = -1
    const attemptScroll = (attemptsLeft: number) => {
      if (sourceLine !== null) {
        const index = resolvePreviewBlockIndexForSourceLine(previewBlocksRef.current, sourceLine)
        if (index >= 0 && index !== lastScrolledIndex) {
          lastScrolledIndex = index
          // Animated only within the note the reader is already in. Coming
          // from another note there is nothing to orient -- and the pane has
          // normally already been restored straight onto this block anyway
          // (activateNote's overrideSourceAnchorLine), so this resolves to no
          // movement at all rather than a travel across the document.
          if (previewWindowApiRef.current) {
            // Windowed: the block may not be mounted, so it is travelled to by
            // its place in the source, which carries the window along.
            const charOffset = blockCharOffsetsRef.current?.[index]
            if (instant) scrollPreviewToSourceLine(sourceLine)
            else if (charOffset !== undefined) smoothScrollToCharRef.current(charOffset)
          } else {
            const measurement = continuousMeasurementsRef.current.find((entry) => entry.index === index)
            if (measurement) scrollPreviewTo(measurement.start, instant ? 'auto' : 'smooth')
          }
        }
      }

      const target = findTargetElement()

      // The correction below is a plain scroll write, and the travel above
      // is a curve animation that recomputes scrollTop from its own captured
      // start/target on every frame -- so correcting while it's still in
      // flight is erased on the animation's next frame, and it lands on the
      // block offset it planned for instead of on the element. Waiting for the
      // travel to settle is not a failed attempt, so it doesn't consume the
      // retry budget either; only a genuinely missing element does.
      const scroller = previewScrollRef.current
      const isTravelling = scroller !== null && isSmoothScrollActive(scroller)

      if (target && !isTravelling) {
        // Instant, not smooth -- the travel above already did
        // the (smooth) traveling; this is just a small, exact centering
        // correction within the target's own block, not a second hop.
        target.scrollIntoView({ block: align, inline: 'nearest' })
        // The flash is a find-hit device: it marks one match inside prose the
        // reader is scanning. A heading landing at the top of the viewport
        // already says where you are, so flashing it only adds motion to an
        // arrival that should feel settled. Manual anchors into mid-prose keep
        // it -- there the target really is one point among others.
        if (align !== 'start') {
          target.classList.add('note-anchor-marker-flash')
          window.setTimeout(() => target.classList.remove('note-anchor-marker-flash'), 1200)
        }
        return
      }

      if (isTravelling) {
        window.requestAnimationFrame(() => attemptScroll(attemptsLeft))
        return
      }

      if (attemptsLeft <= 0) return
      window.requestAnimationFrame(() => attemptScroll(attemptsLeft - 1))
    }

    // Same budget either way. The two cases used to differ (30 vs. 5)
    // because only a note switch was expected to need time -- but the
    // retried work is a DOM query plus a binary search, and an
    // already-active note still has to wait for a virtualized-out block to
    // mount and measure, which a five-frame budget routinely lost.
    if (waitForNoteSwitch) {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => attemptScroll(30)))
    } else {
      attemptScroll(30)
    }
  }, [scrollPreviewTo, scrollPreviewToSourceLine, previewScrollRef])

  // Scrolls to a manual `[Anchor Text](#anchor-id)` definition, rendered as
  // an inert `.note-anchor-marker` span carrying the id verbatim.
  const scrollToAnchorInPreview = useCallback((anchorId: string, sourceLine: number | null, waitForNoteSwitch: boolean, instant: boolean) => {
    scrollToRenderedElement(() => {
      const scoped = previewScrollRef.current
      if (!scoped) return null
      const candidates = Array.from(scoped.querySelectorAll<HTMLElement>('.note-anchor-marker'))
      return candidates.find((el) => el.dataset.anchorId === anchorId) ?? null
    }, sourceLine, waitForNoteSwitch, instant)
  }, [scrollToRenderedElement, previewScrollRef])

  // Scrolls to an automatic, on-the-fly heading anchor -- there's no literal
  // DOM marker to search for (the heading's own source was never rewritten),
  // so the target is the heading element itself, found via the
  // `data-source-line-start` attribute createPreviewSourceAnchorRehypePlugin
  // already stamps on every heading.
  const scrollToHeadingAnchorInPreview = useCallback((sourceLine: number, waitForNoteSwitch: boolean, instant: boolean) => {
    const selector = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']
      .map((tag) => `${tag}[data-source-line-start="${sourceLine}"]`)
      .join(', ')
    // Top-aligned, never centred: the heading is the start of what the reader
    // asked for, so centring spends the upper half of the viewport on the
    // section they were leaving.
    scrollToRenderedElement(() => previewScrollRef.current?.querySelector<HTMLElement>(selector) ?? null, sourceLine, waitForNoteSwitch, instant, 'start')
  }, [scrollToRenderedElement, previewScrollRef])
  const scrollToAnchor = useCallback<ReaderPane['scrollToAnchor']>((anchorId, sourceLine, waitForNoteSwitch, instant) => {
    if (parseHeadingAnchorFragment(anchorId) !== null) scrollToHeadingAnchorInPreview(sourceLine, waitForNoteSwitch, instant)
    else scrollToAnchorInPreview(anchorId, sourceLine, waitForNoteSwitch, instant)
  }, [scrollToHeadingAnchorInPreview, scrollToAnchorInPreview])

  // ---------------------------------------------------------------------
  // The spacer and the character ruler.
  //
  // CONTINUOUS DOCUMENTS measure every block outright (under
  // CONTINUOUS_DOCUMENT_MAX_CHARS), which is what turns `scrollHeight` into a true total
  // and lets the scrollbar use the plain pixel identity (editor/
  // documentPosition.ts). Over that threshold the document is windowed
  // (previewWindow.ts): its scroller holds only the mounted run. Neither pane
  // estimates the heights of unmounted blocks, so nothing surveys them.
  // ---------------------------------------------------------------------
  const spacerRef = useRef<HTMLDivElement | null>(null)
  const [spacerReady, setSpacerReady] = useState(false)
  const charRulerRef = useRef<HTMLDivElement | null>(null)

  // ---------------------------------------------------------------------
  // Position in character space -- see previewCharPosition.ts.
  // ---------------------------------------------------------------------
  /**
   * The same hazard as `previewBlocksRef` above, and the same fix: the
   * WINDOWED landing reads these offsets, so a stale mirror here fails a
   * restore exactly as an empty block list does.
   *
   * Guarded on the blocks' identity rather than recomputed every render --
   * `buildBlockCharOffsets` walks every block, and a render is not a reason
   * to redo that.
   */
  const blockCharOffsetsRef = useRef<Float64Array | null>(null)
  const blockCharOffsetsSourceRef = useRef<typeof previewBlocks | null>(null)
  if (blockCharOffsetsSourceRef.current !== previewBlocks) {
    blockCharOffsetsSourceRef.current = previewBlocks
    blockCharOffsetsRef.current = buildBlockCharOffsets(previewBlocks)
  }
  // The whole document's length in the same space, known from the source
  // before the split has delivered anything below the top. Every ratio
  // divides by this rather than by the last offset, which only reaches the
  // document's end once the split is complete.
  const documentCharsRef = useRef(0)
  documentCharsRef.current = resolveDocumentChars(splitResult.text)

  // Which of the two strategies this document gets, decided by its length and
  // nothing else -- the same boundary packages/notes/reader/documentPosition.ts draws, and the
  // same one the scrollbar's own two answers are chosen by. Under it the
  // document is measured outright and scrolled as one piece; over it the pane
  // holds a moving window and never has a whole-document height at all. No
  // switch, no flag: a chunked document is always windowed.
  const isWindowed = forceCharacterScrollbarThumb
    || !isContinuousDocument(previewBlocks.length, noteSizeThresholdBlocks)

  /**
   * The one place the answer lives once it has been decided for this commit.
   *
   * `isWindowed` above is resolved during render; the document-position API
   * below is called long afterwards, from scroll handlers and the scrollbar.
   * If that second reader recomputed the answer for itself, the two could
   * disagree -- the setting can move between them, and so can the document's
   * own length -- and a document rendered one way while being described the
   * other is exactly the scrollbar that lies which documentPosition.ts warns
   * about. So it is computed once and read from here.
   */
  const isWindowedRef = useRef(isWindowed)
  isWindowedRef.current = isWindowed

  /**
   * Whether `isWindowed` is FINAL for this document. It is decided from the
   * blocks delivered so far, and a large note's split arrives in instalments:
   * its first ones are under the threshold, so the pane starts continuous and
   * flips to windowed part-way through -- resetting the scroller, and with it
   * any landing already made. The block count only grows, so windowed is
   * final the moment it is reached; continuous is final only once the split
   * is complete. A landing waits for this (see `whenReady`).
   */
  const isLayoutSettledRef = useRef(false)
  isLayoutSettledRef.current = isWindowed || splitState.isComplete

  const renderPreviewBlock = useCallback((block: { text: string; startLine: number }, index: number) => (
    <PreviewMarkdownBlock
      key={index}
      text={block.text}
      lineOffset={block.startLine}
      searchHighlightPlugin={previewSearchHighlightPlugin}
      components={previewMarkdownComponents}
    />
  ), [previewSearchHighlightPlugin, previewMarkdownComponents])

  // The typography host, for the windowed path.
  //
  // It carries two things, and only the second is still needed here. The PROBE
  // -- the wrapping sentence -- belongs to readLineMetrics, which a windowed
  // pane no longer calls at all; it is kept because the same element is what
  // the virtualized path measures, and one definition is better than two that
  // can drift. The RULER is the live one: `readViewportCharCapacity` divides
  // the pane's width by its measured character advance to size the thumb, and
  // usePreviewWindow watches its box as the signal that the geometry behind
  // `lastScreenChars` has moved.
  const typographyProbeElement = useMemo(() => (
    // Clipped: hidden content still counts towards what the pane can scroll,
    // and the ruler is wider than a narrow pane.
    <div
      aria-hidden="true"
      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: 0, overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none', zIndex: -1 }}
    >
      {/* The character ruler.
          A fixed string that is not allowed to wrap, so its width divided by
          its length is the average advance of a character at this font, size
          and letter spacing -- MEASURED, in one read, with no inference.
          The probe above cannot answer this: it reports where a particular
          sentence happened to break, which gives an average of 102.5
          characters a line against a real capacity of at least 127, and always
          in the direction of over-counting lines. */}
      <div
        ref={charRulerRef}
        data-preview-char-ruler=""
        style={{ position: 'absolute', top: 0, left: 0, whiteSpace: 'pre', display: 'inline-block', width: 'max-content' }}
      >
        {PREVIEW_CHAR_RULER_TEXT}
      </div>
    </div>
  ), [])

  /**
   * The windowed preview -- see previewWindow.ts and usePreviewWindow.tsx.
   *
   * Called unconditionally and inert on a continuous document, so the two
   * strategies never become a conditional hook. When it is live, the four
   * primitives below (measurements, char viewport, and the two scroll-to-
   * character calls) are redirected to it and EVERYTHING ELSE -- every ratio,
   * the thumb, the source-line mapping -- runs unchanged, because all of that
   * was already expressed in character space.
   */
  const previewWindow = usePreviewWindow({
    enabled: isWindowed,
    isPaneVisible: isPreviewMode,
    previewScrollRef,
    previewBlocks,
    blockCharOffsetsRef,
    documentCharsRef,
    isSplitComplete: splitState.isComplete,
    renderBlock: renderPreviewBlock,
    overlay: isWindowed ? typographyProbeElement : null,
    geometryProbeRef: charRulerRef,
    displayedTextKey,
    activeNoteId,
  })
  previewWindowApiRef.current = isWindowed ? previewWindow.api : null

  /**
   * The virtualizer's current block geometry.
   *
   * `getMeasurements()` is private; `measurementsCache` is the public array it
   * writes its result into, and it is current as of the last time the memo
   * chain ran. `getVirtualItems()` is what runs that chain (it is memoized, so
   * calling it here is a cache read on all but the first call after an
   * invalidation), which is why it is called first and its result discarded.
   */
  /**
   * The continuous pane's block geometry, read from the DOM.
   *
   * A continuous document mounts every block, so its geometry is not modelled
   * anywhere -- it is simply what the browser laid out, and this reads it.
   * That is the whole reason the estimate/survey apparatus is gone: there is
   * no block whose height has to be guessed, because there is no block that
   * is not there.
   *
   * Literally the same read the windowed pane does, now that it IS the same
   * read: measurePreviewBlockGeometry, which carries the offsetParent/padding
   * correction both panes need -- see its own doc comment for what that
   * correction is and what it cost to have written twice.
   *
   * Cached rather than read per call: `readCharViewport` runs on scroll, and
   * a forced layout per scroll event is exactly the cost this pane cannot
   * afford. Rebuilt when the blocks change or the container resizes, which is
   * when it can actually be wrong.
   */
  const continuousMeasurementsRef = useRef<readonly PreviewBlockMeasurement[]>([])
  const rebuildContinuousMeasurements = useCallback(() => {
    const container = spacerRef.current
    if (!container) {
      continuousMeasurementsRef.current = []
      return
    }
    continuousMeasurementsRef.current = measurePreviewBlockGeometry(container).measurements
  }, [])

  const readBlockMeasurements = useCallback(() => {
    if (isWindowed) return previewWindow.api.readMeasurements()
    return continuousMeasurementsRef.current
  }, [isWindowed, previewWindow.api])

  /**
   * Rebuilt when the layout can actually have changed: a different block
   * list, or the container's own box moving under a resize or a typography
   * change. In the layout phase, before paint, so nothing ever reads the
   * previous document's geometry against this document's DOM.
   */
  useLayoutEffect(() => {
    if (isWindowed) return undefined
    rebuildContinuousMeasurements()

    const container = spacerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return undefined
    // On the container rather than the scroller: a font or spacing change
    // re-wraps the text and moves every block without the scroller's own box
    // changing at all, and that is the case a scroller-width observer misses.
    const observer = new ResizeObserver(() => rebuildContinuousMeasurements())
    observer.observe(container)
    return () => observer.disconnect()
  }, [isWindowed, previewBlocks, rebuildContinuousMeasurements, spacerReady])

  /**
   * Releases a parked landing (see `whenReady`) when the blocks it waited for
   * are committed. Declared after the continuous pane's measurement effect so
   * the geometry it lands on is this commit's.
   *
   * Through a microtask, not from this effect's body: on a windowed note the
   * landing re-anchors the block window and reads back where the target
   * ended up, which needs a synchronous commit (usePreviewWindow's
   * anchorWindowOn, a flushSync), and React cannot commit from inside its own
   * commit. A microtask runs once this commit has finished and still before
   * the browser paints. If the landing still cannot be served it simply parks
   * itself again, to wait for the next instalment -- a wait on the blocks,
   * not a retry.
   */
  useLayoutEffect(() => {
    const parked = parkedLandingRef.current
    if (!parked) return
    queueMicrotask(() => {
      if (parkedLandingRef.current !== parked) return
      parkedLandingRef.current = null
      if (parked.opts.signal?.aborted) return
      scrollPreviewToSourceLine(parked.sourceLine, parked.opts)
    })
  }, [previewBlocks, isWindowed, spacerReady, scrollPreviewToSourceLine])

  const readCharViewport = useCallback((): PreviewCharViewport | null => {
    if (isWindowed) return previewWindow.api.readCharViewport()
    const scroller = previewScrollRef.current
    if (!scroller) return null
    return resolvePreviewCharViewport({
      offsets: blockCharOffsetsRef.current,
      totalChars: documentCharsRef.current,
      measurements: readBlockMeasurements(),
      scrollTop: scroller.scrollTop,
      clientHeight: scroller.clientHeight,
    })
  }, [readBlockMeasurements, previewScrollRef, isWindowed, previewWindow.api])

  /**
   * Words of the note below the bottom of the pane, for speed reading's time
   * left (`speedReadingSession.ts`): the pane's character viewport, the words
   * of every later block, and the cut block's words in proportion to its
   * characters. Each block's words are counted once per split (the same
   * markdown-aware count the edit view reads by) and prefix-summed, so a
   * read is a binary search rather than a walk of the note.
   */
  const blockWordPrefixRef = useRef<{ blocks: typeof previewBlocks; prefix: Float64Array } | null>(null)
  const readWordsBelowView = useCallback((): number | null => {
    const viewport = readCharViewport()
    const offsets = blockCharOffsetsRef.current
    const blocks = previewBlocksRef.current
    if (!viewport || !offsets || offsets.length !== blocks.length + 1) return null
    if (blockWordPrefixRef.current?.blocks !== blocks) {
      const prefix = new Float64Array(blocks.length + 1)
      for (let i = 0; i < blocks.length; i += 1) prefix[i + 1] = prefix[i] + countWordsFrom(blocks[i].text, 0)
      blockWordPrefixRef.current = { blocks, prefix }
    }
    const { prefix } = blockWordPrefixRef.current
    const endChar = viewport.startChar + viewport.visibleChars
    if (endChar >= viewport.totalChars) return 0
    // Past the blocks split so far there is no word count to read yet.
    if (endChar >= offsets[blocks.length]) return null
    const index = findBlockAtChar(offsets, endChar)
    const span = offsets[index + 1] - offsets[index]
    const passed = span > 0 ? Math.min(1, Math.max(0, (endChar - offsets[index]) / span)) : 1
    const blockWords = prefix[index + 1] - prefix[index]
    return prefix[blocks.length] - prefix[index + 1] + blockWords * (1 - passed)
  }, [readCharViewport, previewBlocksRef])

  const scrollToChar = useCallback((charOffset: number) => {
    if (isWindowed) { previewWindow.api.scrollToChar(charOffset); return }
    const offset = resolvePreviewCharScrollOffset({
      offsets: blockCharOffsetsRef.current,
      measurements: readBlockMeasurements(),
      charOffset,
    })
    if (offset === null) return
    // Through scrollPreviewTo rather than straight onto scrollTop, so this
    // gets the same instant snap with native smooth-scroll suppressed that
    // every other programmatic scroll in this hook does.
    scrollPreviewTo(offset)
  }, [scrollPreviewTo, readBlockMeasurements, isWindowed, previewWindow.api])

  /**
   * Travels to a character position, re-aiming as the document's geometry
   * changes underneath the animation.
   *
   * A pixel target fixed at click time is a promise the app cannot keep. Click
   * the track at 30% the moment a large note opens and that target is 30% of
   * whatever the heights are currently believed to be -- before the model
   * lands, a flat 56px a block, which on a real document is ~70% short.
   * Measured: the same click landed 13% into the document instead of 30%, and
   * the travel animation is long enough (18s for 100,000px on this hardware)
   * that the model lands, blocks are measured, and the total size moves
   * repeatedly WHILE it is in flight -- each change quietly redefining what
   * the fixed pixel target meant.
   *
   * So the target is held in character space, which does not move, and
   * re-projected into pixels every frame. `scrollToNonQuantizedSmooth`
   * re-plans smoothly from wherever the animation currently is, and no-ops on
   * an unchanged target, so this costs nothing until the geometry actually
   * moves. The threshold keeps a few pixels of measurement noise from
   * re-planning (and so restarting the easing) on every frame.
   */
  /**
   * How long this document is, in lines, and how tall a line is.
   *
   * Both come off the typography probe that already lives in the measurement
   * host: its text is fixed and known, so the number of lines it wraps onto
   * gives characters-per-line directly, and its computed style gives the line
   * height. No layout of the document itself is consulted, which is the whole
   * point -- the thumb must not resize because the app finished measuring
   * something.
   *
   * Counted over the BLOCKS rather than the raw source, so the blank lines
   * that separate blocks (and render as nothing) are not counted as lines.
   * Cached against the block list's own identity, which changes only when the
   * text does.
   */

  /**
   * Travels to a character position. Plans once; never re-aims.
   *
   * The curve this rides on is a physics model whose whole value is continuous
   * derivatives -- no jump in position, velocity or acceleration. Re-targeting
   * it mid-flight does NOT preserve that: `scrollToNonQuantizedSmooth` cancels
   * the running animation and builds a fresh bell curve from the current
   * position, and a bell starts at zero velocity. So every re-aim drops the
   * scroll to a standstill and re-accelerates.
   *
   * An earlier version of this function re-aimed every frame the target moved
   * more than 24px, to chase a destination whose pixel address kept changing
   * while the height model settled. It was defending against a real error --
   * the flat 56px estimate put a click at 30% nearer 13% -- but it paid for it
   * with the one property the animation exists to have, and it fired
   * repeatedly per travel. The estimate is now within a fraction of a percent
   * within a third of a second, so the error it defended against is gone and
   * the cure is worse than the disease.
   *
   * The rule this leaves: a travel is planned once, against the geometry as it
   * stands, and plays to completion untouched. If the document's pixel
   * geometry shifts underneath it, we land slightly off -- nobody knows where
   * 60% of a document "should" have been, and everybody feels a velocity jump.
   * The only thing allowed to interrupt a travel is the reader.
   */
  const smoothScrollToChar = useCallback((charOffset: number) => {
    const scroller = previewScrollRef.current
    if (!scroller) return null
    if (isWindowed) {
      // A destination the scroller can actually reach is an ordinary curve
      // over measured pixels. Anything else is planned from the CHARACTER
      // distance and the window is re-anchored at the cut, under the curtain
      // -- see the onBridgeCut option in NonQuantizedSmoothScroll.ts.
      //
      // MOUNTED IS NOT REACHABLE, and conflating the two is what sent most
      // scrollbar clicks in a large note nowhere. A block can be inside the
      // window and still sit past `maxScrollTop`: the window's last screenful
      // cannot be brought to the top of the pane, because nothing is mounted
      // below it to scroll into. Asking for that pixel clamps, so the travel
      // lands short of where the reader clicked -- and no curtain is raised,
      // because this branch has already decided none is needed. The question
      // is not "is it mounted" but "can a plain scroll get there", and only
      // the second one is a question about `scrollTop`.
      // The rule itself lives in the window (resolveReachableCharPx), shared
      // with the instant landing, so the two cannot disagree about it.
      const reachablePx = previewWindow.api.resolveReachableCharPx(charOffset)
      traceScroll(() => `route   char=${charOffset}`
        + ` reachable=${reachablePx === null ? 'no' : Math.round(reachablePx)}`
        + ` -> ${reachablePx !== null ? 'plain scroll' : 'BRIDGE'}`)
      if (reachablePx !== null) return scrollToNonQuantizedSmooth(scroller, reachablePx)

      const viewport = previewWindow.api.readCharViewport()
      const startChar = viewport?.startChar ?? 0
      const visibleChars = Math.max(1, viewport?.visibleChars ?? 1)
      // Characters converted to pixels ONLY to choose the journey's shape and
      // its duration -- never to place anything. The exchange rate is the
      // reader's own screenful, which is the one it is safe to be wrong about:
      // the ramps are relative distances and the landing comes from the cut.
      const plannedDistancePx = ((charOffset - startChar) / visibleChars) * scroller.clientHeight
      return scrollToNonQuantizedSmooth(scroller, scroller.scrollTop + plannedDistancePx, {
        journeyDistancePx: plannedDistancePx,
        // Land AND settle the window before reporting a pixel back. The
        // ramp-down aims at whatever this returns and then plays for a couple
        // of hundred milliseconds, so it has to be a number that will still
        // mean the same thing when the animation arrives -- see landOnChar.
        onBridgeCut: () => previewWindow.api.landOnChar(charOffset),
      })
    }
    const offset = resolvePreviewCharScrollOffset({
      offsets: blockCharOffsetsRef.current,
      measurements: readBlockMeasurements(),
      charOffset,
    })
    if (offset === null) return null
    return scrollToNonQuantizedSmooth(scroller, offset)
  }, [previewScrollRef, readBlockMeasurements, isWindowed, previewWindow.api])
  smoothScrollToCharRef.current = smoothScrollToChar

  /**
   * A jump to a character the split has not delivered yet. The track speaks
   * the whole document from the first frame, so a click low on it while a
   * large note is still splitting names a place no block covers; landing on
   * the last delivered block instead would be landing somewhere else. It is
   * parked, like a source-line landing, and released by the instalment that
   * covers it -- a wait on the blocks, not a retry. At most one: a newer jump
   * replaces it, and the reader scrolling by wheel, key or finger drops it, so a
   * parked target never yanks a reader who has moved on.
   */
  const parkedCharRef = useRef<number | null>(null)
  const isCharDelivered = useCallback((charOffset: number) => {
    const offsets = blockCharOffsetsRef.current
    return isSplitCompleteRef.current || (!!offsets && charOffset < offsets[offsets.length - 1])
  }, [])
  const parkCharUnlessDelivered = useCallback((charOffset: number): boolean => {
    parkedCharRef.current = isCharDelivered(charOffset) ? null : charOffset
    return parkedCharRef.current !== null
  }, [isCharDelivered])
  useEffect(() => {
    const drop = () => { parkedCharRef.current = null }
    window.addEventListener('wheel', drop, { capture: true, passive: true })
    window.addEventListener('keydown', drop, { capture: true })
    // A press on the scrollbar parks its own target after this has dropped the last.
    window.addEventListener('pointerdown', drop, { capture: true })
    return () => {
      window.removeEventListener('wheel', drop, { capture: true })
      window.removeEventListener('keydown', drop, { capture: true })
      window.removeEventListener('pointerdown', drop, { capture: true })
    }
  }, [])
  useLayoutEffect(() => {
    const parked = parkedCharRef.current
    if (parked === null || !isCharDelivered(parked)) return
    parkedCharRef.current = null
    // Through a microtask for the parked source-line landing's reason: the
    // windowed landing commits synchronously, which React cannot do from
    // inside its own commit.
    queueMicrotask(() => scrollToChar(parked))
  }, [previewBlocks, isCharDelivered, scrollToChar])

  /**
   * The two answers to "where are we", behind one interface.
   *
   * Which one this document gets is decided by its length alone, and the
   * scrollbar never learns which it got -- see packages/notes/reader/documentPosition.ts for
   * why the boundary is drawn there and why everything crossing it is a ratio.
   *
   * The decision is re-read on every call rather than latched, so a document
   * that grows past the threshold is described the new way from then on. That
   * can only happen at a note switch or on the way back from edit mode --
   * nobody types into the render view -- so there is no risk of the semantics
   * flickering under a reader's hand.
   */
  const documentPosition = useMemo<DocumentPosition>(() => {
    // Reads the answer the renderer already committed to, rather than asking
    // the question again -- see isWindowedRef.
    const isContinuous = () => !isWindowedRef.current

    const readContinuousRatios = () => {
      const scroller = previewScrollRef.current
      if (!scroller) return null
      return resolveContinuousRatios({
        scrollTopPx: scroller.scrollTop,
        clientHeightPx: scroller.clientHeight,
        scrollHeightPx: scroller.scrollHeight,
      })
    }

    /**
     * How many characters this pane's viewport holds, from its character grid.
     *
     * Columns x rows / 2 -- see resolveViewportCharCapacity. Every term is
     * geometry: the column width from the ruler's measured character advance,
     * the row height from the line height, the content width from the pane.
     * None of it depends on the text currently on screen, so the same document
     * at the same settings gets the same thumb every time it is opened.
     */
    const readViewportCharCapacity = () => {
      const scroller = previewScrollRef.current
      const ruler = charRulerRef.current
      if (!scroller || !ruler) return null
      const rulerWidthPx = ruler.getBoundingClientRect().width
      if (!(rulerWidthPx > 0)) return null
      const style = window.getComputedStyle(ruler)
      const lineHeightPx = parseFloat(style.lineHeight) || (parseFloat(style.fontSize) * 1.5)
      return resolveViewportCharCapacity({
        // clientWidth excludes the scrollbar but INCLUDES the pane's padding,
        // which no text is set in -- the ruler sits inside the same content
        // box the blocks do, so its own width is the column width.
        contentWidthPx: ruler.parentElement?.getBoundingClientRect().width ?? scroller.clientWidth,
        viewportHeightPx: scroller.clientHeight,
        charWidthPx: rulerWidthPx / PREVIEW_CHAR_RULER_TEXT.length,
        lineHeightPx,
      })
    }

    /**
     * How many characters the document's last screenful holds.
     *
     * The single number the scrollbar's span is built from, and the same
     * quantity however the pane is rendering:
     *
     *  - WINDOWED, from the tail probe (usePreviewWindow.tsx) -- a hidden,
     *    bounded render of the document's final blocks, measured once per
     *    document and geometry.
     *  - CONTINUOUS, straight from the virtualizer's measurements, which
     *    already cover every block including the last ones.
     *
     * Null until whichever of those can answer does. The caller stands in the
     * grid capacity for the frame or two that takes, which is close enough that
     * the correction is invisible and honest enough that it is never mistaken
     * for the measurement.
     */
    const readLastScreenChars = () => {
      const scroller = previewScrollRef.current
      if (!scroller) return null
      const measured = isWindowed
        ? previewWindowApiRef.current?.readLastScreenChars() ?? null
        : resolveLastScreenChars({
          offsets: blockCharOffsetsRef.current,
          measurements: readBlockMeasurements(),
          blockCount: previewBlocksRef.current.length,
          clientHeightPx: scroller.clientHeight,
        })
      return measured ?? readViewportCharCapacity()
    }

    // The chunked thumb's size is a question about the TEXT -- how much of the
    // document one screen holds -- answered in CHARACTERS.
    //
    // Information is characters, not lines: two screenfuls with the same line
    // count can hold very different amounts of document, and the thumb's whole
    // job is to say how much is left to read. Characters are also what the
    // thumb's POSITION is measured in, so size and position speak one unit.
    const readChunkedThumbRatio = () => {
      const charsPerScreen = readViewportCharCapacity()
      const totalChars = documentCharsRef.current
      if (charsPerScreen === null) return null
      return resolveChunkedThumbRatio({ charsPerScreen, totalChars })
    }

    const readThumbRatio = () => (
      isContinuous() ? readContinuousRatios()?.thumbRatio ?? null : readChunkedThumbRatio()
    )

    /**
     * A source line's position in the block/character space everything else
     * here speaks, interpolated through the block that owns it.
     *
     * Block granularity alone is not enough: a hit two thirds of the way down
     * a long paragraph would be aimed at that paragraph's first line, and on
     * a tall block that is most of a screen out. The fraction is taken in
     * lines rather than characters because a source line is what the caller
     * has and what the block records.
     */
    const charForSourceLine = (sourceLine: number): number | null => {
      const blocks = previewBlocksRef.current
      const offsets = blockCharOffsetsRef.current
      if (!offsets || offsets.length < 2 || blocks.length === 0) return null

      const index = resolvePreviewBlockIndexForSourceLine(blocks, sourceLine)
      if (index < 0 || index + 1 >= offsets.length) return null

      const block = blocks[index]
      const blockChars = offsets[index + 1] - offsets[index]
      const blockLines = block.text.split('\n').length
      const linesIn = Math.max(0, sourceLine - block.startLine)
      const fraction = blockLines > 0 ? Math.min(1, linesIn / blockLines) : 0
      return offsets[index] + (blockChars * fraction)
    }

    const ratioForSourceLine = (sourceLine: number, leadViewportFraction = 0): number | null => {
      const scroller = previewScrollRef.current
      const charOffset = charForSourceLine(sourceLine)
      if (!scroller || charOffset === null) return null

      // Nothing to prepare any more. This used to populate estimates and make
      // the virtualizer re-ask for them, because the offsets read below were
      // only as good as whichever estimate tier happened to be in force --
      // and entering render view was precisely the moment the good tiers were
      // empty. A continuous pane now mounts every block, so the offsets are
      // read from the DOM and are simply true on the first attempt.

      // Both strategies back the target off by the same fraction of a screen,
      // each in its own units -- the whole point of doing it here rather than
      // correcting the pixels afterwards is that the arrival is already right
      // and there is nothing left to nudge.
      if (isContinuous()) {
        const offset = resolvePreviewCharScrollOffset({
          offsets: blockCharOffsetsRef.current,
          measurements: readBlockMeasurements(),
          charOffset,
        })
        if (offset === null) return null
        const maxScrollTopPx = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        if (!(maxScrollTopPx > 0)) return 0
        const lead = scroller.clientHeight * leadViewportFraction
        return Math.min(1, Math.max(0, (offset - lead) / maxScrollTopPx))
      }

      const viewport = readCharViewport()
      if (!viewport) return null
      const lastScreenChars = readLastScreenChars()
      if (lastScreenChars === null) return null
      return resolveChunkedScrollRatio({
        startChar: Math.max(0, charOffset - (viewport.visibleChars * leadViewportFraction)),
        totalChars: viewport.totalChars,
        lastScreenChars,
      })
    }

    const readVisibleSourceLineRange = (): { fromLine: number; toLine: number } | null => {
      const scroller = previewScrollRef.current
      const blocks = previewBlocksRef.current
      if (!scroller || blocks.length === 0) return null

      // Through resolveVisibleBlockIndexRange, which translates a measurement
      // POSITION into a document block INDEX. This used to call
      // findBlockAtPixel and use its answer directly, which is the same
      // number only while the pane mounts every block -- see that function's
      // own note on what the windowed pane made of it.
      const visible = resolveVisibleBlockIndexRange(readBlockMeasurements(), scroller.scrollTop, scroller.clientHeight)
      if (!visible) return null

      const clampIndex = (index: number) => Math.min(blocks.length - 1, Math.max(0, index))
      const firstIndex = clampIndex(visible.firstIndex)
      const lastIndex = clampIndex(visible.lastIndex)

      const lastBlock = blocks[lastIndex]
      const lastBlockLines = lastBlock.text.split('\n').length
      return {
        fromLine: blocks[firstIndex].startLine,
        toLine: lastBlock.startLine + Math.max(0, lastBlockLines - 1),
      }
    }

    const ratioForScrollOffsetPx = (offsetPx: number): number | null => {
      const scroller = previewScrollRef.current
      if (!scroller) return null

      if (isContinuous()) {
        const maxScrollTopPx = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        if (!(maxScrollTopPx > 0)) return 0
        return Math.min(1, Math.max(0, offsetPx / maxScrollTopPx))
      }

      // Through resolvePreviewCharViewport rather than a conversion of its
      // own: it is the same pixel-to-character mapping the live reading uses,
      // so this stays the inverse of resolveChunkedTarget by construction
      // instead of by two functions agreeing to stay in step.
      const at = resolvePreviewCharViewport({
        offsets: blockCharOffsetsRef.current,
        totalChars: documentCharsRef.current,
        measurements: readBlockMeasurements(),
        scrollTop: offsetPx,
        clientHeight: scroller.clientHeight,
      })
      const lastScreenChars = readLastScreenChars()
      if (!at || lastScreenChars === null) return null
      return resolveChunkedScrollRatio({
        startChar: at.startChar,
        totalChars: at.totalChars,
        lastScreenChars,
      })
    }

    const resolveChunkedTarget = (ratio: number) => {
      const viewport = readCharViewport()
      if (!viewport) return null
      // The tail probe measures how many characters the last screen holds, so
      // that the bottom of the track means the end of the document rather
      // than a screen short of it. It restarts on every change of document,
      // typography or pane width, and until it answers this used to return
      // null -- which made `travelToRatio` return null, which made the click
      // do NOTHING AT ALL. A click that is silently dropped is far worse than
      // one that lands slightly low at the very bottom of the track, and the
      // scroller clamps that overshoot itself, so zero is the honest stand-in
      // while the real answer is still being measured.
      const lastScreenChars = readLastScreenChars()
      if (lastScreenChars === null) {
        traceScroll(() => `route   ratio=${ratio.toFixed(4)} tail probe not ready,`
          + ` mapping straight through the document`)
      }
      return resolveChunkedCharTarget({
        ratio,
        totalChars: viewport.totalChars,
        lastScreenChars: lastScreenChars ?? 0,
      })
    }

    return {
      readScrollRatio: () => {
        if (isContinuous()) return readContinuousRatios()?.scrollRatio ?? null
        const viewport = readCharViewport()
        const lastScreenChars = readLastScreenChars()
        if (!viewport || lastScreenChars === null) return null
        return resolveChunkedScrollRatio({
          startChar: viewport.startChar,
          totalChars: viewport.totalChars,
          lastScreenChars,
        })
      },

      readThumbRatio,

      ratioForSourceLine,

      readVisibleSourceLineRange,

      ratioForScrollOffsetPx,

      // A CHUNKED ratio is final from its first answer: it divides the
      // screen's character capacity (geometry) by the document's length,
      // which is the source's and is known before the split has delivered a
      // single block. A CONTINUOUS one reads a scrollHeight made of the blocks
      // mounted, and the split arrives in instalments, top first -- so it is
      // final once the split is complete and not before. The scrollbar
      // COMMITS the thumb's size on the first settled answer and holds it
      // (scrollThumbMetrics.ts). Settling the chunked ratio on completion as
      // well left a large note drawing the provisional pixel ratio of its
      // mounted window until then, which resized the thumb on every window
      // move while the note loaded.
      isThumbRatioSettled: () => !isContinuous() || isSplitCompleteRef.current,

      // Only a windowed pane has an end that is not the document's, and only a
      // windowed pane's scrollTop stops counting at a window boundary.
      isAtDocumentEdge: isWindowed ? previewWindowApiRef.current?.isAtDocumentEdge : undefined,

      readContinuousScrollOffsetPx: isWindowed ? previewWindowApiRef.current?.readContinuousScrollOffsetPx : undefined,

      jumpToRatio: (ratio) => {
        const scroller = previewScrollRef.current
        if (!scroller) return
        if (isContinuous()) {
          const maxScrollTopPx = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
          scrollPreviewTo(ratio * maxScrollTopPx)
          return
        }
        const charTarget = resolveChunkedTarget(ratio)
        if (charTarget !== null && !parkCharUnlessDelivered(charTarget)) scrollToChar(charTarget)
      },

      travelToRatio: (ratio) => {
        const scroller = previewScrollRef.current
        if (!scroller) return null
        if (isContinuous()) {
          const maxScrollTopPx = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
          return scrollToNonQuantizedSmooth(scroller, ratio * maxScrollTopPx)
        }
        const charTarget = resolveChunkedTarget(ratio)
        if (charTarget === null || parkCharUnlessDelivered(charTarget)) return null
        return smoothScrollToChar(charTarget)
      },
    }
  }, [
    previewScrollRef,
    readBlockMeasurements,
    readCharViewport,
    scrollToChar,
    smoothScrollToChar,
    scrollPreviewTo,
    previewBlocksRef,
    isWindowed,
    parkCharUnlessDelivered,
  ])

  useLayoutEffect(() => {
    if (!previewDocumentPositionRef) return undefined
    previewDocumentPositionRef.current = documentPosition
    return () => { previewDocumentPositionRef.current = null }
  }, [previewDocumentPositionRef, documentPosition])

  useEffect(() => {
    const scroller = previewScrollRef.current
    if (!scroller) return undefined
    // Frame timings are recorded only for scrolls the READER made: one fired
    // while the settle gate has the pane hidden is the restore's, and timing
    // frames nobody saw would describe a scroll nobody performed.
    const onScroll = () => {
      if (isPreviewSettleHolding?.()) return
      noteFrameCostScroll(() => ({
        blocks: previewBlocksRef.current.length,
        chars: documentCharsRef.current,
      }))
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [previewScrollRef, spacerReady, isPreviewSettleHolding, previewBlocksRef, blockCharOffsetsRef])

  /**
   * The continuous pane: every block, in normal flow.
   *
   * Nothing here is positioned, offset or sized by this code. The document is
   * small enough to mount outright -- that is what the reader's paragraph
   * threshold guarantees -- so the browser lays it out and the layout IS the
   * geometry. There is no total size to compute, no estimate to correct, and
   * no measurement to survey; `scrollHeight` is true from the first frame
   * because every block that contributes to it is present.
   *
   * `display: flow-root` on each wrapper, exactly as the windowed pane does
   * it, and it is load-bearing rather than cosmetic: in plain normal flow
   * adjacent block margins COLLAPSE into each other, which the previous
   * absolutely-positioned rendering never did. Without it the whole document
   * would re-space itself the moment this changed.
   *
   * Memoized so that per-frame App re-renders (scroll thumb state and the
   * like) don't walk the block list unless something that affects its output
   * actually changed.
   */
  const previewMarkdownElement = useMemo(() => isWindowed ? null : (
    <div ref={(node) => { spacerRef.current = node; if (node) setSpacerReady(true) }}>
      {previewBlocks.map((block, index) => (
        <div
          key={index}
          data-index={index}
          // Marks the document's own edge blocks for the page-margin rule in
          // reader.css -- by class rather than by DOM position, kept from
          // the virtualized rendering where the two could differ. They cannot
          // any more, but naming the thing you mean still beats relying on
          // where it happens to sit, and the windowed pane next door still
          // needs the class for real.
          className={resolvePreviewEdgeBlockClass(index, previewBlocks.length)}
          style={{ display: 'flow-root' }}
        >
          <PreviewMarkdownBlock
            text={block.text}
            lineOffset={block.startLine}
            searchHighlightPlugin={previewSearchHighlightPlugin}
            components={previewMarkdownComponents}
          />
        </div>
      ))}
    </div>
  ), [isWindowed, previewBlocks, previewSearchHighlightPlugin, previewMarkdownComponents])

  // Deliberately dependency-free: this must fire after EVERY commit of this
  // hook's output, not only when some tracked value changed -- react-virtual
  // corrects block offsets through its own state updates, and those commits
  // are exactly the ones the settle gate needs to hear about. useLayoutEffect
  // (not useEffect) so the notification lands before paint, keeping the gate's
  // reveal decision in the same frame as the geometry it just observed.
  useLayoutEffect(() => {
    onPreviewCommitted?.()
  })

  return {
    // Two renderings of the same document, chosen by size: the windowed pane
    // mounts a moving run of it, the continuous pane mounts all of it. Neither
    // estimates anything.
    previewMarkdownElement: isWindowed ? previewWindow.element : previewMarkdownElement,
    /**
     * How many blocks this pane currently has, which is the one fact that
     * decides whether it can answer a question about itself at all --
     * `readVisibleSourceLineRange` returns null at zero, and the split now
     * arrives progressively, so zero is an ordinary early state rather than
     * an error.
     *
     * Exposed as a VALUE, not a readiness boolean or a callback, so a
     * consumer can simply depend on it: an effect that needs the pane to be
     * able to answer re-runs when that changes, instead of asking early,
     * failing, and retrying on a timer until it gives up. One consumer did
     * exactly that and went silently blind on large notes once the split
     * stopped being synchronous.
     */
    previewBlockCount: previewBlocks.length,
    readWordsBelowView,
    scrollToAnchor,
  }
}
