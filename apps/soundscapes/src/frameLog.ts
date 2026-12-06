/**
 * THE FRAMES LOG (Settings > Debugging): which frames the page drew late and
 * what happened in them, so a stutter on the phone (a song change in the
 * visualizer, first of all) can be pinned on a cause without DevTools.
 *
 * While on, a `requestAnimationFrame` loop measures the gap between frames.
 * A gap longer than LATE_FACTOR times the display's frame time (the shortest
 * gap seen, which is the refresh rate) is written as one line together with
 * everything recorded since the previous frame: the main thread's long tasks
 * (`PerformanceObserver` 'longtask', 50ms and up), and the EVENTS other code
 * marks with `frameEvent` (a song pressed, a song heard, a spectrum batch
 * with its size and the milliseconds spent unpacking it). An event that
 * lands in a frame drawn on time is dropped with it, except a song press or
 * change, which is always written so every press has a line to read from.
 *
 * Late frames with long tasks in them are the page's own work; late frames
 * with none are the compositor, the GPU or a CPU busy elsewhere (the native
 * decoder, the analysis worker). Costs one boolean test per `frameEvent`
 * while off, and no loop. The Android main thread's slow messages are
 * written too (MainThreadWatch.java), because the WebView draws through it.
 */

import { nativeMusic } from './nativeMusic'
import type { PluginListenerHandle } from '@capacitor/core'

const FLAG = 'thockdown:debug-frames'
const LATE_FACTOR = 1.8
const LIMIT = 400

let lines: string[] = []
let pending: string[] = []
let loop = 0
let observer: PerformanceObserver | null = null
let lastFrame = 0
let frameMs = Infinity
let on = false
let mainThread: Promise<PluginListenerHandle> | null = null
const listeners = new Set<() => void>()

function stamp(): string {
  const now = new Date()
  return `${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, '0')}`
}

function write(line: string): void {
  lines.push(line)
  if (lines.length > LIMIT) lines = lines.slice(-LIMIT)
  for (const listener of listeners) listener()
}

/** Records something that happened, for the frame it happened in; `always` writes it even when that frame is on time. */
export function frameEvent(text: () => string, always = false): void {
  if (!on) return
  const entry = `${text()} @${Math.round(performance.now())}`
  if (always) write(`${stamp()} ${entry}`)
  else pending.push(entry)
}

function tick(now: number): void {
  if (lastFrame > 0) {
    const gap = now - lastFrame
    if (gap > 4) frameMs = Math.min(frameMs, gap)
    if (gap > frameMs * LATE_FACTOR && !document.hidden) {
      write(`${stamp()} LATE ${gap.toFixed(0)}ms (frame ${frameMs.toFixed(1)}ms)${pending.length ? ` | ${pending.join(' | ')}` : ' | nothing on the page'}`)
    }
  }
  pending = []
  lastFrame = now
  loop = requestAnimationFrame(tick)
}

function run(start: boolean): void {
  on = start
  cancelAnimationFrame(loop)
  observer?.disconnect()
  observer = null
  lastFrame = 0
  pending = []
  void mainThread?.then((handle) => handle.remove())
  mainThread = null
  void nativeMusic?.setMainThreadWatch({ on: start })
  if (!start) return
  // The Android main thread draws the WebView's frames: a slow message there stalls them with nothing on the page.
  mainThread = nativeMusic?.addListener('mainThreadSlow', ({ ms, what }) => frameEvent(() => `UI THREAD ${ms}ms ${what}`, true)) ?? null
  loop = requestAnimationFrame(tick)
  try {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) pending.push(`longtask ${entry.duration.toFixed(0)}ms @${Math.round(entry.startTime)}`)
    })
    observer.observe({ type: 'longtask', buffered: false })
  } catch { /* no long-task timing in this WebView: late frames are still written */ }
}

export function frameLogOn(): boolean {
  try { return localStorage.getItem(FLAG) === '1' } catch { return false }
}

export function setFrameLog(start: boolean): void {
  try {
    if (start) localStorage.setItem(FLAG, '1')
    else localStorage.removeItem(FLAG)
  } catch { /* storage unavailable: the switch stays as it was */ }
  run(start)
}

/** Restarts the log left on at the last run. */
export function resumeFrameLog(): void {
  if (frameLogOn()) run(true)
}

export function frameLogText(): string {
  return lines.join('\n')
}

export function clearFrameLog(): void {
  lines = []
}

export function subscribeFrameLog(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
