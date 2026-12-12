import { poleOrbitOffset } from '@thockdown/look/glaze'
import { gustSpeed } from '../sound/soundscapeSignals'
import { pulseCurve } from '@thockdown/look/visualizer'
/**
 * The visualizer mode's swaying glaze: a slow camera drifting over glaze
 * layers that sit at different DEPTHS, so the near ones travel further than
 * the far ones and the layers shift against each other.
 *
 * The motion is the CAMERA's, shared by every layer and scaled by each
 * layer's depth, which is what makes it read as parallax rather than as
 * several things wobbling. A small share of each layer's motion is its own
 * (`OWN_SHARE`), so no two layers ever move in exact proportion. Each axis is
 * two sines at periods that share no common multiple worth noticing, so the
 * path never visibly repeats.
 *
 * THE MUSIC BREATHES THROUGH IT (`MusicBreath`): the bass level against its
 * own long average (MilkDrop's `bass_att`), heavily smoothed, widens the
 * sway and quickens it a little while a passage is louder than usual, and
 * lets it settle to a calm drift with no music at all. It follows passages,
 * never beats: a beat would show as a jerk.
 *
 * The layers are moved by `transform` alone on elements that are promoted to
 * their own compositor layers (`visualizer.css`), so a frame repaints
 * nothing: the gradients are rasterized once and only composited again.
 */

/** The part of each layer's motion that is its own rather than the camera's. */
const OWN_SHARE = 0.18
/** Vertical motion relative to horizontal: a sway, wider than it is tall. */
const VERTICAL_SHARE = 0.6
/**
 * The camera's periods, two per axis, in units of the sway's PHASE: the
 * phase advances by `PERIODS_X[0]` per cycle of the sway (`advanceSway`),
 * so the largest horizontal wave turns once a cycle and the others keep
 * their proportions to it.
 */
const PERIODS_X = [23, 9.7] as const
const PERIODS_Y = [31, 13.3] as const
const WEIGHTS = [0.7, 0.3] as const
const GOLDEN = 0.6180339887498949

/**
 * Layer `index`'s depth (0 the nearest, at 1) for a range spread of `spread`
 * (0 to 1, Soundkeeper > Visualization > Immersive): each layer travels
 * `1 - spread / 2` as far as the one in front of it, so at 0 every layer has
 * the nearest's range and at 1 each has half the range of the one in front.
 */
export function swayDepth(index: number, spread: number): number {
  return (1 - spread / 2) ** index
}

/** How far a layer must reach past the slot on every side so its sway never shows an edge. */
export function swayOverscanPx(amplitudePx: number): number {
  // Both the camera/own split and the two sines' weights sum to 1, so no
  // offset ever exceeds the amplitude itself.
  return Math.ceil(amplitudePx) + 1
}

function wave(phaseSec: number, periods: readonly [number, number], offset: number): number {
  return WEIGHTS[0] * Math.sin((2 * Math.PI * phaseSec) / periods[0] + offset)
    + WEIGHTS[1] * Math.sin((2 * Math.PI * phaseSec) / periods[1] + 2.3 * offset)
}

/**
 * Layer `index`'s offset in px at `phaseSec` (the integrated, music-scaled
 * time) for a layer at `depth` (1 nearest, toward 0 farthest).
 */
export function swayOffset(index: number, depth: number, phaseSec: number, amplitudePx: number): { x: number; y: number } {
  const own = 2 * Math.PI * GOLDEN * (index + 1)
  const x = (1 - OWN_SHARE) * wave(phaseSec, PERIODS_X, 0) + OWN_SHARE * wave(phaseSec * 1.13, PERIODS_X, own)
  const y = (1 - OWN_SHARE) * wave(phaseSec, PERIODS_Y, 1.1) + OWN_SHARE * wave(phaseSec * 0.91, PERIODS_Y, own + 0.7)
  return { x: x * depth * amplitudePx, y: y * depth * amplitudePx * VERTICAL_SHARE }
}

/** Time constants of the bass's long average and of how the sway follows it. */
const AVERAGE_TAU_SEC = 8
const FOLLOW_TAU_SEC = 1.5

/**
 * How much the music is moving the sway: `attack` is the bass power against
 * its own recent average, smoothed, so 1 is "as loud as this music usually
 * is" whatever the track's level, and 0 is silence.
 */
export class MusicBreath {
  private average = 0
  private follow = 0

  /** Takes the bass power (linear) since the last step, `dtSec` ago, and returns the smoothed ratio. */
  step(bassPower: number, dtSec: number): number {
    const dt = Math.max(0, dtSec)
    const power = Number.isFinite(bassPower) && bassPower > 0 ? bassPower : 0
    this.average += (power - this.average) * (1 - Math.exp(-dt / AVERAGE_TAU_SEC))
    const ratio = this.average > 1e-12 ? Math.min(3, power / this.average) : 0
    this.follow += (ratio - this.follow) * (1 - Math.exp(-dt / FOLLOW_TAU_SEC))
    return this.follow
  }

