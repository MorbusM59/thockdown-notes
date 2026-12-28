/**
 * THE EDITOR ON THE PHONE: the open note in the desktop's own editor
 * (packages/notes/editor/CM6Editor.tsx), in the frame every tab is drawn in.
 * A finger moves its text a row at a time and a tap places the caret, both the
 * editor's own; its scrollbar takes the frame's column.
 *
 * The other half of MobileReader.tsx: it opens at the place the Reader left
 * and leaves its own for the Reader (`notePlace`), so switching between the
 * two tabs stays at the text. The place is the reader's until they move the
 * text here, so that looking in does not wear it away.
 *
 * The editor is no text field here (`EditorHost.input`): Android's keyboard
 * never opens over it. It is typed into by a connected keyboard, which is the
 * text's while this tab shows; what is typed goes to the store (`editNote`),
 * which saves it.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { CM6Editor } from '@thockdown/notes/editor/CM6Editor'
import type { EditorAdapter, EditorBindings } from '@thockdown/notes/editor/EditorContract'
import type { EditorHost } from '@thockdown/notes/editor/editorHost'
import { createEditingRules } from '@thockdown/notes/editor/editingRules'
import { pressKey } from '@thockdown/notes/editor/keyInput'
import { createUndoHistoryScope } from '@thockdown/notes/editor/UndoHistoryScope'
import { isTextEntryElement } from '@thockdown/interaction/focusOwnership'
import { resolveEditorFontFamily, resolveEditorRuntimeMetrics } from '@thockdown/notes/editor/EditorTypography'
import { offsetOfPlace, placeOfOffset } from '@thockdown/notes/reader/readerPlace'
import '@thockdown/notes/editor/editor.css'
import { takeComposedCharacters } from './composedCharacters'
import { editorChanged, installEditorText } from './editorActions'
import { editNote, installNotePage, noteCaret, notePlace, readNotes, readNoteText, setNoteCaret, setNotePlace, settleEdits, useNotes, type OpenNote } from './noteStore'

/** How long the text has stood still before the place is remembered, as in the Reader. */
const PLACE_REST_MS = 250

const HOST: EditorHost = { input: 'keys' }

/** Outlives the tab: a look at the Reader takes no undo away. */
const UNDO_HISTORY = createUndoHistoryScope()

// The headings Ctrl+T makes, as deep as the desktop's before it has seen one.
const RULES = createEditingRules({ isEditable: () => true, inlineCache: () => null, lastHeadingLevel: () => 1 })

/** The family once its face is there to be measured; the grid's boxes are cut to its letters. */
function useLoadedFont(family: string): string | null {
  const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const done = () => { if (current) setLoaded(family) }
    document.fonts.load(`400 16px ${family}`).then(done, done)
    return () => { current = false }
  }, [family])
  return loaded
}

