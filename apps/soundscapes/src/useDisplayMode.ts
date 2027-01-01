/**
 * THE ONE OWNER of what the screen shows: whether the visualizer is up, at
 * which x n mode, whether a note has the whole screen, and whether the screen is on
 * its side for one (display.ts). A change of the first two is one frame on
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
 * The landscape visualizer is no rotation at all: Android stays in portrait
 * and the page turns its own root with CSS (screenFrame.ts), so opening it
 * sideways is the same one commit as opening it upright.
 *
 * A change that leaves the scale alone (the visualizer opened or closed in
 * single size, a note read full screen) is one React commit and needs no freeze.
 *
 * Every step is logged with `[display]` (traceDisplay), a handful of lines
 * per change and nothing between changes, which reaches `adb logcat` as the
 * WebView's console and, while switched on, to the Debugging section's
 * Display log; the native half logs as ThockDisplay.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createTraceLog } from '@thockdown/interaction/debugLogs'
import { revealDisplay, setDisplayMode } from './display'

/** The page's half of the display trace, a log of the Debugging section (`Display`), so a change can be read on the phone without adb. */
export const displayTraceLog = createTraceLog({ id: 'display', label: 'Display', icon: 'fa-display', flag: 'thockdown:debug-display' })

export interface DisplayMode {
  visualizer: boolean
  /** An open note has the whole screen (MobileReader.tsx). */
  reader: boolean
  /** The screen was asked to be on its side. What is drawn goes by how wide it is (`useWideScreen`). */
  landscape: boolean
  scale: number
}

/** How long the page waits for its viewport to take the new size; the native freeze has the same bound. */
const VIEWPORT_BOUND_MS = 1000

export function useDisplayMode(visualizer: boolean, double: boolean, reader: boolean, landscape: boolean, prepare: () => Promise<unknown>): DisplayMode {
  const [shown, setShown] = useState<DisplayMode>({ visualizer: false, reader: false, landscape: false, scale: 1 })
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
      if (from.visualizer === visualizer && from.reader === reader && from.landscape === landscape && from.scale === scale) return
      const t0 = performance.now()
      const frames = watchFrames(t0)
      traceDisplay(`change from visualizer=${from.visualizer} reader=${from.reader} landscape=${from.landscape} x${from.scale} to visualizer=${visualizer} reader=${reader} landscape=${landscape} x${scale}`)
      // The page's code is loaded first, so the commit below renders it whole rather than a Suspense fallback.
      if (visualizer) await prepareRef.current()
      const applied = await setDisplayMode(visualizer || reader || landscape, scale, landscape)
      // For what keeps clear of the navigation bar's place while the bar is hidden (mobile.css).
      document.documentElement.style.setProperty('--navigation-bar-height', `${applied.navigationBarPx}px`)
      // For the bars that stand in the screen's corners (mobile.css).
      document.documentElement.style.setProperty('--screen-corner', `${applied.screenCornerPx}px`)
      traceDisplay(`native applied x${applied.scale} width=${applied.width} after ${(performance.now() - t0).toFixed(1)}ms`)
      if (applied.width >= 0) {
        const reached = await viewportReaches(applied.width)
        traceDisplay(`viewport ${reached ? 'reached' : 'BOUND'} ${Math.round(window.innerWidth * window.devicePixelRatio)}px after ${(performance.now() - t0).toFixed(1)}ms`)
      }
      const next = { visualizer, reader, landscape, scale: applied.scale }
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
      // A little past the reveal, so the frames the reader first sees are in it.
      setTimeout(frames, 500)
    }
    queue.current = queue.current.then(run, run)
  }, [visualizer, double, reader, landscape])
  return shown
}

/** Wide enough for a note between the halves of the keyboard. */
const WIDE_SCREEN = typeof matchMedia === 'undefined' ? null : matchMedia('(min-aspect-ratio: 8/5)')
const subscribeWide = (listener: () => void) => {
  WIDE_SCREEN?.addEventListener('change', listener)
  return () => WIDE_SCREEN?.removeEventListener('change', listener)
}

/** Whether the screen is on its side now. Android turns it some frames after it was asked to, and what is drawn turns with it. */
export const useWideScreen = (): boolean => useSyncExternalStore(subscribeWide, () => WIDE_SCREEN?.matches ?? false)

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
  if (displayTraceLog.isOn()) displayTraceLog.append(`${new Date().toTimeString().slice(0, 8)} ${line}`)
}

interface LongFrame extends PerformanceEntry {
  renderStart: number
  styleAndLayoutStart: number
  blockingDuration: number
  scripts: { invoker: string, sourceFunctionName: string, sourceURL: string, duration: number, forcedStyleAndLayoutDuration: number }[]
}

/**
 * Logs every long animation frame (over 50 ms) of a change, from `t0`, until
 * the returned function is called: when it started, its whole length, the
 * script time, the style and layout time, and each script over 5 ms with
 * what ran it. What is left of a frame after script, style and layout is
 * paint and the GPU's work. Costs nothing between changes.
 */
function watchFrames(t0: number): () => void {
  if (!PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
    traceDisplay('frames: long-animation-frame not supported')
    return () => {}
  }
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as LongFrame[]) {
      const script = entry.scripts.reduce((sum, s) => sum + s.duration, 0)
      const layout = entry.startTime + entry.duration - entry.styleAndLayoutStart
      const render = entry.startTime + entry.duration - entry.renderStart
      const scripts = entry.scripts.filter((s) => s.duration > 5)
        .map((s) => `${s.duration.toFixed(0)}ms ${s.invoker} ${s.sourceFunctionName || '?'}@${s.sourceURL.split('/').pop() ?? ''}${s.forcedStyleAndLayoutDuration > 1 ? ` (forced layout ${s.forcedStyleAndLayoutDuration.toFixed(0)}ms)` : ''}`)
      traceDisplay(`frame at ${(entry.startTime - t0).toFixed(0)}ms long ${entry.duration.toFixed(0)}ms script=${script.toFixed(0)} render=${render.toFixed(0)} style+layout=${layout.toFixed(0)} ${scripts.join(' | ')}`)
    }
  })
  observer.observe({ type: 'long-animation-frame', buffered: false })
  return () => observer.disconnect()
}