  get value(): number {
    return this.follow
  }
}

/** The widest the music ever makes the sway, as a share of the set range: what a layer's overscan has to cover. */
export const BREATH_AMPLITUDE_MAX = 1.5

/** The sway's width for a breath: calm (0.6) in silence, 1 at the music's usual level, at most `BREATH_AMPLITUDE_MAX`. Its speed is the music's tempo (`advanceSway`). */
export function breathScales(breath: number): { amplitude: number } {
  return { amplitude: Math.min(BREATH_AMPLITUDE_MAX, 0.6 + 0.4 * breath) }
}

/**
 * The layers on screen, registered by the component that draws them
 * (`VisualizerGlaze.tsx`) and moved by the loop that reads the music
 * (`VisualizerScene.tsx`), which live in different parts of the tree.
 *
 * A RADIAL layer sways on the closed path above and nothing else: it stays
 * in place and does not answer the snare. A LINEAR stack is ENDLESS: its
 * gradient repeats every `periodPx` along the gradient and is invariant
 * along its stripes, so its whole position is one number, `s`, the distance
 * along the gradient, and any `s` is drawn by the same picture shifted by
 * `s` modulo the period. Its element is laid out with the gradient running
 * along its own x axis and turned to the stack's angle (`VisualizerGlaze.tsx`),
 * so the move is one `translateX` of the wrapped `s`; the element reaches
 * half a period past the screen at either end, which is all the wrap needs.
 * `s` is the sway projected onto the gradient, plus the drift, plus the
 * snare's pushes, none of them bounded.
 */
/**
 * A swayed layer. A radial layer and a CSS linear stack are an ELEMENT moved
 * by `transform`; a linear stack drawn by the shader (`GlazeStripesCanvas.tsx`)
 * has no element of its own and takes its offset along the gradient through
 * `slide` instead, so both renderers read one sway.
 */
type SwayLayer = {
  element: HTMLElement | null
  index: number
  depth: number
  linear: { periodPx: number; angleDeg: number } | null
  slide: ((alongPx: number) => void) | null
}
const layers = new Set<SwayLayer>()
/** The nearest layer's range in px at the music's usual level: the reader's setting, published by the component that draws the layers. */
let rangePx = 0

export function setSwayRange(px: number): void {
  rangePx = px
}

export function registerSwayLayer(element: HTMLElement, index: number, depth: number, linear: { periodPx: number; angleDeg: number } | null = null): () => void {
  const layer: SwayLayer = { element, index, depth, linear, slide: null }
  layers.add(layer)
  return () => {
    layers.delete(layer)
    element.style.transform = ''
  }
}

/**
 * A linear stack with no element: `slide` receives its UNWRAPPED offset along
 * the gradient each frame (the caller wraps it by its own period).
 */
export function registerLinearSlide(index: number, depth: number, angleDeg: number, slide: (alongPx: number) => void): () => void {
  const layer: SwayLayer = { element: null, index, depth, linear: { periodPx: 0, angleDeg }, slide }
  layers.add(layer)
  return () => { layers.delete(layer) }
}

/** The push per hit in px for the nearest stack (signed), the share of it slid back, the drift in px per BEAT, and the sway's cycles per beat. */
let pushPx = 0
let returnShare = 1
let driftPxPerBeat = 0
let swayCyclesPerBeat = 0

export function setSwayMotion(push: number, slideBack: number, driftPerBeat: number, cyclesPerBeat: number): void {
  pushPx = push
  returnShare = slideBack
  driftPxPerBeat = driftPerBeat
  swayCyclesPerBeat = cyclesPerBeat
}

/**
 * The sway's clock is the music's TEMPO (`subscribeMusicTempo`, 60 BPM with
 * no beat or no music): each frame's beats advance the sway's phase by its
 * cycles per beat and the drift by its px per beat. Both are ACCUMULATED, so
 * a change of either setting changes the speed and never jumps the glaze.
 */
let swayPhase = 0
let driftedPx = 0

export function advanceSway(beats: number): void {
  // The soundscape's gust speeds both up and its lull slows them (`gustSpeed`), through what is
  // accumulated, so the glaze never jumps.
  const windBeats = beats * gustSpeed(performance.now() / 1000)
  swayPhase += windBeats * swayCyclesPerBeat * PERIODS_X[0]
  driftedPx += windBeats * driftPxPerBeat
}

