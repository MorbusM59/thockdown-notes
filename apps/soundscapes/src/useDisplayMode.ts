/**
 * THE ONE OWNER of what the screen shows: whether the visualizer is up, and
 * at which x n mode (display.ts). A change of either is one frame on
 * screen, because two things change it on two schedules -- the native side
 * sets the WebView's size and scale (next frame), the page then learns its
 * new size and redraws (frames later) -- and nothing but a fixed order can
 * make the reader see only the end. Every change runs this sequence, one at
 * a time, in the order asked:
 *
 *  1. the native side freezes the screen as it is (a copy laid over it) and
 *     applies the new size and scale under it (`setDisplayMode`);
 *  2. the page waits until its viewport has that size;
 *  3. the page renders what the mode shows (`shown`), and nothing renders
 *     before: the visualizer is never mounted at the wrong scale, and the
 *     dashboard never renders while the WebView is still at x n;
 *  4. two animation frames pass, so every canvas's frame loop has drawn at
 *     the new size;
 *  5. the native side takes the copy away in the frame the WebView first
 *     draws that state (`revealDisplay`, postVisualStateCallback).
 *
 * A change that leaves the scale alone (the visualizer opened or closed in
 * single size) is one React commit and needs no freeze.
 *
 * Every step is logged with `[display]` (traceDisplay), which reaches
 * `adb logcat` as the WebView's console; the native half logs as ThockDisplay.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { revealDisplay, setDisplayMode } from './display'

export interface DisplayMode {
  visualizer: boolean
  scale: number
}

/** How long the page waits for its viewport to take the new size; the native freeze has the same bound. */
const VIEWPORT_BOUND_MS = 1000

export function useDisplayMode(visualizer: boolean, double: boolean, prepare: () => Promise<unknown>): DisplayMode {
  const [shown, setShown] = useState<DisplayMode>({ visualizer: false, scale: 1 })
  const shownRef = useRef(shown)
  const committed = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    committed.current?.()
    committed.current = null
  }, [shown])
  const queue = useRef<Promise<void>>(Promise.resolve())
  const prepareRef = useRef(prepare)
  prepareRef.current = prepare
  useEffect(() => {
    const scale = visualizer && double ? 2 : 1
    const run = async () => {
      const from = shownRef.current
      if (from.visualizer === visualizer && from.scale === scale) return
      const t0 = performance.now()
      traceDisplay(`change from visualizer=${from.visualizer} x${from.scale} to visualizer=${visualizer} x${scale}`)
      // The page's code is loaded first, so the commit below renders it whole rather than a Suspense fallback.
      if (visualizer) await prepareRef.current()
      const applied = await setDisplayMode(visualizer, scale)
      traceDisplay(`native applied x${applied.scale} width=${applied.width} after ${(performance.now() - t0).toFixed(1)}ms`)
      if (applied.width >= 0) {
        const reached = await viewportReaches(applied.width)
        traceDisplay(`viewport ${reached ? 'reached' : 'BOUND'} ${Math.round(window.innerWidth * window.devicePixelRatio)}px after ${(performance.now() - t0).toFixed(1)}ms`)
      }
      const next = { visualizer, scale: applied.scale }
      await new Promise<void>((resolve) => {
        committed.current = resolve
        shownRef.current = next
        setShown(next)
      })
      traceDisplay(`rendered after ${(performance.now() - t0).toFixed(1)}ms`)
      if (applied.width >= 0) {
        await animationFrames(2)
        traceDisplay(`drawn after ${(performance.now() - t0).toFixed(1)}ms, revealing`)
        await revealDisplay()
      }
      if (visualizer) void measureMode(next)
    }
    queue.current = queue.current.then(run, run)
  }, [visualizer, double])
  return shown
}

function viewportReaches(width: number): Promise<boolean> {
  const reached = () => Math.abs(Math.round(window.innerWidth * window.devicePixelRatio) - width) <= 1
  if (reached()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      window.removeEventListener('resize', check)
      clearTimeout(bound)
      resolve(ok)
    }
    const check = () => { if (reached()) done(true) }
    const bound = setTimeout(() => done(false), VIEWPORT_BOUND_MS)
    window.addEventListener('resize', check)
  })
}

function animationFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = () => (--count <= 0 ? resolve() : requestAnimationFrame(step))
    requestAnimationFrame(step)
  })
}

export function traceDisplay(line: string): void {
  console.info(`[display] ${line}`)
}

/**
 * What a mode actually costs, logged once it has run for a few seconds: the
 * page's size, every canvas's backing size, and the frame interval's median and 95th percentile. Answers
 * whether x2 draws at half the resolution, and whether it is cheaper.
 */
async function measureMode(mode: DisplayMode): Promise<void> {
  const intervals: number[] = []
  let last = NaN
  await new Promise<void>((resolve) => {
    const end = performance.now() + 4000
    const tick = (now: number) => {
      if (Number.isFinite(last)) intervals.push(now - last)
      last = now
      if (now < end) requestAnimationFrame(tick)
      else resolve()
    }
    requestAnimationFrame(tick)
  })
  intervals.sort((a, b) => a - b)
  const at = (q: number) => intervals[Math.min(intervals.length - 1, Math.floor(q * intervals.length))]?.toFixed(1)
  // The backing size, which a WebGL canvas's drawing buffer equals; asking for a context here would create one.
  const canvases = [...document.querySelectorAll('canvas')].map((c) => `${c.width}x${c.height}`)
  traceDisplay(`mode x${mode.scale} page=${window.innerWidth}x${window.innerHeight}css dpr=${window.devicePixelRatio} fps=${(1000 * intervals.length / intervals.reduce((a, b) => a + b, 0)).toFixed(1)} frame median=${at(0.5)}ms p95=${at(0.95)}ms canvases=${canvases.join(' ')}`)
}