export default function MobileEditor({ note, dock, caretSizeDeviationPx }: { note: OpenNote; dock: ReactNode; caretSizeDeviationPx: number }) {
  const { editorFont } = useNotes()
  const { id, status, fileKey } = note
  const { style, sizePx, lineHeight, boxPaddingPx } = editorFont
  const family = resolveEditorFontFamily(style)
  const loadedFont = useLoadedFont(family)
  const metrics = useMemo(
    () => resolveEditorRuntimeMetrics(style, sizePx, lineHeight, boxPaddingPx),
    // Not read here: a face that has loaded changes what the same settings measure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [style, sizePx, lineHeight, boxPaddingPx, loadedFont],
  )
  const fontReady = loadedFont !== null
  const paneRef = useRef<HTMLDivElement | null>(null)
  const adapterRef = useRef<EditorAdapter | null>(null)
  const [scrollbarHost, setScrollbarHost] = useState<HTMLDivElement | null>(null)

  /** Where in the text the last landing came to stand; null while the text is not shown at the place. */
  const landedAtRef = useRef<number | null>(null)
  const restRef = useRef(0)
  /** Whether the caret is where the reader put it, rather than where a landing did. */
  const caretPlacedRef = useRef(false)

  const land = useCallback(() => {
    const adapter = adapterRef.current
    if (!adapter) return
    const offset = offsetOfPlace(readNoteText(), notePlace(id))
    if (landedAtRef.current === null) adapter.applySnapshot({ viewportLines: { topBoundaryLines: 0, bottomBoundaryLines: 0, scrollTopLines: 0 } })
    caretPlacedRef.current = noteCaret(id) !== null
    if (!caretPlacedRef.current) adapter.applySnapshot({ selection: { anchor: offset, focus: offset, start: offset, end: offset, isCollapsed: true }, selectionScrollBehavior: 'preserve-scroll' })
    adapter.landOnPlaceOffset(offset)
    landedAtRef.current = adapter.readPlaceOffset()
    // With the text came its undo history.
    editorChanged()
  }, [id])

  const rememberPlace = useCallback(() => {
    window.clearTimeout(restRef.current)
    // A note that was closed took its text with it, and its place was remembered then (noteStore.ts).
    if (readNotes().open?.id !== id) return
    const offset = landedAtRef.current === null ? null : adapterRef.current?.readPlaceOffset() ?? null
    if (offset === null || offset === landedAtRef.current) return
    landedAtRef.current = offset
    setNotePlace(id, placeOfOffset(readNoteText(), offset))
  }, [id])

  const bindings = useMemo<EditorBindings>(() => ({
    onSelectionChange: ({ source, selection }) => {
      editorChanged({ text: readNoteText(), selection, change: null })
      if (source !== 'user-input') return
      caretPlacedRef.current = true
      setNoteCaret(id, selection)
    },
    ...RULES,
    onTextChange: ({ source, text, previousText, selection, edits }) => {
      if (source !== 'initial-load') {
        editNote(text)
        caretPlacedRef.current = true
        // Where the text stands is the reader's doing now, wherever the landing was.
        landedAtRef.current = -1
      }
      // The caret moves along with a text that changes under it.
      if (caretPlacedRef.current) setNoteCaret(id, selection)
      editorChanged({ text, selection, change: edits?.length === 1 ? { previousText, edit: edits[0] } : null })
    },
    onViewportChange: () => {
      window.clearTimeout(restRef.current)
      restRef.current = window.setTimeout(rememberPlace, PLACE_REST_MS)
    },
  }), [id, rememberPlace])

  const readTextElement = () => paneRef.current?.querySelector<HTMLElement>('.editor-text') ?? null
  /** A connected keyboard is the text's as soon as it shows. */
  const takeKeyboard = useCallback(() => readTextElement()?.focus({ preventScroll: true }), [])

  // And stays the text's: a button of the dock that was tapped gives it back.
  useEffect(() => {
    let frame = 0
    const onFocusMoved = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!isTextEntryElement(document.activeElement) && document.activeElement !== readTextElement()) takeKeyboard()
      })
    }
    document.addEventListener('focusin', onFocusMoved)
    document.addEventListener('focusout', onFocusMoved)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', onFocusMoved)
      document.removeEventListener('focusout', onFocusMoved)
    }
  }, [takeKeyboard])

  useEffect(() => takeComposedCharacters((characters) => {
    const text = readTextElement()
    if (text && document.activeElement === text) for (const character of characters) pressKey(text, character)
  }), [])

  // What the dock's editing buttons work on.
  useEffect(() => installEditorText(() => {
    const adapter = adapterRef.current
    const element = readTextElement()
    return adapter && element ? { adapter, element } : null
  }), [])

  // An editor built anew under this page (React's strict mode does) stands at the top.
  const [rebuilds, setRebuilds] = useState(0)
  const onEditorReady = useCallback(() => {
    if (landedAtRef.current === null) return
    landedAtRef.current = null
    setRebuilds((count) => count + 1)
  }, [])

  // At the place once there is text to stand in, and again for another text or
  // another font.
  useEffect(() => {
    if (status === 'ready' && fontReady) land()
  }, [land, status, fileKey, metrics, fontReady, rebuilds])

  useLayoutEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') rememberPlace() }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      // Leaving the note or the tab: the Reader is to find the text as it is
      // now, which still stands where it was.
      settleEdits()
      rememberPlace()
    }
  }, [rememberPlace])

  // What the dock's chapter steps ask of the page.
  useEffect(() => installNotePage({
    rememberPlace,
    showsStartOf: (line) => {
      const adapter = adapterRef.current
      const top = adapter?.resolveHeightForSourceLine(line) ?? null
      return top !== null && top >= (adapter?.getSnapshot()?.viewport.scrollTopPx ?? 0) - 1
    },
    goToPlace: land,
  }), [land, rememberPlace])

  return (
    <SidebarFrame panelMode={false} dock={dock} scrollbar={<div ref={setScrollbarHost} className="mobile-editor-scrollbar" />}>
      <div className="mobile-reader">
        <div ref={paneRef} className="edit-container">
          <div className="markdown-editor-texture" />
          {status === 'ready' ? (
            <CM6Editor
              host={HOST}
              bindings={bindings}
              adapterRef={adapterRef}
              onTextShown={takeKeyboard}
              onSurfaceReady={onEditorReady}
              isSectionActive
              noteId={id}
              readText={readNoteText}
              textKey={fileKey}
              undoHistory={UNDO_HISTORY}
              readInitialSelection={() => noteCaret(id)}
              scrollbarHost={scrollbarHost}
              fontFamily={family}
              fontSizePx={metrics.fontSizePx}
              lineHeightPx={metrics.lineHeightPx}
              glyphWidthPx={metrics.glyphWidthPx}
              cellWidthPx={metrics.cellWidthPx}
              fontReady={fontReady}
              caretSizeDeviationPx={caretSizeDeviationPx}
            />
          ) : null}
        </div>
        {status === 'failed' ? <p className="mobile-reader-failed" role="alert">This note could not be read. Its file may have been moved or deleted.</p> : null}
      </div>
    </SidebarFrame>
  )
}