/**
 * The snare's push along the gradient, in px for the nearest stack. Each HIT
 * of the wave's mix (`subscribeMusicMix`'s `onHit`, `GridWave.tsx`) moves the
 * stacks by the push at once: `1 - returnShare` of it is KEPT for good, and
 * `returnShare` of it SLIDES BACK on the wave's own fall (`pulseCurve` over
 * `fallSec`, from the moment of the hit). A hit landing while earlier pushes
 * are still sliding adds its share to what is still sliding, and the sum
 * falls from there, so a return of 1 always ends exactly where the stacks
 * started, however close together the hits come.
 *
 * The return is timed by its own clock, not by the wave's response. Reading
 * the response tied the slide back to the music: a hit arriving before the
 * response had fallen banked whatever had not yet slid back, and with hits
 * closer together than the fall (any busy snare, any band mix) that was
 * nearly all of it, so the stacks pushed on endlessly at any return.
 */
let keptPx = 0
let slidingPx = 0
let slideStartMs = 0
let fallSec = 0
let fallShape = 0

/** The wave's fall, which the slide back follows. */
export function setSwayReturnFall(sec: number, shape: number): void {
  fallSec = sec
  fallShape = shape
}

function slidingNowPx(nowMs: number): number {
  if (slidingPx === 0) return 0
  return slidingPx * (fallSec > 0 ? pulseCurve((nowMs - slideStartMs) / 1000 / fallSec, fallShape) : 0)
}

/** A hit of the wave's mix: pushes the stacks by the signed push (positive forward, negative in reverse). */
export function swaySnareHit(nowMs: number = performance.now()): void {
  const push = pushPx
  keptPx += push * (1 - returnShare)
  slidingPx = slidingNowPx(nowMs) + push * returnShare
  slideStartMs = nowMs
}

/**
 * The glare's vanishing point travels round its resting place on stacked
 * circles (`poleOrbitOffset`): its radius as a share of the point's distance,
 * and how far round it has come, counted in turns of the largest circle and
 * advanced by the music's beats (`advancePoleOrbit`, fed from
 * `subscribeMusicTempo`, 60 BPM while there is no beat). Read by
 * the shader canvas when it draws, which the sway loop asks for each frame,
 * so the orbit adds no loop of its own.
 */
let orbitShare = 0
let orbitRate = 0
let orbitTurns = 0

export function setPoleOrbit(share: number, turnsPerBeat: number): void {
  orbitShare = share
  orbitRate = turnsPerBeat
}

/** Puts the orbit back at its start, for a reader that aligns it to the beat from here. */
export function restartPoleOrbit(): void {
  orbitTurns = 0
}

export function advancePoleOrbit(beats: number): void {
  // Kept within one turn so the phase never loses precision.
  orbitTurns = (orbitTurns + beats * gustSpeed(performance.now() / 1000) * orbitRate) % 1
}

/** The orbit now: its radius share and where on its disc the point is. */
export function poleOrbitAt(): { share: number; offset: { x: number; y: number } } {
  return { share: orbitShare, offset: poleOrbitOffset(orbitTurns) }
}

/** `value` wrapped into [-period/2, period/2). */
export function wrapToPeriod(value: number, period: number): number {
  if (!(period > 0)) return 0
  return value - period * Math.floor(value / period + 0.5)
}

/**
 * How wide the music's breath makes the sway (`breathScales`): set each frame
 * by the visualizer scene, which reads the bass, and 1 (the music's usual
 * level) wherever no scene is up, so the glaze outside the visualizer sways
 * at its set width and follows no detection.
 */
let breathAmplitude = 1

export function setSwayBreath(amplitude: number): void {
  breathAmplitude = amplitude
}

/** Moves every registered layer to where the sway has got to (`advanceSway`), widened by the breath (`setSwayBreath`). Called by `VisualizerGlaze` on each tempo frame. */
export function applySway(nowMs: number = performance.now()): void {
  const phaseSec = swayPhase
  const amplitudePx = rangePx * breathAmplitude
  const pushedPx = keptPx + slidingNowPx(nowMs)
  for (const layer of layers) {
    const { x, y } = swayOffset(layer.index, layer.depth, phaseSec, amplitudePx)
    if (layer.linear === null) {
      if (layer.element) layer.element.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`
      continue
    }
    // The gradient's direction on screen (CSS angles run clockwise from up; y points down).
    const radians = (layer.linear.angleDeg * Math.PI) / 180
    const along = x * Math.sin(radians) - y * Math.cos(radians)
    const s = along + layer.depth * (driftedPx + pushedPx)
    if (layer.slide) {
      layer.slide(s)
      continue
    }
    if (layer.element) layer.element.style.transform = `translate3d(${wrapToPeriod(s, layer.linear.periodPx).toFixed(2)}px, 0, 0)`
  }
}
