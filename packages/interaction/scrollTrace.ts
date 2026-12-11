// The opt-in trace for windowed scrolling: the window, the journey, the curtain.
//
// Options > Debugging, Reader scroll window: switch on, reproduce, then show
// or copy the log. Builds nothing while off.
//
// ## Why these three share one buffer
//
// They are three views of one event. A travel across a large note plans a
// journey, the journey clamps against whatever the mounted window can
// actually hold, the window re-anchors under the curtain, and the curtain
// covers the moment it does. A defect in any one of them presents as a
// symptom of the others: a scroll that "does not arrive" is a journey whose
// target was never in the scroller's space, a "stall" is a window declining
// to move, and a curtain that never appears may be either, or its own fault.
// Read in three separate buffers, the halves have to be reordered by eye --
// which is exactly the reconstruction that hides ordering bugs.
//
// So every line goes in one place, in the order it happened, and names its
// own source: `win` for the block window, `journey` for the travel engine,
// `bridge` for the curtain.

import { createTraceLog } from './debugLogs'

/** The windowed-scroll trace, a log of Options > Debugging. */
export const scrollTraceLog = createTraceLog({ id: 'scroll-window', label: 'Reader scroll window', icon: 'fa-arrows-up-down', flag: 'thockdown:debug-preview-window', consolePrefix: '[scroll]' })

export const isScrollTraceOn = scrollTraceLog.isOn
export const appendScrollTrace = scrollTraceLog.append

/** Builds and appends a line only while the trace is on. */
export function traceScroll(build: () => string): void {
  if (!isScrollTraceOn()) return
  appendScrollTrace(build())
}
