/**
 * The caret's BLINK, drawn as ONE number -- the opacity of the caret's face
 * (`.thockdown-block-caret-face`) -- and drawn only when that number changes.
 *
 * Why one number: the caret has three surfaces (fill, outline, halo) that fade
 * together, and every one of them is its own colour with its alpha scaled by
 * the same factor. Scaling a colour's alpha and drawing the colour under that
 * opacity give the same pixels, so the face carries its colours at full
 * strength and the blink is its opacity. It was the colours once (generated
 * `@keyframes` over background-color, outline-color and box-shadow): those
 * cannot change without a repaint, and the repaint covered the editor's whole
 * paint layer on every frame of every cycle, a steady caret included, because
 * the animation ran on with every stop equal.
 *
 * The factor is `b + (1 - b) x H`: `b` the flashing curve at the clock's
 * phase (`flashLevels`, one cycle of `cycleMs`, the phase read off the page's
 * clock so every caret blinks together and a hand-over cannot jump), `H` the
 * larger of the two HOLDS that stand the caret at its peak -- typing
 * (`setCaretTypingHold`, falling on the typing trail's fade) and the music
 * (`setCaretBeatHeld`, eased in and out over one cycle while the flashing is
 * matched to a beat). With no hold, the cycle is WALKED segment by segment:
 *
 * - a FLAT stretch (the level within 1/255, what an 8-bit channel resolves)
 *   sets the value once and waits on a timer for its end: nothing is drawn;
 * - a RAMP plays as an opacity animation, which the compositor runs: no style,
 *   layout or paint on the main thread.
 *
 * So a steady curve is one flat stretch and costs nothing at all, and a binary
 * one is two flats and two short ramps. While a hold is between 0 and 1 the
 * factor depends on the hold too, so a frame loop writes it (the typing hold
 * is already moving every frame then); at a full hold the factor is exactly 1
 * and nothing runs.
 *
 * The holds are also written as live variables (`--caret-typing-hold`,
 * `--beat-caret-hold`, `shared/liveStyle.ts`) for the caret's OUTER element,
 * whose opacity takes the music's dip (`--beat-caret`): the dip multiplies
 * the face, it does not blend with it, so the two stay on two elements.
 */

import { setLiveStyle } from './liveStyle'

/** Levels closer than this are one level: the step an 8-bit colour channel resolves. */
const FLAT_EPSILON = 1 / 255

export type BlinkSegment = { start: number; end: number; flat: boolean; levels: number[] }

const faces = new Set<HTMLElement>()
let levels: ArrayLike<number> = [1, 1]
let cycleMs = 1200
let segments: BlinkSegment[] = [{ start: 0, end: 1, flat: true, levels: [1] }]

let typingHold = 0
let beatTarget = 0
let beatFrom = 0
let beatSince = 0

let timer: ReturnType<typeof setTimeout> | null = null
let frame: number | null = null
let written: number | null = null
const animations = new Map<HTMLElement, Animation>()

export function blinkSegments(source: ArrayLike<number>): BlinkSegment[] {
  const last = source.length - 1
  if (last < 1) return [{ start: 0, end: 1, flat: true, levels: [source[0] ?? 1] }]
  const out: BlinkSegment[] = []
  for (let i = 0; i < last; i += 1) {
    const flat = Math.abs(source[i + 1] - source[i]) < FLAT_EPSILON
    const prev = out[out.length - 1]
    if (prev && prev.flat === flat && (!flat || Math.abs(prev.levels[0] - source[i]) < FLAT_EPSILON)) {
      prev.end = (i + 1) / last
      if (!flat) prev.levels.push(source[i + 1])
    } else {
      out.push({ start: i / last, end: (i + 1) / last, flat, levels: flat ? [source[i]] : [source[i], source[i + 1]] })
    }
  }
  return out
}

function phaseAt(nowMs: number): number {
  return (nowMs % cycleMs) / cycleMs
}

/** The curve at `phase`, straight between the samples (`flashLevelAt`). */
function blinkAt(phase: number): number {
  const at = phase * (levels.length - 1)
  const i = Math.min(levels.length - 2, Math.max(0, Math.floor(at)))
  const t = at - i
  return levels[i] + (levels[i + 1] - levels[i]) * t
}

