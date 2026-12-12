// The opt-in cursor trace: whether the main thread is late to the pointer, or
// on time to the pointer but late to the frame, while the mouse moves. The
// custom cursor reads the pointer in a `pointermove` listener and draws in
// `requestAnimationFrame`, so a cursor that jumps is one of the two.
//
// Options > Debugging, Cursor: switch on, move the mouse, show or copy.
//
// One line per 250ms window in which the pointer moved:
// - `moves`: pointermove events handled, and `raw` the device reports they
//   carry (getCoalescedEvents), so raw/moves is how much Chromium merged.
// - `lag`: the largest delay from an event's timestamp to its handling, in
//   ms. Large = the main thread was busy when the pointer moved.
// - `frames` and `gap`: animation frames run, and the longest gap between
//   two, in ms. Large gap with small lag = frames, not input, were starved.

import { createTraceLog } from '@thockdown/interaction/debugLogs'

const WINDOW_MS = 250

let running = false
let moves = 0
let raw = 0
let lag = 0
let frames = 0
let gap = 0
let lastFrame = 0
let windowStart = 0

function onMove(event: PointerEvent): void {
  moves++
  raw += event.getCoalescedEvents?.().length || 1
  lag = Math.max(lag, performance.now() - event.timeStamp)
}

function onFrame(now: number): void {
  if (!running) return
  if (lastFrame) gap = Math.max(gap, now - lastFrame)
  lastFrame = now
  frames++
  if (now - windowStart >= WINDOW_MS) {
    if (moves > 0) {
      cursorTraceLog.append(`${now.toFixed(0)} moves ${moves} raw ${raw} lag ${lag.toFixed(0)} frames ${frames} gap ${gap.toFixed(0)}`)
    }
    moves = 0; raw = 0; lag = 0; frames = 0; gap = 0
    windowStart = now
  }
  requestAnimationFrame(onFrame)
}

function setRunning(on: boolean): void {
  if (on === running) return
  running = on
  if (on) {
    window.addEventListener('pointermove', onMove, { passive: true, capture: true })
    lastFrame = 0
    windowStart = performance.now()
    requestAnimationFrame(onFrame)
  } else {
    window.removeEventListener('pointermove', onMove, { capture: true })
  }
}

/** The cursor trace, a log of Options > Debugging. */
export const cursorTraceLog = createTraceLog({
  id: 'cursor',
  label: 'Cursor',
  icon: 'fa-arrow-pointer',
  flag: 'thockdown:debug-cursor',
  onToggle: setRunning,
})

if (cursorTraceLog.isOn()) setRunning(true)
