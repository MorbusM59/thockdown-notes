/**
 * Where the scroll engines write `scrollTop`, and who hears it at once.
 *
 * A windowed list (packages/visualizer/library/PoolSongList.tsx) mounts only
 * the rows on screen, so it has to know where the scroller is in the same
 * frame the scroller got there. The `scroll` event cannot tell it: a write
 * made in a frame callback is reported in the NEXT frame's scroll steps, and
 * React renders from that event later still, so a list following the event
 * draws the viewport a frame or two late. At reading speed the overscan hides
 * that; a journey crosses a viewport per frame, and the rows arrive blank.
 *
 * So every engine that moves a scroller frame by frame writes through
 * `writeScrollTop`, and a list that must keep up subscribes here and renders
 * synchronously inside the engine's own frame. A scroll the browser makes
 * itself (a finger's pan, the native scrollbar) still arrives only as the
 * event, which such a list keeps listening to as well.
 */

type ScrollWriteListener = () => void

const listeners = new WeakMap<HTMLElement, Set<ScrollWriteListener>>()

/** Writes `scrollTop`, then tells the scroller's listeners, in that order and in the same call. */
export function writeScrollTop(scroller: HTMLElement, scrollTopPx: number): void {
  scroller.scrollTop = scrollTopPx
  const subscribed = listeners.get(scroller)
  if (!subscribed) return
  for (const listener of subscribed) listener()
}

/** Calls `listener` after every engine write to `scroller`. Returns a function that unsubscribes it. */
export function subscribeScrollWrites(scroller: HTMLElement, listener: ScrollWriteListener): () => void {
  let subscribed = listeners.get(scroller)
  if (!subscribed) {
    subscribed = new Set()
    listeners.set(scroller, subscribed)
  }
  subscribed.add(listener)
  return () => {
    subscribed.delete(listener)
  }
}
