import type { ScrollJourneyTiming } from './scrollJourney'

/**
 * Who hears that a bridged journey has set off on a scroller.
 *
 * A scrollbar has to stretch its thumb across every bridged journey on its
 * scroller (scrollThumbRubberBand.ts), not only the ones its own track press
 * started: a list can start one too (the pool list travelling to the playing
 * song, the set list's dock jumping to a title). The engine
 * (NonQuantizedSmoothScroll.ts) announces each one here as it sets off, and a
 * scrollbar subscribes, so no caller has to know which scrollbar is drawn
 * beside the scroller it moves.
 *
 * The positions are in the scroller's own space at the moment of planning. A
 * windowed pane relocates its destination at the cut, so a scrollbar over one
 * (a note's) takes its target from the document position instead and starts
 * the band itself; it may ignore these.
 */
export interface BridgedJourney {
  timing: ScrollJourneyTiming
  startScrollTopPx: number
  targetScrollTopPx: number
}

type JourneyListener = (journey: BridgedJourney) => void

const listeners = new WeakMap<HTMLElement, Set<JourneyListener>>()

export function announceBridgedJourney(scroller: HTMLElement, journey: BridgedJourney): void {
  const subscribed = listeners.get(scroller)
  if (!subscribed) return
  for (const listener of subscribed) listener(journey)
}

/** Calls `listener` whenever a bridged journey sets off on `scroller`. Returns a function that unsubscribes it. */
export function subscribeBridgedJourneys(scroller: HTMLElement, listener: JourneyListener): () => void {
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
