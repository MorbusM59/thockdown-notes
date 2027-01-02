/**
 * THE READER ON THE PHONE: the open note, drawn by the pane the desktop's
 * render view uses (packages/notes/reader/useReaderPane.tsx), in the frame
 * every tab is drawn in, with the page's scrollbar and a finger's scrolling,
 * or, page by page, between two bars that show where the page is
 * (packages/notes/reader/ReaderProgressBar.tsx).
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
import { scrollToNonQuantizedSmooth } from '@thockdown/interaction/NonQuantizedSmoothScroll'
import { activeSmoothScroll, cancelSmoothScroll, isSmoothScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { followScroll } from '@thockdown/interaction/scrollWrites'
import { syncTextureToScroll } from '@thockdown/interaction/scrollTexture'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { DEFAULT_CONTINUOUS_DOCUMENT_MAX_BLOCKS, type DocumentPosition } from '@thockdown/notes/reader/documentPosition'
import { NoteSurroundingsContext, type NoteSurroundings } from '@thockdown/notes/reader/besideNote'
import { createPreviewMarkdownComponents, createPreviewSearchHighlightRehypePlugin, type ParsedInternalPreviewLink } from '@thockdown/notes/reader/PreviewMarkdown'
import { readPreviewLineHeightPx } from '@thockdown/notes/reader/previewBlockGeometry'
import { createPreviewSettleGate } from '@thockdown/notes/reader/previewSettleGate'
import { readerFontStyle } from '@thockdown/notes/reader/readerFont'
import { outlineOf, type OutlineSpan } from '@thockdown/notes/reader/readerOutline'
import { createReaderPages, createShownPage, type PagePlace, type ReaderPages } from '@thockdown/notes/reader/readerPages'
import { ReaderProgressBar } from '@thockdown/notes/reader/ReaderProgressBar'
import { captureReaderPlace, distanceToReaderPlace, RESTORE_OFFSET_LINES, START_OF_NOTE } from '@thockdown/notes/reader/readerPlace'
import { readReaderBridgeStyle, prewarmScrollBridge, registerScrollBridge, type ScrollBridgeSurface } from '@thockdown/notes/reader/scrollBridge'
import { useReaderPane, type PreviewScrollToSourceLineFn, type ReaderPane } from '@thockdown/notes/reader/useReaderPane'
import { installSpeedReadingKeys } from '@thockdown/notes/speedReading/speedReadingKeys'
import { startSpeedReadingSession, type SpeedReadingSession } from '@thockdown/notes/speedReading/speedReadingSession'
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import '@thockdown/notes/reader/reader.css'
import '@thockdown/notes/reader/readerFonts.css'
import '@thockdown/notes/reader/readerProgress.css'
import { installFingerHold, installPageSwipe, installTextTaps } from './pageTouch'
import { PageScrollbar } from './PageScrollbar'
import { followNoteLink, installNotePage, notePictures, notePlace, readNotes, readNoteText, setNotePlace, setPageEdges, stepChapter, turnPage, useNotes, type OpenNote } from './noteStore'
import { watchSpeedReading } from './speedReadingWatch'

/** How long the page has stood still before the place is remembered. */
const PLACE_REST_MS = 250

// Notes are not searched on the phone yet: nothing is marked.
const NO_HIGHLIGHTS = createPreviewSearchHighlightRehypePlugin('', { caseSensitive: false, wholeWord: false })

/** Scrolls on by exactly what the screen shows; while that is still on its way, by one more from where it will end. */
function scrollOneScreen(scroller: HTMLElement, direction: 1 | -1): void {
  const under = activeSmoothScroll(scroller)?.targetScrollTopPx ?? Number.NaN
  scrollToNonQuantizedSmooth(scroller, (Number.isNaN(under) ? scroller.scrollTop : under) + direction * scroller.clientHeight)
}

