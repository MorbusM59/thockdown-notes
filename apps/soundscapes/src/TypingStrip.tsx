/**
 * THE TYPING STRIP: a few rows of the Editor's grid to try the thumb keyboard
 * on, for a page of settings that takes the note's place. It stands in the
 * dock right above the keyboard, so the page scrolls and the strip does not.
 * It starts empty each time and what is typed is kept nowhere.
 *
 * The editor in it is a chunk of its own (TypingStripText.tsx); its place is
 * held meanwhile.
 */
import { lazy, Suspense } from 'react'
import { useNotes } from './noteStore'

const TypingStripText = lazy(() => import('./TypingStripText'))

/** As many whole rows as fit this height, from one to three: the page above needs the room. */
const MOST_PX = 100
const MOST_ROWS = 3
/** The editor's grid begins half a row down, which leaves a half row at the top and one at the foot. */
const HALF_ROWS = 1

export function TypingStrip() {
  const { editorFont } = useNotes()
  const rowPx = Math.round(editorFont.sizePx * editorFont.lineHeight)
  const rows = Math.min(MOST_ROWS, Math.max(1, Math.floor(MOST_PX / rowPx) - HALF_ROWS))
  return (
    <div className="mobile-typing-strip" style={{ height: (rows + HALF_ROWS) * rowPx }}>
      <Suspense fallback={null}><TypingStripText font={editorFont} /></Suspense>
    </div>
  )
}
