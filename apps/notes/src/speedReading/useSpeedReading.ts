import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { EditorAdapter, EditorSelectionState } from '@thockdown/notes/editor/EditorContract'
import { startSpeedReadingSession, type SpeedReadingSession } from '@thockdown/notes/speedReading/speedReadingSession'
import { installSpeedReadingKeys } from '@thockdown/notes/speedReading/speedReadingKeys'

/**
 * A slot's speed reading MODE
 * (`packages/notes/speedReading/speedReadingSession.ts`, worked with the keys
 * of `speedReadingKeys.ts` beside it), published on its section handle so App's F9, the slot's toggle button and the escape menu
 * can switch it in whichever slot they speak for.
 *
 * The mode belongs to the slot, not to a view: switching modes keeps it and
 * reads on in the other one, and so does a different note arriving. A
 * SESSION is the mode running in one view over one note, so the session is
 * derived -- one runs exactly while the mode is on, the slot holds the
 * keyboard and the escape ring is not up over it, and it is replaced
 * whenever the view or the note changes.
 *
 * Wherever the edit view stops reading -- the mode switched off, or Escape
 * leaving for the render view -- the caret is left at the end of the last
 * chunk shown, on the last line of the editor's middle section, with no
 * animation: the reader is already looking at that place, and what was read
 * stays above it. Placing it before the render view opens is also what lets
 * the view switch carry the reading position across.
 */
export interface UseSpeedReadingOptions {
  isPreviewMode: boolean
  isSectionActive: boolean
  /** Something is drawn over this slot's note: the escape ring, a mode on it, or the visualizer scene. */
  isNoteCovered: boolean
  activeNoteId: string | null
  readDisplayedText: () => string
  latestEditorSelectionRef: MutableRefObject<EditorSelectionState>
  adapterRef: MutableRefObject<EditorAdapter | null>
  previewScrollRef: MutableRefObject<HTMLDivElement | null>
  /** The render pane's words below its bottom edge, for the time left. */
  readWordsBelowView: () => number | null
}

export function useSpeedReading({
  isPreviewMode,
  isSectionActive,
  isNoteCovered,
  activeNoteId,
  readDisplayedText,
  latestEditorSelectionRef,
  adapterRef,
  previewScrollRef,
  readWordsBelowView,
}: UseSpeedReadingOptions): { isSpeedReading: boolean; isReadingEditView: boolean; toggleSpeedReading: () => void } {
  const [isSpeedReading, setIsSpeedReading] = useState(false)
  const sessionRef = useRef<SpeedReadingSession | null>(null)
  const readTextRef = useRef(readDisplayedText)
  readTextRef.current = readDisplayedText
  const readWordsBelowRef = useRef(readWordsBelowView)
  readWordsBelowRef.current = readWordsBelowView

  const placeCaret = useCallback((offset: number) => {
    adapterRef.current?.applySnapshot({
      selection: { anchor: offset, focus: offset, start: offset, end: offset, isCollapsed: true },
      selectionScrollBehavior: 'bottom-caged-instant',
    })
  }, [adapterRef])

  const shouldRun = isSpeedReading && isSectionActive && !isNoteCovered && activeNoteId !== null

  useEffect(() => {
    if (!shouldRun) return
    const scroller = previewScrollRef.current
    if (isPreviewMode && !scroller) return
    const session = isPreviewMode && scroller
      ? startSpeedReadingSession({ view: 'render', scroller, readWordsBelow: () => readWordsBelowRef.current() }, { onLeave: () => {} })
      : startSpeedReadingSession(
        { view: 'edit', text: readTextRef.current(), from: latestEditorSelectionRef.current.start },
        { onLeave: placeCaret },
      )
    sessionRef.current = session
    const removeKeys = session ? installSpeedReadingKeys(session, isPreviewMode ? 'render' : 'edit') : null
    return () => {
      removeKeys?.()
      session?.end()
      sessionRef.current = null
    }
  }, [shouldRun, isPreviewMode, activeNoteId, previewScrollRef, latestEditorSelectionRef, placeCaret])

  const toggleSpeedReading = useCallback(() => {
    if (!activeNoteId) return
    if (isSpeedReading) {
      // The session hands its position over before it goes, so the caret
      // is placed while the overlay is still the thing on screen.
      sessionRef.current?.leave()
      sessionRef.current?.end()
      sessionRef.current = null
    }
    setIsSpeedReading((on) => !on)
  }, [activeNoteId, isSpeedReading])

  // While the edit view reads, the note under the reading row is hidden, so
  // the editor is made read-only rather than having the session guess which
  // keys could edit it: a paste, a cut or a list shortcut carries a modifier
  // and passes the session by.
  return { isSpeedReading, isReadingEditView: shouldRun && !isPreviewMode, toggleSpeedReading }
}
