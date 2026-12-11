// What scrolling the render view actually costs, per frame.
//
// Options > Debugging, Reader frame cost: switch on, scroll, then show the
// line it writes when you stop. Builds nothing while off.
//
// ## What this is for
//
// Scroll cost, as the reader experiences it. It was built to answer one
// question -- whether the continuous pane could stop virtualizing and mount
// the whole note -- and it did: 100 and 200 mounted blocks dropped zero
// frames in 445 unthrottled frames, and at 6x CPU throttle were
// indistinguishable from the virtualized baseline. The virtualizer, the
// survey and the estimates are gone as a result. It stays because "scrolling
// feels wrong" is a recurring report and this is the only instrument that
// answers it in the units the complaint is made in.
//
// ## Why frame intervals, and not a timer around anything
//
// Scroll cost does not live in any function this code could bracket. The
// work is the browser's own: layout, paint, composite, on content this app
// only supplies. The only place it becomes visible is the gap between one
// frame and the next -- so that gap is what gets recorded, and nothing else.
//
// Which means this is USELESS in the Claude Code browser pane, where nothing
// composites and requestAnimationFrame never fires (see CLAUDE.md). It has to
// be read in the real app.
//
// Reported as a distribution rather than a mean, because a mean is exactly
// the wrong summary here: scrolling that is smooth except for a hitch every
// twenty frames reads as broken, and averages that away to nothing. The p95
// and the dropped-frame count are the numbers that describe what a reader
// feels; the median only says whether the baseline is healthy.

import { createTraceLog } from '@thockdown/interaction/debugLogs'

/** The reader's frame-cost trace, a log of Options > Debugging. */
export const frameCostTraceLog = createTraceLog({ id: 'reader-frame-cost', label: 'Reader frame cost', icon: 'fa-gauge', flag: 'thockdown:debug-frame-cost', limit: 200, consolePrefix: '[frame-cost]' })

const FRAME_COST_QUIET_MS = 250

/** Above this, a frame did not make its slot. 16.7ms is one frame at 60Hz; 1.5x of it is a miss nobody argues about. */
const DROPPED_FRAME_MS = 25

export const isFrameCostTraceOn = frameCostTraceLog.isOn
const appendFrameCost = frameCostTraceLog.append

/** What the run should say about the document it was measured on. */
export interface FrameCostContext {
  blocks: number
  chars: number
}

export function summarizeFrameIntervals(intervalsMs: readonly number[]): {
  frames: number
  medianMs: number
  p95Ms: number
  maxMs: number
  dropped: number
} | null {
  if (intervalsMs.length === 0) return null
  const sorted = [...intervalsMs].sort((a, b) => a - b)
  const at = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]
  const round = (value: number) => Math.round(value * 10) / 10
  return {
    frames: sorted.length,
    medianMs: round(at(0.5)),
    p95Ms: round(at(0.95)),
    maxMs: round(sorted[sorted.length - 1]),
    dropped: sorted.filter((interval) => interval > DROPPED_FRAME_MS).length,
  }
}

let sampling = false
let lastFrameAtMs = 0
let lastScrollAtMs = 0
let intervals: number[] = []
let frameHandle: number | null = null
let contextReader: (() => FrameCostContext) | null = null

const stop = () => {
  if (frameHandle !== null) {
    cancelAnimationFrame(frameHandle)
    frameHandle = null
  }
  sampling = false

  const summary = summarizeFrameIntervals(intervals)
  const context = contextReader?.()
  intervals = []
  contextReader = null
  if (!summary || !context) return
  // A handful of frames is a nudge, not a scroll, and its numbers are noise.
  if (summary.frames < 10) return

  appendFrameCost(
    `scroll blocks=${context.blocks} chars=${context.chars}`
    + ` frames=${summary.frames} median=${summary.medianMs}ms p95=${summary.p95Ms}ms max=${summary.maxMs}ms`
    + ` dropped(>${DROPPED_FRAME_MS}ms)=${summary.dropped}`,
  )
}

const step = () => {
  frameHandle = null
  const now = performance.now()
  if (lastFrameAtMs > 0) intervals.push(now - lastFrameAtMs)
  lastFrameAtMs = now

  if (now - lastScrollAtMs > FRAME_COST_QUIET_MS) {
    stop()
    return
  }
  frameHandle = requestAnimationFrame(step)
}

/**
 * Called on every preview scroll event. Starts recording on the first one and
 * keeps going until the scrolling stops, then prints the run.
 *
 * `readContext` is called once, at the END -- the block counts are read when
 * the run is summarized rather than when it started, so a window that changed
 * mid-scroll is described by what it settled on.
 */
export function noteFrameCostScroll(readContext: () => FrameCostContext): void {
  if (!isFrameCostTraceOn()) return
  lastScrollAtMs = performance.now()
  contextReader = readContext
  if (sampling) return
  sampling = true
  lastFrameAtMs = 0
  intervals = []
  frameHandle = requestAnimationFrame(step)
}
