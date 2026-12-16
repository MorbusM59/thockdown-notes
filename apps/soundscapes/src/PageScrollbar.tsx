/**
 * The page's scrollbar. A finger also scrolls the page anywhere it is not
 * given to a control (touchScroll.ts); this bar is the way to travel far:
 * drag the thumb, or tap the track to travel there. A mouse wheel still
 * scrolls.
 *
 * It is the desktop's scrollbar -- its track and thumb (the thumb padded
 * inside the track) and the shared thumb arithmetic in scrollTrackGeometry.ts
 * -- driven by pointer events so a finger works the same as a mouse. Being
 * the page's only scroll, it is worked from its WHOLE COLUMN, not the thin
 * track drawn in the middle of it: a press level with the thumb grabs it,
 * anywhere else travels there, so a finger does not have to land on a few
 * pixels to scroll.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { scrollThumbFor, scrollTopForThumb } from '@thockdown/interaction/scrollTrackGeometry'
import { isFoldMovingWithin, subscribeFoldSettled } from '@thockdown/interaction/foldMotion'
import { scrollToNonQuantizedSmooth } from '@thockdown/interaction/NonQuantizedSmoothScroll'
import { cancelSmoothScroll } from '@thockdown/interaction/smoothScrollRegistry'
import { createThumbRubberBand } from '@thockdown/interaction/scrollThumbRubberBand'
import { subscribeBridgedJourneys } from '@thockdown/interaction/journeyAnnouncements'
import { followScroll } from '@thockdown/interaction/scrollWrites'

export function PageScrollbar({ scrollerRef }: { scrollerRef: RefObject<HTMLElement | null> }) {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const thumbRef = useRef<HTMLDivElement | null>(null)
  const thumbHeightRef = useRef(0)
  const dragRef = useRef<{ pointerId: number; pointerY: number; thumbTop: number } | null>(null)
  const [active, setActive] = useState(false)
  const [dragging, setDragging] = useState(false)

  // The thumb's position is written to the DOM directly: a scroll event per
  // frame through React state would re-render the page every frame.
  const paint = useCallback((topPx: number, heightPx: number) => {
    const thumb = thumbRef.current
    if (!thumb) return
    thumb.style.top = `${topPx}px`
    thumb.style.height = `${Math.max(0, heightPx)}px`
  }, [])
  // A bridged journey (a track tap far away, or a list travelling to a song)
  // stretches the thumb across it, as the desktop's scrollbars do
  // (scrollThumbRubberBand.ts). Made once; it hands the thumb back to `sync`
  // through a ref, since `sync` asks whether it is running.
  const syncRef = useRef<(force?: boolean) => void>(() => {})
  const [rubberBand] = useState(() => createThumbRubberBand({
    scroller: () => scrollerRef.current,
    thumbHeightPx: () => thumbHeightRef.current,
    paint,
    onSettled: () => syncRef.current(true),
  }))
  useEffect(() => rubberBand.stop, [rubberBand])

  /**
   * Reads where the thumb belongs and hands back the writes that put it
   * there, or null when it is not this bar's to draw now. Read and written
   * apart, so an engine's scroll is read by every follower before anything
   * is written (scrollWrites.ts).
   */
  const readThumb = useCallback((force = false): (() => void) | null => {
    const scroller = scrollerRef.current
    const track = trackRef.current
    const thumb = thumbRef.current
    if (!scroller || !track || !thumb) return null
    // The band owns the thumb while a journey is mid-cut: the real scroll
    // position then says nothing anybody wants drawn.
    if (rubberBand.isRunning() && !force) return null
    // A fold animating inside the page: the thumb is drawn once, in the frame
    // it settles (foldMotion.ts), not for every height on the way.
    if (isFoldMovingWithin(scroller)) return null
    const next = scrollThumbFor(scroller, track.clientHeight, thumb.offsetWidth)
    return () => {
      thumbHeightRef.current = next.height
      thumb.style.top = `${next.top}px`
      thumb.style.height = `${next.height}px`
      setActive(next.active)
    }
  }, [scrollerRef, rubberBand])
  const sync = useCallback((force = false) => { readThumb(force)?.() }, [readThumb])
  syncRef.current = sync

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    const onScroll = () => sync()
    sync()
    // An engine's scroll is drawn in its own frame, after every follower has
    // read; the scroll event covers what the browser scrolls itself.
    const stopFollowing = followScroll(scroller, { onEngineWrite: () => readThumb() ?? undefined, onNativeScroll: onScroll })
    // The content grows and shrinks (a channel's controls, the schedule), and
    // the window turns: either changes the thumb without a scroll.
    const observer = new ResizeObserver(onScroll)
    observer.observe(scroller)
    for (const child of Array.from(scroller.children)) observer.observe(child)
    const unsubscribeFold = subscribeFoldSettled((element) => {
      if (scroller.contains(element)) sync()
    })
    const unsubscribeJourneys = subscribeBridgedJourneys(scroller, ({ timing, targetScrollTopPx }) => {
      const track = trackRef.current
      const thumb = thumbRef.current
      if (!track || !thumb) return
      const target = scrollThumbFor(
        { scrollTop: targetScrollTopPx, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight },
        track.clientHeight,
        thumb.offsetWidth,
      )
      rubberBand.start(timing, thumb.offsetTop, target.top)
    })
    return () => {
      unsubscribeJourneys()
      unsubscribeFold()
      stopFollowing()
      observer.disconnect()
    }
  }, [scrollerRef, sync, readThumb, rubberBand])

  const endDrag = () => {
    dragRef.current = null
    setDragging(false)
  }

  return (
    <aside
      className="mobile-scrollbar-slot"
      aria-hidden="true"
      onPointerDown={(event) => {
        const scroller = scrollerRef.current
        const track = trackRef.current
        const thumb = thumbRef.current
        if (!scroller || !track || !thumb || !active) return
        event.preventDefault()
        // A press stops whatever is moving the page (a coast, a journey), as on
        // any scroller. A journey's band goes with it, so the thumb is back at
        // its own size where the page really is before anything reads it.
        cancelSmoothScroll(scroller)
        if (rubberBand.isRunning()) {
          rubberBand.stop()
          sync(true)
        }
        const trackTop = track.getBoundingClientRect().top
        const y = event.clientY - trackTop
        if (y >= thumb.offsetTop && y <= thumb.offsetTop + thumb.offsetHeight) {
          // Level with the thumb: grab it.
          event.currentTarget.setPointerCapture(event.pointerId)
          dragRef.current = { pointerId: event.pointerId, pointerY: event.clientY, thumbTop: thumb.offsetTop }
          setDragging(true)
          return
        }
        // Anywhere else in the column: travel so the thumb is centred there.
        scrollToNonQuantizedSmooth(scroller, scrollTopForThumb(scroller, track.clientHeight, thumbHeightRef.current, y - (thumbHeightRef.current / 2)))
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current
        const scroller = scrollerRef.current
        const track = trackRef.current
        if (!drag || drag.pointerId !== event.pointerId || !scroller || !track) return
        scroller.scrollTop = scrollTopForThumb(scroller, track.clientHeight, thumbHeightRef.current, drag.thumbTop + (event.clientY - drag.pointerY))
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div className="thockdown-scroll-rail mobile-scroll-rail">
        <div ref={trackRef} className="thockdown-scroll-track">
          <div
            ref={thumbRef}
            className={`thockdown-scroll-thumb${dragging ? ' is-dragging' : ''}${active ? '' : ' is-inactive'}`}
          />
        </div>
      </div>
    </aside>
  )
}
