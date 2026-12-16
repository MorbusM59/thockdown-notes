/**
 * The arithmetic and the per-list driver behind windowedRows.tsx (which
 * describes the design): which cards of a run meet the viewport, how many
 * a window holds, and the one driver per list that re-windows every run.
 */
import { createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { followScroll } from '@thockdown/interaction/scrollWrites'

/** Cards mounted beyond the viewport on either side. */
export const ROW_OVERSCAN = 6

/** What a run re-windows against: the scroller's visible band, in viewport coordinates. */
export type Band = { top: number; bottom: number; height: number }
/**
 * A run re-windowing: it READS where it stands against `band` and hands back
 * the state to set, or null when its window did not change. The driver reads
 * every run before any of them renders (scrollWrites.ts: a frame reads, then
 * writes, once).
 */
export type RowUpdate = (band: Band) => (() => void) | null

export interface RowWindowDriver {
  /** A card's height plus the gap below it; 0 until the probe is measured. */
  pitch: number
  /** The gap between cards (the run's box is `count x pitch - gap` tall). */
  gap: number
  register: (update: RowUpdate) => () => void
  /** The band as it is now, for a run that has just mounted or resized. */
  band: () => Band | null
}

export const RowWindowContext = createContext<RowWindowDriver | null>(null)

/**
 * The driver for one list scrolled by `scrollerRef`. `probeRef` is a hidden
 * card inside a run's own container markup, so it is laid out exactly as the
 * cards are; `listRef` is the list, watched for the size changes folds make.
 */
export function useRowWindowDriver(
  scrollerRef: RefObject<HTMLElement | null>,
  listRef: RefObject<HTMLElement | null>,
  probeRef: RefObject<HTMLElement | null>,
): RowWindowDriver {
  const [measured, setMeasured] = useState({ pitch: 0, gap: 0 })
  const updates = useRef(new Set<RowUpdate>())

  const band = useCallback((): Band | null => {
    const scroller = scrollerRef.current
    if (!scroller) return null
    const rect = scroller.getBoundingClientRect()
    return { top: rect.top, bottom: rect.bottom, height: rect.height }
  }, [scrollerRef])

  /** Every run's new window, read first, as one batch of state to set. */
  const readAll = useCallback((): (() => void) | null => {
    if (updates.current.size === 0) return null
    const current = band()
    if (!current) return null
    const writes: Array<() => void> = []
    for (const update of updates.current) {
      const write = update(current)
      if (write) writes.push(write)
    }
    return writes.length > 0 ? () => { for (const write of writes) write() } : null
  }, [band])

  // The pitch, off the probe, again whenever the probe changes size (the
  // font scale, the panel's width).
  useLayoutEffect(() => {
    const probe = probeRef.current
    if (!probe) return undefined
    const measure = () => {
      const height = probe.getBoundingClientRect().height
      const gap = parseFloat(getComputedStyle(probe.parentElement ?? probe).rowGap) || 0
      const pitch = height > 0 ? height + gap : 0
      setMeasured((current) => current.pitch === pitch && current.gap === gap ? current : { pitch, gap })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(probe)
    return () => observer.disconnect()
  }, [probeRef])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    // Rendered when React next renders: the browser's own scroll (a frame
    // late at worst, which the overscan covers) and every size change.
    const renderLater = () => readAll()?.()
    const stopFollowing = followScroll(scroller, {
      // An engine's write, rendered before the engine's frame ends, so a
      // journey crossing a viewport per frame never shows an unmounted card.
      onEngineWrite: () => {
        const writes = readAll()
        return writes ? () => flushSync(writes) : undefined
      },
      onNativeScroll: renderLater,
    })
    const observer = new ResizeObserver(renderLater)
    observer.observe(scroller)
    if (listRef.current) observer.observe(listRef.current)
    return () => {
      stopFollowing()
      observer.disconnect()
    }
  }, [scrollerRef, listRef, readAll])

  return useMemo<RowWindowDriver>(() => ({
    pitch: measured.pitch,
    gap: measured.gap,
    register: (update) => {
      updates.current.add(update)
      return () => { updates.current.delete(update) }
    },
    band,
  }), [measured, band])
}

export type Range = { first: number; last: number }
export const EMPTY_RANGE: Range = { first: 0, last: -1 }

/** The rows of a run of `count` cards that meet `band` (plus the overscan), or none when the run is out of reach or has no box (a closed fold). */
export function rowsInBand(runTop: number, runHeight: number, count: number, pitch: number, band: Band, overscan: number): Range {
  if (count <= 0 || !(pitch > 0) || !(runHeight > 0)) return EMPTY_RANGE
  const reach = overscan * pitch
  const top = band.top - runTop
  const bottom = band.bottom - runTop
  if (bottom < -reach || top > runHeight + reach) return EMPTY_RANGE
  const first = Math.max(0, Math.floor(top / pitch) - overscan)
  const last = Math.min(count - 1, Math.ceil(bottom / pitch) + overscan)
  return last < first ? EMPTY_RANGE : { first, last }
}

/** How many cards a window always holds: a viewport of them, the overscan either side, and two partly shown. */
export function rowSlots(viewportPx: number, pitch: number, overscan: number): number {
  return pitch > 0 && viewportPx > 0 ? Math.ceil(viewportPx / pitch) + (2 * overscan) + 2 : 0
}

