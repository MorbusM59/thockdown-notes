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
import { captureReaderPlace, distanceToReaderPlace, RESTORE_OFFSET_LINES } from '@thockdown/notes/reader/readerPlace'
import { readReaderBridgeStyle, prewarmScrollBridge, registerScrollBridge, type ScrollBridgeSurface } from '@thockdown/notes/reader/scrollBridge'
import { useReaderPane, type PreviewScrollToSourceLineFn, type ReaderPane } from '@thockdown/notes/reader/useReaderPane'
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import '@thockdown/notes/reader/reader.css'
import '@thockdown/notes/reader/readerFonts.css'
import { PageScrollbar } from './PageScrollbar'
import { followNoteLink, installReaderPage, notePictures, notePlace, readNoteText, setNotePlace, useNotes, type OpenNote } from './noteStore'

/** How long the page has stood still before the place is remembered. */
const PLACE_REST_MS = 250

// Notes are not searched on the phone yet: nothing is marked.
const NO_HIGHLIGHTS = createPreviewSearchHighlightRehypePlugin('', { caseSensitive: false, wholeWord: false })

export default function MobileReader({ note, dock }: { note: OpenNote; dock: ReactNode }) {
  const { font } = useNotes()
  const frameRef = useRef<HTMLDivElement | null>(null)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const textureRef = useRef<HTMLDivElement | null>(null)
  const positionRef = useRef<DocumentPosition | null>(null)
  const scrollToLineRef = useRef<PreviewScrollToSourceLineFn | null>(null)
  const paneRef = useRef<ReaderPane | null>(null)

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
    onPreviewCommitted: gate.notifyCommit,
    isPreviewSettleHolding: gate.isHolding,
  })
  paneRef.current = pane

  // ---- Where the reader is ----

  /** Whether the page shows the text at the reader's place, so that where it stands says where they are. */
  const landedRef = useRef(false)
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
      if (scroller.clientWidth === width) return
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
    const stopTouch = installTouchScroll(scroller, { isAtDocumentEdge: (direction) => positionRef.current?.isAtDocumentEdge?.(direction) ?? true })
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
      stopTouch()
    }
  }, [])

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
      <div className="mobile-reader">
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
        {status === 'failed' ? <p className="mobile-reader-failed" role="alert">This note could not be read. Its file may have been moved or deleted.</p> : null}
      </div>
    </SidebarFrame>
  )
}
