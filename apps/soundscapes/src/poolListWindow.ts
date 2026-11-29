/**
 * Which entries of a list of EQUAL-PITCH entries are mounted: those that meet
 * the viewport, plus `overscan` entries either side, clamped to the list.
 * Every entry is the same height, so the list's whole height is a fact
 * (`count x pitch`) and the scroller's own scrollbar is exact with nothing
 * estimated; the window is pure arithmetic on `scrollTop`.
 *
 * `listTop` is where the list starts inside the scroller's content, `pitch`
 * an entry's height plus the gap to the next. Returns `last < first` for
 * nothing to mount.
 */
export function poolListWindow(scrollTop: number, viewport: number, listTop: number, pitch: number, count: number, overscan: number): { first: number; last: number } {
  if (count === 0 || pitch <= 0) return { first: 0, last: -1 }
  const top = scrollTop - listTop
  const first = Math.max(0, Math.floor(top / pitch) - overscan)
  const last = Math.min(count - 1, Math.ceil((top + viewport) / pitch) - 1 + overscan)
  return last < first ? { first: 0, last: -1 } : { first, last }
}
