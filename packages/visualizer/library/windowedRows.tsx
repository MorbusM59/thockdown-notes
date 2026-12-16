/**
 * Rows of ONE fixed height, mounted only near the viewport, on a fixed set of
 * reused elements: the Songs panel's song cards (MusicLibraryPanel.tsx).
 *
 * Every card in a list has the same height whatever it says, so where each
 * one stands is known before any is drawn: row `i` of a run starts at
 * `i x pitch` from the run's top, the pitch being a card's height plus the
 * gap between cards, measured once off a hidden probe card. A run of cards is
 * then a box of its full height holding only the cards that meet the
 * viewport, plus `ROW_OVERSCAN` either side.
 *
 * The cards are keyed by SLOT, `index % slots`, and the window is always
 * `slots` long (poolListSlotWindow, as the pool list's), so a card scrolling
 * in takes over the element of the card scrolling out: React rewrites its
 * text and its `top`, and nothing is unmounted, mounted or moved. The
 * children stay in slot order for the same reason; the cards are placed
 * absolutely, so their order in the DOM says nothing.
 *
 * One DRIVER per list (`useRowWindowDriver`) follows the scroller and tells
 * every run to re-window: on the scroll event (what the browser scrolls
 * itself), synchronously on every engine write (scrollWrites.ts, so a fling
 * or a journey never shows a card that is not mounted yet), and whenever the
 * scroller or the list changes size -- the list's height changes on every
 * frame of a fold's animation, which is also when runs move without a scroll.
 */
import { useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { poolListSlotWindow } from './poolListWindow'
import { EMPTY_RANGE, ROW_OVERSCAN, RowWindowContext, rowsInBand, rowSlots, type Band, type Range, type RowWindowDriver } from './rowWindow'

/** Hands a list's driver to its runs. */
export function RowWindowProvider({ driver, children }: { driver: RowWindowDriver; children: ReactNode }) {
  return <RowWindowContext.Provider value={driver}>{children}</RowWindowContext.Provider>
}

/**
 * A run of `count` cards of the list's one height, drawn by `renderRow`. Its
 * box is the run's full height; only the cards near the viewport exist.
 */
export function WindowedRows({ count, renderRow }: { count: number; renderRow: (index: number) => ReactNode }) {
  const driver = useContext(RowWindowContext)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState<Range>(EMPTY_RANGE)
  const rangeRef = useRef(range)
  const slotsRef = useRef(0)
  const pitch = driver?.pitch ?? 0

  const update = useCallback((band: Band, renderSynchronously: boolean) => {
    const box = boxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    slotsRef.current = rowSlots(band.height, pitch, ROW_OVERSCAN)
    const next = poolListSlotWindow(rowsInBand(rect.top, rect.height, count, pitch, band, ROW_OVERSCAN), count, slotsRef.current)
    const current = rangeRef.current
    if (current.first === next.first && current.last === next.last) return
    rangeRef.current = next
    if (renderSynchronously) flushSync(() => setRange(next))
    else setRange(next)
  }, [count, pitch])

  useLayoutEffect(() => {
    if (!driver) return undefined
    const band = driver.band()
    if (band) update(band, false)
    const unregister = driver.register(update)
    // This run's own box getting one (its fold opening) or changing size.
    const box = boxRef.current
    const observer = new ResizeObserver(() => {
      const current = driver.band()
      if (current) update(current, false)
    })
    if (box) observer.observe(box)
    return () => {
      unregister()
      observer.disconnect()
    }
  }, [driver, update])

  const slots = Math.max(1, slotsRef.current)
  const cards: Array<ReactNode> = []
  for (let index = range.first; index <= range.last && index < count; index += 1) {
    const slot = index % slots
    while (cards.length <= slot) cards.push(null)
    cards[slot] = (
      <div key={slot} className="windowed-row" style={{ top: index * pitch }} data-row-index={index} data-last-row={index === count - 1 ? '' : undefined}>
        {renderRow(index)}
      </div>
    )
  }
  const height = pitch > 0 && count > 0 ? (count * pitch) - (driver?.gap ?? 0) : 0
  return <div ref={boxRef} className="windowed-rows" style={{ height }}>{cards}</div>
}