/** `onTapMiddle` answers a tap in the middle of the text, or anywhere on it while speed reading; full screen, it shows and hides the dock. */
export default function MobileReader({ note, isShown, dock, onTapMiddle }: { note: OpenNote; isShown: boolean; dock: ReactNode; onTapMiddle?: () => void }) {
  const { font, paged: wantsPages, speedReading } = useNotes()
  const paged = wantsPages && !speedReading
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
    // Pages do not scroll: there the link's place is simply shown.
    if (anchorId !== null && line !== null) paneRef.current?.scrollToAnchor(anchorId, line, false, pagesRef.current !== null)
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
  const [shownPage] = useState(createShownPage)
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
  const landingRef = useRef<AbortController | null>(null)

  /** While the text is scrolled, whether there is more of it above and below, for the dock's buttons; its pages say so themselves (`onPage`). */
  const readEdges = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller || pagesRef.current || readNotes().open?.id !== note.id) return
    const isAtEdge = (direction: -1 | 1) => positionRef.current?.isAtDocumentEdge?.(direction) ?? true
    const below = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
    setPageEdges({ hasPrevious: scroller.scrollTop >= 1 || !isAtEdge(-1), hasNext: below >= 1 || !isAtEdge(1), from: null, to: null })
  }, [note.id])

  /** Puts the page at the note's place, or at another `place`, which is not remembered before the page rests there. Page by page, a page starts there, or `ends` there (`ReaderPages.settle`). */
  const land = useCallback((onLanded: () => void, { place = notePlace(note.id), ends = false }: PagePlace = {}) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    landingRef.current?.abort()
    const landing = new AbortController()
    landingRef.current = landing
    landedRef.current = false
    cancelSmoothScroll(scroller)
    const finish = () => {
      // The landing is on the line's block; the place may be some way into it.
      const distance = distanceToReaderPlace(scroller, place)
      if (distance !== null && Math.abs(distance) >= 1) scroller.scrollTop += distance
      landedRef.current = true
      pagesRef.current?.settle({ place, ends })
      startSpeedReadingRef.current?.()
      readEdges()
      onLanded()
    }
    const accepted = readNoteText().trim() !== '' && scrollToLineRef.current?.(place.line, {
      offsetPx: RESTORE_OFFSET_LINES * readPreviewLineHeightPx(scroller),
      whenReady: finish,
      signal: landing.signal,
    })
    if (!accepted) finish()
  }, [note.id, readEdges])
  useEffect(() => () => landingRef.current?.abort(), [])

  const rememberPlace = useCallback((scroller: HTMLElement) => {
    // Of a page kept behind the list the place was remembered as it was left.
    if (!landedRef.current || readNotes().open?.id !== note.id) return
    // A page is found again by where it starts.
    const page = shownPage.read()
    const place = page ? page.from ?? START_OF_NOTE : captureReaderPlace(scroller)
    if (place) setNotePlace(note.id, place)
  }, [note.id, shownPage])

  // What the dock's chapter steps ask of the page.
  useEffect(() => (isShown ? installNotePage({
    rememberPlace: () => { if (scrollerRef.current) rememberPlace(scrollerRef.current) },
    showsStartOf: (line) => {
      const scroller = scrollerRef.current
      const start = scroller?.querySelector(`[data-source-line="${line}"]`)
      return !!scroller && !!start && start.getBoundingClientRect().top >= scroller.getBoundingClientRect().top - 1
    },
    goToPlace: () => land(() => {}),
    turn: (direction) => {
      if (pagesRef.current) pagesRef.current.turn(direction)
      else if (scrollerRef.current && landedRef.current) scrollOneScreen(scrollerRef.current, direction)
    },
    changePace: (direction) => {
      if (direction === null) sessionRef.current?.endPaceChange()
      else sessionRef.current?.startPaceChange(direction)
    },
  }) : undefined), [land, rememberPlace, isShown])

  const { status, textKey } = note
  useLayoutEffect(() => {
    if (status !== 'ready') return
    const generation = gate.beginSettle()
    // A page cut from the text before this one says nothing about it.
    shownPage.show(null)
    land(() => gate.markRestoreApplied(generation))
  }, [gate, land, status, textKey, shownPage])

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
      rest = window.setTimeout(() => {
        rememberPlace(scroller)
        readEdges()
      }, PLACE_REST_MS)
    }
    const onHidden = () => { if (document.visibilityState === 'hidden') rememberPlace(scroller) }
    let width = scroller.clientWidth
    const observer = new ResizeObserver(() => {
      if (scroller.clientWidth === width) {
        if (landedRef.current) pagesRef.current?.refresh()
        readEdges()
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
  }, [rememberPlace, landAgain, readEdges])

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

  // Speed reading: the page glides at the reader's pace, as a connected
  // keyboard's keys and the fingers below have it. Ended before the pages
  // below are cut again.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || !speedReading) return undefined
    let removeKeys: (() => void) | null = null
    startSpeedReadingRef.current = () => {
      if (sessionRef.current) return
      const session = startSpeedReadingSession({ view: 'render', scroller, readWordsBelow: () => paneRef.current?.readWordsBelowView() ?? null }, { onLeave: () => {} })
      sessionRef.current = session
      if (session) removeKeys = installSpeedReadingKeys(session, 'render')
    }
    if (landedRef.current) startSpeedReadingRef.current()
    const stopWatching = watchSpeedReading(note.id, () => rememberPlace(scroller))
    return () => {
      stopWatching()
      removeKeys?.()
      startSpeedReadingRef.current = null
      rememberPlace(scroller)
      sessionRef.current?.end()
      sessionRef.current = null
    }
    // Another text is read by another session.
  }, [speedReading, textKey, rememberPlace, note.id])
  // A finger holds the gliding page, which it may move.
  useEffect(() => (speedReading && frameRef.current ? installFingerHold(frameRef.current, {
    hold: () => sessionRef.current?.hold(),
    release: () => sessionRef.current?.release(),
  }) : undefined), [speedReading])

  // Page by page: the page shown, and its bars.
  const { chapters } = note
  // The outline is of the text `textKey` names, its chapters with it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const outline = useMemo(() => (paged ? outlineOf(readNoteText(), chapters) : null), [paged, textKey, chapters])
  const outlineRef = useRef(outline)
  outlineRef.current = outline
  /** Shows the page that holds `at`: the one on screen, the one beside it, or else one that ends there. */
  const showSpot = useCallback((at: number) => {
    const text = outlineRef.current
    const readPage = () => { const page = shownPage.read(); return page && text && text.spanOf(page.from, page.to) }
    const holds = (page: OutlineSpan | null) => page !== null && at >= page.from && at < page.to
    const shown = readPage()
    if (!text || !shown) return
    // While another spot is still on its way, this one takes its place.
    if (landedRef.current) {
      if (holds(shown)) return
      const beside = at >= shown.to ? 1 : -1
      const away = beside === 1 ? at - shown.to : shown.from - at
      if (away < shown.to - shown.from && pagesRef.current?.turn(beside) && holds(readPage())) return
    }
    land(() => {}, { place: text.placeOf(at), ends: true })
  }, [land, shownPage])

  const isAtDocumentEdge = useCallback((direction: -1 | 1) => positionRef.current?.isAtDocumentEdge?.(direction) ?? true, [])
  // A finger scrolls the text; what still moves as the list takes its place stops where it was left.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || paged || !isShown) return undefined
    const stopTouch = installTouchScroll(scroller, { isAtDocumentEdge })
    readEdges()
    return () => {
      stopTouch()
      cancelSmoothScroll(scroller)
    }
  }, [paged, isShown, isAtDocumentEdge, readEdges])

  // Or turns its pages.
  const chapterLinesRef = useRef<ReadonlySet<number>>(new Set())
  chapterLinesRef.current = useMemo(() => new Set(chapters.map(({ line }) => line)), [chapters])
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const frame = frameRef.current
    if (!scroller || !frame || !paged) return undefined
    const pages = createReaderPages({
      scroller,
      isAtDocumentEdge,
      chapterLines: () => chapterLinesRef.current,
      readOffset: () => positionRef.current?.readContinuousScrollOffsetPx?.() ?? scroller.scrollTop,
      onPage: (edges) => {
        setPageEdges(edges)
        shownPage.show(edges)
      },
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
      shownPage.show(null)
    }
  }, [paged, shownPage, isAtDocumentEdge])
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
    <SidebarFrame
      panelMode={false}
      dock={dock}
      scrollbar={outline ? null : <PageScrollbar scrollerRef={scrollerRef} document={scrolledDocument} />}
      head={outline && <ReaderProgressBar part="book" outline={outline} shown={shownPage} onSpot={showSpot} />}
      foot={outline && <ReaderProgressBar part="chapter" outline={outline} shown={shownPage} onSpot={showSpot} />}
    >
      <div className={`mobile-reader${paged ? ' is-paged' : ''}`}>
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
        </div>
        {status === 'failed' ? <p className="mobile-reader-failed" role="alert">This could not be read.</p> : null}
      </div>
    </SidebarFrame>
  )
}
