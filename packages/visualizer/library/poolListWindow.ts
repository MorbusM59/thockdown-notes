/**
 * Which entries of a list of entries of KNOWN heights are mounted: those that
 * meet the viewport, plus `overscan` entries either side, clamped to the list.
 * The heights are known before anything is drawn (each entry is one of a few
 * kinds of a measured height, poolListGroups.ts), so the list's whole height
 * is a fact and the scroller's own scrollbar is exact with nothing estimated;
 * the window is a binary search on `scrollTop`.
 *
 * `offsets` has one more element than there are entries: entry `i` occupies
 * `offsets[i]..offsets[i + 1]` from the list's top, the last element being
 * the list's height. `top` is the viewport's top measured from the list's top.
 * Returns `last < first` for nothing to mount.
 */
export function poolListWindow(offsets: ArrayLike<number>, top: number, viewport: number, overscan: number): { first: number; last: number } {
  const count = offsets.length - 1
  if (count <= 0 || offsets[count] <= 0) return { first: 0, last: -1 }
  const firstVisible = Math.max(0, firstAbove(offsets, top) - 1)
  const lastVisible = firstAtOrAbove(offsets, top + viewport) - 1
  const first = Math.max(0, firstVisible - overscan)
  const last = Math.min(count - 1, lastVisible + overscan)
  return firstVisible > count - 1 || last < first ? { first: 0, last: -1 } : { first, last }
}

/** The index of the entry whose span holds `y` (clamped to the list). */
export function poolListEntryAt(offsets: ArrayLike<number>, y: number): number {
  const count = offsets.length - 1
  return Math.min(count - 1, Math.max(0, firstAbove(offsets, y) - 1))
}

/** The first index whose offset is greater than `y`, or `offsets.length`. */
function firstAbove(offsets: ArrayLike<number>, y: number): number {
  let low = 0
  let high = offsets.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (offsets[mid] > y) high = mid
    else low = mid + 1
  }
  return low
}

/** The first index whose offset is at least `y`, or `offsets.length`. */
function firstAtOrAbove(offsets: ArrayLike<number>, y: number): number {
  let low = 0
  let high = offsets.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (offsets[mid] >= y) high = mid
    else low = mid + 1
  }
  return low
}

/**
 * A window of exactly `slots` entries (fewer only when the list is shorter)
 * that holds `window`. Mounted entries are keyed by `index % slots`
 * (PoolSongList.tsx), so when a window of constant length slides by one, the
 * entry entering takes the key of the one leaving: React rewrites that
 * element's text and position instead of unmounting one subtree and building
 * another, and an entry scrolling in costs a few text nodes.
 */
export function poolListSlotWindow(window: { first: number; last: number }, count: number, slots: number): { first: number; last: number } {
  if (window.last < window.first || count <= 0) return window
  const length = Math.min(count, Math.max(slots, window.last - window.first + 1))
  const first = Math.max(0, Math.min(window.first, count - length))
  return { first, last: first + length - 1 }
}
