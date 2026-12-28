import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPageKeys } from './pageKeys'
import {
  CONTINUOUS_SCROLL_APEX_SPEED_MULTIPLIER,
  DEFAULT_RENDER_SCROLL_TOTAL_TIME_SEC,
  resolveApexSpeedPxPerSecFromCurrentParams,
  setRenderScrollTotalTimeSec,
} from '@thockdown/interaction/NonQuantizedSmoothScroll'

const ROW_PX = 30
const PAGE_PX = ROW_PX * 15

/** Frames at a display's rate, and the timers in between, on one clock. */
function display(hz: number) {
  let nowMs = 0
  let nextId = 1
  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, { at: number; run: () => void }>()
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { frames.set(nextId, run); return nextId++ })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  vi.stubGlobal('window', {
    setTimeout: (run: () => void, ms: number) => { timers.set(nextId, { at: nowMs + ms, run }); return nextId++ },
    clearTimeout: (id: number) => { timers.delete(id) },
  })
  return (sec: number) => {
    const untilMs = nowMs + sec * 1000
    while (nowMs < untilMs) {
      nowMs += 1000 / hz
      for (const [id, timer] of [...timers]) if (timer.at <= nowMs) { timers.delete(id); timer.run() }
      const due = [...frames.values()]
      frames.clear()
      for (const run of due) run(nowMs)
    }
  }
}

function rowScroller() {
  const scroller = {
    scrollTop: 0, scrollHeight: ROW_PX * 100_000, clientHeight: ROW_PX * 25, isConnected: true,
    style: { scrollBehavior: '', getPropertyValue: () => '', getPropertyPriority: () => '', setProperty: () => {}, removeProperty: () => '' },
  }
  const keys = createPageKeys({
    scroller: scroller as unknown as HTMLElement,
    isBlocked: () => false,
    pageStepPx: () => PAGE_PX,
    snap: (scrollTop) => Math.round(scrollTop / ROW_PX) * ROW_PX,
    travelTo: (target) => { scroller.scrollTop = target },
  })
  return { scroller, keys }
}

const steadyPxPerSec = () => resolveApexSpeedPxPerSecFromCurrentParams(PAGE_PX) * CONTINUOUS_SCROLL_APEX_SPEED_MULTIPLIER

describe('page keys on the row grid', () => {
  beforeEach(() => { setRenderScrollTotalTimeSec(DEFAULT_RENDER_SCROLL_TOTAL_TIME_SEC) })
  afterEach(() => { vi.unstubAllGlobals(); setRenderScrollTotalTimeSec(DEFAULT_RENDER_SCROLL_TOTAL_TIME_SEC) })

  for (const [hz, travelSec] of [[60, 0.4], [144, 0.4], [240, 0.4], [60, 2], [144, 1]] as const) {
    it(`a held key scrolls at the steady speed at ${hz} Hz with a ${travelSec}s page`, () => {
      setRenderScrollTotalTimeSec(travelSec)
      const run = display(hz)
      const { scroller, keys } = rowScroller()
      keys.press('PageDown', false)
      run(travelSec)
      const from = scroller.scrollTop
      run(3)
      const travelled = scroller.scrollTop - from
      expect(travelled / (steadyPxPerSec() * 3)).toBeCloseTo(1, 1)
      expect(scroller.scrollTop % ROW_PX).toBe(0)
    })
  }

  it('the key still down takes over when the other is let go', () => {
    const run = display(60)
    const { scroller, keys } = rowScroller()
    scroller.scrollTop = ROW_PX * 50_000
    keys.press('PageDown', false)
    run(1)
    keys.press('PageUp', false)
    run(1)
    keys.release('PageUp')
    const from = scroller.scrollTop
    run(1)
    expect(scroller.scrollTop).toBeGreaterThan(from)
    keys.release('PageDown')
    run(3)
    const rest = scroller.scrollTop
    run(1)
    expect(scroller.scrollTop).toBe(rest)
  })

  it('rolling from one key to the other leaves the second key its own page', () => {
    const run = display(60)
    const { scroller, keys } = rowScroller()
    scroller.scrollTop = ROW_PX * 50_000
    keys.press('PageDown', false)
    keys.press('PageUp', false)
    const afterTravel = scroller.scrollTop
    keys.release('PageDown')
    keys.release('PageUp')
    run(2)
    expect(scroller.scrollTop).toBe(afterTravel)
    expect(afterTravel).toBe(ROW_PX * 50_000)
  })
})
