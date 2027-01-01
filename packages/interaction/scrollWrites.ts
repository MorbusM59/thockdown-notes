/**
 * Where the scroll engines write `scrollTop`, and who follows a scroller.
 *
 * A windowed list (packages/visualizer/library/PoolSongList.tsx,
 * windowedRows.tsx) mounts only the rows on screen, so it has to know where
 * the scroller is in the same frame the scroller got there. The `scroll`
 * event cannot tell it: a write made in a frame callback is reported in the
 * NEXT frame's scroll steps, and React renders from that event later still,
 * so a list following the event draws the viewport a frame or two late. At
 * reading speed the overscan hides that; a journey crosses a viewport per
 * frame, and the rows arrive blank.
 *
 * So every engine that moves a scroller frame by frame writes through
 * `writeScrollTop`, and whatever must keep up FOLLOWS the scroller here
 * (`followScroll`), hearing each engine write at once and a scroll the
 * browser makes itself (the native scrollbar, scroll anchoring, a plain
 * `scrollTop` assignment) through the event.
 *
 * **A frame reads, then writes, once.** Reading layout after a write forces
 * the browser to lay out there and then, and to do it again for the frame:
 * one list re-windowing and then a second follower measuring, or a scrollbar
 * painting its thumb in the scroll event and a list measuring after it, made
 * the forced passes cost more than the frame's own. So an engine write is
 * heard in two phases: every follower READS (`onEngineWrite`, layout is
 * clean, the setter having just laid out) and hands back its writes, then
 * the writes run, all of them, in order. And the `scroll` event that a write
 * causes is not news -- the followers heard the write already -- so it is
 * swallowed rather than measured again with the writes made since. A native
 * scroll arriving in the same frame as an engine write is swallowed with it;
 * the only native scroll a page with an engine makes on its own is anchoring
 * after a size change, which a follower watching sizes hears anyway.
 */

/** The writes a follower makes after every follower has read. */
export type ScrollFollowWrites = () => void

export interface ScrollFollower {
  /**
   * An engine moved the scroller to `scrollTopPx` (where it landed, clamped).
   * Read only: return the writes, which run after every follower has read.
   */
  onEngineWrite: (scrollTopPx: number) => ScrollFollowWrites | void
  /** The browser moved the scroller, seen in the `scroll` event: read and write as needed. */
  onNativeScroll: () => void
}

interface Followed {
  followers: Set<ScrollFollower>
  /** An engine write moved the scroller since the last `scroll` event, which therefore only reports it. */
  engineMovedSinceEvent: boolean
  onScroll: () => void
}

const followed = new WeakMap<HTMLElement, Followed>()

/** Writes `scrollTop`, then has the scroller's followers read and then write, in that order and in the same call. */
export function writeScrollTop(scroller: HTMLElement, scrollTopPx: number): void {
  const state = followed.get(scroller)
  if (!state) {
    scroller.scrollTop = scrollTopPx
    return
  }
  // The setter lays out whatever is dirty either way; reading first only
  // moves that before it, and reading after it is free.
  const before = scroller.scrollTop
  scroller.scrollTop = scrollTopPx
  const landed = scroller.scrollTop
  if (landed === before) return
  state.engineMovedSinceEvent = true
  const writes: ScrollFollowWrites[] = []
  for (const follower of state.followers) {
    const write = follower.onEngineWrite(landed)
    if (write) writes.push(write)
  }
  for (const write of writes) write()
}

const scrollSpaces = new WeakMap<HTMLElement, number>()

/**
 * A number that changes whenever the owner of `scroller`'s content has
 * changed what a `scrollTop` in it MEANS (`scrollSpaceChanged`). An engine
 * that keeps its position to itself rather than read it back on every frame
 * reads it again when this has moved on.
 */
export function scrollSpaceOf(scroller: HTMLElement): number {
  return scrollSpaces.get(scroller) ?? 0
}

/**
 * The content of `scroller` was exchanged under the reader: the reader's
 * window (packages/notes/reader/usePreviewWindow.tsx) mounted or dropped
 * blocks and moved `scrollTop` to keep the same text in view. A finger
 * following its own idea of the position would put the reader back to where
 * the old content was.
 */
export function scrollSpaceChanged(scroller: HTMLElement): void {
  scrollSpaces.set(scroller, scrollSpaceOf(scroller) + 1)
}

/** Follows `scroller` (see the module comment). Returns a function that stops. */
export function followScroll(scroller: HTMLElement, follower: ScrollFollower): () => void {
  let state = followed.get(scroller)
  if (!state) {
    const created: Followed = {
      followers: new Set(),
      engineMovedSinceEvent: false,
      onScroll: () => {
        if (created.engineMovedSinceEvent) {
          created.engineMovedSinceEvent = false
          return
        }
        for (const each of created.followers) each.onNativeScroll()
      },
    }
    state = created
    followed.set(scroller, state)
    scroller.addEventListener('scroll', state.onScroll, { passive: true })
  }
  const current = state
  current.followers.add(follower)
  return () => {
    current.followers.delete(follower)
    if (current.followers.size > 0) return
    scroller.removeEventListener('scroll', current.onScroll)
    followed.delete(scroller)
  }
}
