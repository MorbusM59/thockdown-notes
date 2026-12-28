/**
 * Gives a song list its curtain: the one way every song list (the set list and
 * the pool list, on both apps) registers the curtain a long journey is cut
 * under (songListCurtain.ts draws the tile; @thockdown/interaction's
 * scrollCurtain.ts raises it).
 *
 * The list scrolls in the sidebar frame's content box (SidebarFrame.tsx), on
 * the desktop and the phone alike: `scrollerRef` is that box, the curtain is
 * drawn in its parent (which does not scroll), and what the band clips away
 * is the box's child holding the list. `readRows` is read when a journey
 * begins, so it always measures the rows as they are drawn then.
 *
 * The tile is drawn ahead, when the browser is idle, so a journey starts
 * without drawing it: after the list mounts, whenever `prewarmKey` changes
 * (what the list holds, or how its rows measure), when a section or divider
 * folds open or shut (which changes which kinds of row are drawn), and when
 * the pane changes width. Each is only a request; nothing is drawn unless the
 * tile it would draw differs from the one cached.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { prewarmScrollCurtain, registerScrollCurtain, type CurtainSurface } from '@thockdown/interaction/scrollCurtain'
import { songListCurtainSource, type SongListCurtainRows } from './songListCurtain'

export function useSongListCurtain(
  scrollerRef: RefObject<HTMLElement | null>,
  listRef: RefObject<HTMLElement | null>,
  readRows: () => SongListCurtainRows | null,
  prewarmKey: string,
): void {
  // Read through a ref, so a new `readRows` each render neither re-registers
  // the curtain nor throws its prewarmed tile away.
  const readRowsRef = useRef(readRows)
  readRowsRef.current = readRows
  const prewarmRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const scroller = scrollerRef.current
    const host = scroller?.parentElement
    if (!scroller || !host) return undefined
    const surface: CurtainSurface = {
      host,
      isPrewarmedOnChange: true,
      readTextLayer: () => {
        const list = listRef.current
        if (!list) return null
        let layer: HTMLElement | null = list
        while (layer && layer.parentElement !== scroller) layer = layer.parentElement
        return layer
      },
      readTile: (widthPx) => {
        const rows = readRowsRef.current()
        return rows ? songListCurtainSource(rows, host, widthPx) : null
      },
    }
    const unregister = registerScrollCurtain(scroller, surface)
    let cancelPrewarm = () => {}
    const prewarm = () => {
      cancelPrewarm()
      cancelPrewarm = prewarmScrollCurtain(scroller, surface)
    }
    prewarmRef.current = prewarm
    prewarm()
    // A fold opening or shutting (`toggle` does not bubble, so it is caught
    // on the way down), or the pane's width changing.
    const list = listRef.current
    list?.addEventListener('toggle', prewarm, true)
    let widthPx = host.clientWidth
    const observer = new ResizeObserver(() => {
      if (host.clientWidth === widthPx) return
      widthPx = host.clientWidth
      prewarm()
    })
    observer.observe(host)
    return () => {
      prewarmRef.current = null
      observer.disconnect()
      list?.removeEventListener('toggle', prewarm, true)
      cancelPrewarm()
      unregister()
    }
  }, [scrollerRef, listRef])

  useEffect(() => { prewarmRef.current?.() }, [prewarmKey])
}