function beatHoldAt(nowMs: number): number {
  const t = Math.min(1, (nowMs - beatSince) / cycleMs)
  // Ease in and out over one cycle, as the CSS transition this replaces did.
  const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
  return beatFrom + (beatTarget - beatFrom) * eased
}

function stopWalking(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  for (const animation of animations.values()) animation.cancel()
  animations.clear()
}

function stopFrames(): void {
  if (frame !== null) cancelAnimationFrame(frame)
  frame = null
}

function write(value: number): void {
  const rounded = Math.round(value * 255) / 255
  if (written === rounded) return
  written = rounded
  for (const face of faces) face.style.opacity = String(rounded)
}

/** Decides, now, which of the three ways the caret is drawn, and starts it. */
function schedule(): void {
  stopWalking()
  stopFrames()
  if (faces.size === 0) return
  const now = performance.now()
  const beatHold = beatHoldAt(now)
  const hold = Math.max(typingHold, beatHold)
  setLiveStyle('--beat-caret-hold', beatHold > 0 ? beatHold.toFixed(4) : null)
  if (hold >= 1 && beatHold === beatTarget) {
    write(1)
    return
  }
  if (hold > 0 || beatHold !== beatTarget) {
    write(blinkAt(phaseAt(now)) * (1 - hold) + hold)
    frame = requestAnimationFrame(schedule)
    return
  }
  walk(now)
}

function walk(now: number): void {
  const phase = phaseAt(now)
  const segment = segments.find((s) => phase < s.end) ?? segments[segments.length - 1]
  const remainingMs = Math.max(1, (segment.end - phase) * cycleMs)
  if (segment.flat) {
    write(segment.levels[0])
  } else {
    // The ramp's own samples as keyframes, linear between them, started part
    // way in when the walk joins it late. The face's inline opacity is set to
    // the ramp's END so nothing changes when the animation is dropped.
    written = null
    const spanMs = (segment.end - segment.start) * cycleMs
    const keyframes = segment.levels.map((value) => ({ opacity: value }))
    for (const face of faces) {
      face.style.opacity = String(segment.levels[segment.levels.length - 1])
      const animation = face.animate(keyframes, { duration: spanMs, easing: 'linear', fill: 'none' })
      animation.currentTime = (phase - segment.start) * cycleMs
      animations.set(face, animation)
    }
  }
  timer = setTimeout(() => {
    timer = null
    for (const animation of animations.values()) animation.cancel()
    animations.clear()
    walk(performance.now())
  }, remainingMs)
}

/** One cycle of the flashing curve (`flashLevels`) and its length. */
export function setCaretBlinkCycle(nextLevels: ArrayLike<number>, nextCycleMs: number): void {
  levels = nextLevels.length >= 2 ? nextLevels : [1, 1]
  cycleMs = Math.max(1, nextCycleMs)
  segments = blinkSegments(levels)
  written = null
  schedule()
}

/** The typing hold, 0..1 (typingTrail.ts): 1 stands the caret at its peak. */
export function setCaretTypingHold(hold: number): void {
  const next = Math.max(0, Math.min(1, hold))
  if (next === typingHold) return
  typingHold = next
  setLiveStyle('--caret-typing-hold', next > 0 ? next.toFixed(3) : null)
  // A hold falling is already driven by the frame loop; only its start and end change the mode.
  if (frame === null || next === 0) schedule()
}

/** Whether the music holds the caret (a beat is being followed); eased over one cycle. */
export function setCaretBeatHeld(held: boolean): void {
  const target = held ? 1 : 0
  if (target === beatTarget) return
  const now = performance.now()
  beatFrom = beatHoldAt(now)
  beatTarget = target
  beatSince = now
  schedule()
}

/** Registers a caret face; returns the unregister. */
export function registerCaretFace(face: HTMLElement): () => void {
  faces.add(face)
  written = null
  schedule()
  return () => {
    animations.get(face)?.cancel()
    animations.delete(face)
    faces.delete(face)
    if (faces.size === 0) {
      stopWalking()
      stopFrames()
    }
  }
}

/** The face's current factor (the ghost caret left on Enter copies it). */
export function caretFaceOpacity(face: HTMLElement): number {
  return Number(getComputedStyle(face).opacity)
}
