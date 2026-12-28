/**
 * THE READER ON THE PHONE: the open note, drawn by the pane the desktop's
 * render view uses (packages/notes/reader/useReaderPane.tsx), in the frame
 * every tab is drawn in, with the page's scrollbar and a finger's scrolling.
 *
 * One mounted Reader shows one note; the app gives it the note's id as its
 * key. It opens where the reader last was in the note (readerPlace.ts) and
 * remembers the place whenever the page comes to rest. Its text is shown only
 * once it stands there (previewSettleGate.ts).
 *
 * Loaded with the Markdown parser and the reader's fonts when the first note
 * is opened, not at the app's start.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { cancelSmoothScroll, isSmoothScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { followScroll } from '@thockdown/interaction/scrollWrites'
import { syncTextureToScroll } from '@thockdown/interaction/scrollTexture'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { DEFAULT_CONTINUOUS_DOCUMENT_MAX_BLOCKS, type DocumentPosition } from '@thockdown/notes/reader/documentPosition'
import { NoteSurroundingsContext, type NoteSurroundings } from '@thockdown/notes/reader/besideNote'
import { createPreviewMarkdownComponents, createPreviewSearchHighlightRehypePlugin, type ParsedInternalPreviewLink } from '@thockdown/notes/reader/PreviewMarkdown'
import { readPreviewLineHeightPx } from '@thockdown/notes/reader/previewBlockGeometry'
import { createPreviewSettleGate } from '@thockdown/notes/reader/previewSettleGate'
import { readerFontStyle } from '@thockdown/notes/reader/readerFont'
import { createReaderPages, type ReaderPages } from '@thockdown/notes/reader/readerPages'
import { captureReaderPlace, captureTopOffset, distanceToReaderPlace, placeOfOffset, RESTORE_OFFSET_LINES } from '@thockdown/notes/reader/readerPlace'
import { readReaderBridgeStyle, prewarmScrollBridge, registerScrollBridge, type ScrollBridgeSurface } from '@thockdown/notes/reader/scrollBridge'
import { useReaderPane, type PreviewScrollToSourceLineFn, type ReaderPane } from '@thockdown/notes/reader/useReaderPane'
import { startSpeedReadingSession, type SpeedReadingSession } from '@thockdown/notes/speedReading/speedReadingSession'
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import '@thockdown/notes/reader/reader.css'
import '@thockdown/notes/reader/readerFonts.css'
import { keepScreenAwake } from './display'
import { installFingerHold, installPageSwipe, installTextTaps } from './pageTouch'
import { PageScrollbar } from './PageScrollbar'
import { SpeedReadingRow } from './SpeedReadingRow'
import { followNoteLink, installReaderPage, notePictures, notePlace, readNoteText, setNotePlace, setPageEdges, stepChapter, turnPage, useNotes, type OpenNote } from './noteStore'

/** How long the page has stood still before the place is remembered. */
const PLACE_REST_MS = 250

/** How often the place is remembered while speed reading, which never rests. */
const SPEED_PLACE_MS = 1000
/** How many of those the place may stand still, held or at the note's end, before the screen may go dark as usual. */
const AWAKE_STILL_PLACES = 120

/** The width of a letter with its share of the spacing, in ems: how many fit in speed reading's row. */
const LETTER_WIDTH_EM = 0.5
/** The share of the page's width speed reading's row fills. */
const ROW_SHARE = 0.85

// Notes are not searched on the phone yet: nothing is marked.
const NO_HIGHLIGHTS = createPreviewSearchHighlightRehypePlugin('', { caseSensitive: false, wholeWord: false })

