/**
 * Speed reading a few words at a time: one row across the middle of the page,
 * in the page's own font, with the page itself put out of sight
 * (MobileReader.tsx). The words are the running session's
 * (packages/notes/speedReading/speedReadingStore.ts), read here so that only
 * this row is drawn anew for them.
 */
import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import type { ReaderFont } from '@thockdown/notes/reader/readerFont'
import { getSpeedReadingDisplay, subscribeSpeedReadingDisplay } from '@thockdown/notes/speedReading/speedReadingStore'

export function SpeedReadingRow({ pageRef, font }: { pageRef: RefObject<HTMLElement | null>; font: ReaderFont }) {
  const text = useSyncExternalStore(subscribeSpeedReadingDisplay, () => getSpeedReadingDisplay()?.row?.text ?? '')
  const rowRef = useRef<HTMLDivElement | null>(null)
  const textRef = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    if (!pageRef.current || !rowRef.current) return
    const { fontFamily, fontSize, fontWeight, fontSynthesis, letterSpacing } = getComputedStyle(pageRef.current)
    Object.assign(rowRef.current.style, { fontFamily, fontSize, fontWeight, fontSynthesis, letterSpacing })
  }, [pageRef, font])
  // Words are counted into the row by their letters, and a few are wider than their letters say.
  useLayoutEffect(() => {
    const [row, words] = [rowRef.current, textRef.current]
    if (!row || !words) return
    words.style.scale = ''
    const { paddingLeft, paddingRight } = getComputedStyle(row)
    const room = row.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
    if (words.offsetWidth > room) words.style.scale = String(room / words.offsetWidth)
  }, [text, font])
  return (
    <div className="mobile-speed-reading" aria-live="polite">
      <div ref={rowRef} className="mobile-speed-reading-row"><span ref={textRef}>{text}</span></div>
    </div>
  )
}