/** `onTapMiddle` answers a tap in the middle of the text, or anywhere on it while speed reading; full screen, it shows and hides the dock. */
export default function MobileReader({ note, dock, onTapMiddle }: { note: OpenNote; dock: ReactNode; onTapMiddle?: () => void }) {
  const { font, paged: wantsPages, speedReading, speedInRow } = useNotes()
  const paged = wantsPages && !speedReading
  const inRow = speedReading && speedInRow
  const frameRef = useRef<HTMLDivElement | null>(null)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const textureRef = useRef<HTMLDivElement | null>(null)
  const positionRef = useRef<DocumentPosition | null>(null)
  const scrollToLineRef = useRef<PreviewScrollToSourceLineFn | null>(null)
  const paneRef = useRef<ReaderPane | null>(null)
  /** Whether the page shows the text at the reader's place, so that where it stands says where they are. */
  const landedRef = useRef(false)

  const [gate] = useState(() => createPreviewSettleGate({
    getContainer: () => scrollerRef.current,
    // The thumb describes the text, so it comes with it.
    getCompanions: () => [scrollerRef.current?.closest('.sidebar-frame-stack')?.querySelector<HTMLElement>('.thockdown-scroll-thumb') ?? null],
  }))
  useEffect(() => () => gate.dispose(), [gate])

  const goTo = (anchorId: string | null) => {
    const line = anchorId === null ? null : resolveAnchorSourceLine(readNoteText(), anchorId)
    if (anchorId !== null && line !== null) paneRef.current?.scrollToAnchor(anchorId, line, false, false)
  }
  // A link to a place in this note goes there. One to another note or chapter names the desktop's own ids, which a file has none of.
  const [components] = useState(() => createPreviewMarkdownComponents(({ noteIdRaw, chapterIdRaw, anchorId }: ParsedInternalPreviewLink) => {
    if (noteIdRaw === null && chapterIdRaw === null) goTo(anchorId)
  }, () => {}))
  // One to a file beside this note opens that, and pictures beside it are shown.
  const [surroundings] = useState<NoteSurroundings>(() => ({
    imageSrc: notePictures(note.id),
    openFile: (path, anchorId) => { if (followNoteLink(path, anchorId)) goTo(anchorId) },
  }))

  const pagesRef = useRef<ReaderPages | null>(null)
  const [notifyCommit] = useState(() => () => {
    gate.notifyCommit()
    if (landedRef.current) pagesRef.current?.refresh()
  })
  const pane = useReaderPane({
    activeNoteId: note.id,
    isPreviewMode: true,
    components,
    searchHighlightPlugin: NO_HIGHLIGHTS,
    previewScrollRef: scrollerRef,
    readDisplayedText: readNoteText,
    displayedTextKey: note.textKey,
    previewScrollToSourceLineRef: scrollToLineRef,
    previewDocumentPositionRef: positionRef,
    noteSizeThresholdBlocks: DEFAULT_CONTINUOUS_DOCUMENT_MAX_BLOCKS,
    forceCharacterScrollbarThumb: false,
    onPreviewCommitted: notifyCommit,
    isPreviewSettleHolding: gate.isHolding,
  })
  paneRef.current = pane

  // ---- Where the reader is ----

  /** Starts speed reading, while it is on and has not started yet. */
  const startSpeedReadingRef = useRef<(() => void) | null>(null)
  const sessionRef = useRef<SpeedReadingSession | null>(null)
  /** Whether the place is where the words in one row have got to, and the page behind them stands elsewhere. */
  const readInRowRef = useRef(false)
  const landingRef = useRef<AbortController | null>(null)

  const land = useCallback((onLanded: () => void) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    landingRef.current?.abort()
    const landing = new AbortController()
    landingRef.current = landing
    landedRef.current = false
    cancelSmoothScroll(scroller)
    const place = notePlace(note.id)
    const finish = () => {
      // The landing is on the line's block; the place may be some way into it.
      const distance = distanceToReaderPlace(scroller, place)
      if (distance !== null && Math.abs(distance) >= 1) scroller.scrollTop += distance
      landedRef.current = true
      pagesRef.current?.settle()
      startSpeedReadingRef.current?.()
      onLanded()
    }
    const accepted = readNoteText().trim() !== '' && scrollToLineRef.current?.(place.line, {
      offsetPx: RESTORE_OFFSET_LINES * readPreviewLineHeightPx(scroller),
      whenReady: finish,
      signal: landing.signal,
    })
    if (!accepted) finish()
  }, [note.id])
  useEffect(() => () => landingRef.current?.abort(), [])

  const rememberPlace = useCallback((scroller: HTMLElement) => {
    if (!landedRef.current) return
    if (readInRowRef.current) {
      sessionRef.current?.leave()
      return
    }
    const place = captureReaderPlace(scroller)
    if (place) setNotePlace(note.id, place)
  }, [note.id])

  // What the dock's chapter steps ask of the page.
  useEffect(() => installReaderPage({
    rememberPlace: () => { if (scrollerRef.current) rememberPlace(scrollerRef.current) },
    showsStartOf: (line) => {
      const scroller = scrollerRef.current
      const start = scroller?.querySelector(`[data-source-line="${line}"]`)
      return !!scroller && !!start && start.getBoundingClientRect().top >= scroller.getBoundingClientRect().top - 1
    },
    goToPlace: () => land(() => {}),
    turn: (direction) => pagesRef.current?.turn(direction),
    changePace: (direction) => {
      if (direction === null) sessionRef.current?.endPaceChange()
      else sessionRef.current?.startPaceChange(direction)
    },
  }), [land, rememberPlace])

  const { status, textKey } = note
  useLayoutEffect(() => {
    if (status !== 'ready') return
    const generation = gate.beginSettle()
    land(() => gate.markRestoreApplied(generation))
  }, [gate, land, status, textKey])

  // The same text laid out anew (its font, the page's width, a face that has
  // only now arrived) keeps the reader at their place, unless they are moving.
  const layoutKey = JSON.stringify(font)
  const landAgain = useCallback(() => {
    const scroller = scrollerRef.current
    if (scroller && landedRef.current && !isSmoothScrollActive(scroller)) land(() => {})
  }, [land])
  useLayoutEffect(landAgain, [landAgain, layoutKey])
  useEffect(() => {
    document.fonts.addEventListener('loadingdone', landAgain)
    return () => document.fonts.removeEventListener('loadingdone', landAgain)
  }, [landAgain])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    let rest = 0
    const onScroll = () => {
      window.clearTimeout(rest)
      rest = window.setTimeout(() => rememberPlace(scroller), PLACE_REST_MS)
    }
    const onHidden = () => { if (document.visibilityState === 'hidden') rememberPlace(scroller) }
    let width = scroller.clientWidth
    const observer = new ResizeObserver(() => {
      if (scroller.clientWidth === width) {
        if (landedRef.current) pagesRef.current?.refresh()
        return
      }
      width = scroller.clientWidth
      landAgain()
    })
    observer.observe(scroller)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      window.clearTimeout(rest)
      observer.disconnect()
      scroller.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onHidden)
      // Closing the note: the page still stands where it was read.
      rememberPlace(scroller)
    }
  }, [rememberPlace, landAgain])

  // ---- Scrolling ----

  const bridgeRef = useRef<ScrollBridgeSurface | null>(null)
  useEffect(() => {
    const scroller = scrollerRef.current
    const frame = frameRef.current
    if (!scroller || !frame) return undefined
    const bridge: ScrollBridgeSurface = {
      host: frame,
      isComposited: true,
      textLayer: scroller,
      readStyle: () => readReaderBridgeStyle(scroller, readNoteText()),
    }
    bridgeRef.current = bridge
    const stopBridge = registerScrollBridge(scroller, bridge)
    // The texture is printed on the text and moves with it, by the note's
    // offset: in a long note the scroller's own starts over as parts come and go.
    const readTexture = () => {
      const offsetPx = positionRef.current?.readContinuousScrollOffsetPx?.() ?? scroller.scrollTop
      return () => { if (textureRef.current) syncTextureToScroll(offsetPx, textureRef.current) }
    }
    const stopFollowing = followScroll(scroller, { onEngineWrite: readTexture, onNativeScroll: () => readTexture()() })
    return () => {
      stopFollowing()
      stopBridge()
    }
  }, [])

  // Speed reading: the page glides at the reader's pace, or a few words of the
  // note at a time stand in one row over it. Ended before the pages below are
  // cut again.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    if (readInRowRef.current && !inRow) {
      // The page catches up with the words.
      readInRowRef.current = false
      land(() => {})
    }
    if (!speedReading) return undefined
    startSpeedReadingRef.current = () => {
      if (sessionRef.current) return
      if (!inRow) {
        sessionRef.current = startSpeedReadingSession({ view: 'render', scroller, readWordsBelow: () => paneRef.current?.readWordsBelowView() ?? null }, { onLeave: () => {} })
        return
      }
      const text = readNoteText()
      const { fontSize, letterSpacing } = getComputedStyle(scroller)
      const letterPx = parseFloat(fontSize) * LETTER_WIDTH_EM + (parseFloat(letterSpacing) || 0)
      sessionRef.current = startSpeedReadingSession(
        { view: 'edit', text, from: captureTopOffset(scroller, text) },
        { onLeave: (offset) => setNotePlace(note.id, placeOfOffset(text, offset)) },
        Math.floor((scroller.clientWidth * ROW_SHARE) / letterPx),
      )
      readInRowRef.current = sessionRef.current !== null
    }
    if (landedRef.current) startSpeedReadingRef.current()
    void keepScreenAwake(true)
    let stoodAt = notePlace(note.id)
    let still = 0
    const place = window.setInterval(() => {
      rememberPlace(scroller)
      still = notePlace(note.id) === stoodAt ? still + 1 : 0
      stoodAt = notePlace(note.id)
      if (still === AWAKE_STILL_PLACES) void keepScreenAwake(false)
      else if (still === 0) void keepScreenAwake(true)
    }, SPEED_PLACE_MS)
    return () => {
      window.clearInterval(place)
      void keepScreenAwake(false)
      startSpeedReadingRef.current = null
      rememberPlace(scroller)
      sessionRef.current?.end()
      sessionRef.current = null
    }
    // Another text is read by another session.
  }, [speedReading, inRow, textKey, land, rememberPlace, note.id])
  // A finger holds the gliding page, which it may move; in one row it is what
  // reads on, except where it only puts the dock away.
  const holdsText = speedReading && !(inRow && onTapMiddle)
  useEffect(() => (holdsText && frameRef.current ? installFingerHold(frameRef.current, {
    hold: () => sessionRef.current?.hold(),
    release: () => sessionRef.current?.release(),
    tapLeft: inRow ? () => sessionRef.current?.back() : undefined,
  }) : undefined), [holdsText, inRow])

  // A finger scrolls the text, or turns its pages.
  const { chapters } = note
  const chapterLinesRef = useRef<ReadonlySet<number>>(new Set())
  chapterLinesRef.current = useMemo(() => new Set(chapters.map(({ line }) => line)), [chapters])
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const frame = frameRef.current
    if (!scroller || !frame) return undefined
    const isAtDocumentEdge = (direction: -1 | 1) => positionRef.current?.isAtDocumentEdge?.(direction) ?? true
    if (!paged) return installTouchScroll(scroller, { isAtDocumentEdge })
    const pages = createReaderPages({
      scroller,
      isAtDocumentEdge,
      chapterLines: () => chapterLinesRef.current,
      readOffset: () => positionRef.current?.readContinuousScrollOffsetPx?.() ?? scroller.scrollTop,
      onPage: setPageEdges,
    })
    pagesRef.current = pages
    if (landedRef.current) pages.settle()
    // On the frame: the part of the scroller a page leaves out takes no touch.
    const stopTouch = installPageSwipe(frame, turnPage)
    // A picture that has only now arrived moves the lines below it.
    scroller.addEventListener('load', pages.refresh, true)
    return () => {
      scroller.removeEventListener('load', pages.refresh, true)
      stopTouch()
      pages.stop()
      pagesRef.current = null
      setPageEdges(null)
    }
  }, [paged])
  useEffect(() => (
    frameRef.current ? installTextTaps(frameRef.current, { ...(paged ? { tapSide: turnPage, holdSide: stepChapter } : speedReading ? { tapSide: onTapMiddle } : null), tapMiddle: onTapMiddle }) : undefined
  ), [paged, speedReading, onTapMiddle])

  // The stand-in text of a long journey, drawn before one needs it.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || !bridgeRef.current || status !== 'ready') return undefined
    const bridge = bridgeRef.current
    let cancel = prewarmScrollBridge(scroller, bridge)
    const again = () => {
      cancel()
      cancel = prewarmScrollBridge(scroller, bridge)
    }
    document.fonts.addEventListener('loadingdone', again)
    return () => {
      document.fonts.removeEventListener('loadingdone', again)
      cancel()
    }
  }, [status, textKey, layoutKey])

  const scrolledDocument = useMemo(() => ({ positionRef, layoutKey: `${textKey}|${layoutKey}` }), [textKey, layoutKey])
  return (
    <SidebarFrame panelMode={false} dock={dock} scrollbar={<PageScrollbar scrollerRef={scrollerRef} document={scrolledDocument} />}>
      <div className={`mobile-reader${paged ? ' is-paged' : ''}${inRow ? ' is-speed-row' : ''}`}>
        <div ref={frameRef} className="render-container">
          <div ref={textureRef} className="markdown-preview-texture" />
          <div className="reader-text-layer">
            <div
              ref={scrollerRef}
              data-typography-surface="render"
              className={`markdown-preview thockdown-custom-scrollbar style-${font.style}`}
              style={readerFontStyle(font)}
            >
              <NoteSurroundingsContext.Provider value={surroundings}>{pane.previewMarkdownElement}</NoteSurroundingsContext.Provider>
            </div>
          </div>
          {inRow ? <SpeedReadingRow pageRef={scrollerRef} font={font} /> : null}
        </div>
        {status === 'failed' ? <p className="mobile-reader-failed" role="alert">This note could not be read. Its file may have been moved or deleted.</p> : null}
      </div>
    </SidebarFrame>
  )
}
