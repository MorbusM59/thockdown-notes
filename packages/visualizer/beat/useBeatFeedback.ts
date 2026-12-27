/**
 * Hands the music's trackers (`sound/musicBeat.ts`), each block through its own mix, to the visualizer's blocks
 * (`@thockdown/look/visualizer`), each a CSS variable on the one element that
 * reads it (`shared/liveStyle.ts`, never `<html>`), already scaled by the block's
 * effect and turned over when that effect is negative, so CSS only reads it:
 *
 * - `--beat-caret`, the caret's DIP: while the flashing is matched to the
 *   music its own free cycle is held at its peak (`shared/caretBlink.ts`'s
 *   `setCaretBeatHeld` eases its hold to 1) and the value takes that share off its
 *   opacity. It follows no band and no detected hit: it is the flashing
 *   curve run on the music's counted beat (`subscribeMusicClock`), one minus
 *   the curve. It runs only while the matching is not off, and the hold
 *   is set only while that clock HAS a beat (music playing, a tempo found):
 *   at any other moment the caret runs its own cycle.
 * - `--beat-edge`, the opacity of the active editor's beat edge
 *   (`.editor-beat-edge`, shown and promoted under `html[data-beat-edge]`).
 * - `--beat-pane`, the opacity of the editor pane (the box outlines' copy, `.editor-beat-pane.has-grid`
 *   in the edit view and over the visualizer scene; shown and promoted under `html[data-beat-pane]`).
 * - `--beat-reader-text`, the factor on the alpha of the colors the active reader writes with
 *   (`.reader-text-layer`, under `html[data-beat-reader-text]`), from the layout's opacity toward full
 *   (`readerTextLift.ts`); a layout whose text is at full opacity already subscribes nothing.
 *
 * Outside the visualizer mode they follow the grid beat (`VisualizerSettings.grid`);
 * inside it, the mode's own edge and pane.
 *
 * An inverted block (a negative effect) rests at its full effect while music plays and a hit
 * takes it away; with nothing playing every block is off either way, so an
 * inverted one does not sit over the editor in silence. A block with no
 * effect subscribes nothing and keeps its ordinary look; the `<html>`
 * attributes change once when a block is switched, never per frame. The
 * layout's colours (`VisualizerColors`) are static between edits and are set once on
 * `<html>` (`--beat-edge-color`, `--beat-edge-spread`, `--beat-edge-blur`, `--beat-pane-color`).
 */

import { setGridWaveSettings } from '@thockdown/visualizer/visualizer/gridWaveTurn'
import { useEffect, useRef } from 'react'
import { blockOpacity, type VisualizerChannel, type VisualizerColors, type VisualizerSettings } from '@thockdown/look/visualizer'
import type { BeatSettings } from '../shared/beatSettings'
import { musicListening, subscribeMusicPlaying } from '@thockdown/visualizer/sound/musicListening'
import { setBeatVisualDelaySec, setBeatResponseHeadroomDb, setVisualizerTrackers, subscribeMusicClock, subscribeMusicMix, type FlashClock, type MusicClockSubscription } from '@thockdown/visualizer/sound/musicBeat'
import { useOutputDevice } from '../sound/outputDevice'
import { setSpectrumFall, setSpectrumStripRows } from '@thockdown/visualizer/visualizer/spectrumBands'
import { setSpectrumIncludesSoundscape } from '@thockdown/visualizer/visualizer/spectrumMix'
import { setLiveStyle } from '../shared/liveStyle'
import { setCaretBeatHeld } from '../shared/caretBlink'
import { canLiftReaderText, readerTextLift } from './readerTextLift'

type BlockName = 'edge' | 'pane' | 'reader-text'

/** A block's variable at a share shown (`blockOpacity`), null with no music; null removes it, which is the block off. */
type BlockValue = (share: number | null) => string | null

/** An opacity, quantized to the 1/255 an 8-bit color channel resolves: every step that can change a pixel, and nothing finer. */
const shownOpacity: BlockValue = (share) => {
  const steps = Math.round((share ?? 0) * 255)
  return steps <= 0 ? null : (steps / 255).toFixed(4)
}

type BlockSettings = VisualizerChannel

interface BlockSubscription<T> {
  update: (settings: T) => void
  unsubscribe: () => void
}

/** `present` says whether the block is showing (its `<html>` attribute); a band's is from the start. */
type Subscribe<T> = (settings: T, listener: (response: number) => void, present: (present: boolean) => void) => BlockSubscription<T>

const subscribeMix: Subscribe<VisualizerChannel> = (channel, listener, present) => {
  present(true)
  return subscribeMusicMix(channel, listener)
}

function useBeatBlock<T extends BlockSettings>(name: BlockName, channel: T, subscribeTo: Subscribe<T>, valueOf: BlockValue): void {
  const active = channel.effect !== 0
  // The latest channel, read by the subscription without re-creating it: a
  // slider moving retunes the band in place and keeps its measurements.
  const channelRef = useRef(channel)
  channelRef.current = channel
  const valueOfRef = useRef(valueOf)
  valueOfRef.current = valueOf
  const subscriptionRef = useRef<BlockSubscription<T> | null>(null)

  useEffect(() => {
    if (!active) return
    const variable = `--beat-${name}`
    const root = document.documentElement
    const attribute = `data-beat-${name}`
    const show = (response: number) => {
      // setLiveStyle skips a value equal to the last.
      setLiveStyle(variable, valueOfRef.current(musicListening().isPlaying ? blockOpacity(channelRef.current.effect, response) : null))
    }
    const subscription = subscribeTo(channelRef.current, show, (present) => root.toggleAttribute(attribute, present))
    subscriptionRef.current = subscription
    // An inverted block, which rests shown, has to be put back when the music
    // stops: a stop between hits leaves the response at 0, so nothing is
    // published.
    const unsubscribePlaying = subscribeMusicPlaying((playing) => {
      if (!playing) show(0)
    })
    return () => {
      subscriptionRef.current = null
      unsubscribePlaying()
      subscription.unsubscribe()
      setLiveStyle(variable, null)
      root.removeAttribute(attribute)
    }
  }, [name, active, subscribeTo])

  useEffect(() => {
    subscriptionRef.current?.update(channel)
  }, [channel])
}

/** A block that shows nothing: the reader's text where it is not drawn (the visualizer mode) or has nothing to gain. */
const OFF_CHANNEL: VisualizerChannel = { effect: 0, mix: { thump: 0, pierce: 0, tick: 0 }, shape: 0, fallSec: 1 }

/**
 * The caret's matched flashing (`--beat-caret`, see the header): `flash` is
 * null while the matching is off. One subscription for as long as it is on;
 * a new curve or matching retunes it in place.
 */
function useFlashBeat(flash: FlashClock | null): void {
  const flashRef = useRef(flash)
  flashRef.current = flash
  const subscriptionRef = useRef<MusicClockSubscription | null>(null)
  const active = flash !== null
  useEffect(() => {
    if (!active || !flashRef.current) return
    const subscription = subscribeMusicClock(flashRef.current, (response) => {
      // Quantized to the 1/255 an 8-bit colour channel resolves (as `useBeatBlock`).
      const steps = Math.round((musicListening().isPlaying ? response : 0) * 255)
      setLiveStyle('--beat-caret', steps <= 0 ? null : (steps / 255).toFixed(4))
    }, (present) => setCaretBeatHeld(present))
    subscriptionRef.current = subscription
    return () => {
      subscriptionRef.current = null
      subscription.unsubscribe()
      setLiveStyle('--beat-caret', null)
      setCaretBeatHeld(false)
    }
  }, [active])
  useEffect(() => {
    if (flash) subscriptionRef.current?.update(flash)
  }, [flash])
}

export function useBeatFeedback(settings: BeatSettings, visualizer: VisualizerSettings, colors: VisualizerColors, flash: FlashClock | null, isVisualizerMode: boolean, uiMode: 'light' | 'dark', readerTextAlpha: number): void {
  // Set before the blocks subscribe (effects run in order), so the first
  // analysis already listens to the trackers.
  const { trackers } = visualizer
  useEffect(() => setVisualizerTrackers(trackers), [trackers])
  // The caret's matching is its own switch (the flashing's matching), not
  // Grid Beat's: with both off nothing subscribes and the music is not analysed.
  useFlashBeat(flash)
  // The same two elements show the grid beat on the editor and the visualizer
  // mode's own edge and pane over its scene, each set of settings in its turn.
  const grid = visualizer.grid[uiMode]
  // Grid Beat has no switch of its own: a block whose effect is zero
  // subscribes nothing (`useBeatBlock`), so with all three at zero and the
  // visualizer mode down, only the caret's matching (above) can ask for the
  // analysis, and only while it is on.
  const shownEdge = isVisualizerMode ? visualizer.edge : grid.edge
  const shownPane = isVisualizerMode ? visualizer.pane[uiMode] : grid.editorPane
  const shownText = isVisualizerMode || !canLiftReaderText(readerTextAlpha) ? OFF_CHANNEL : grid.readerText
  useBeatBlock('edge', shownEdge, subscribeMix, shownOpacity)
  useBeatBlock('pane', shownPane, subscribeMix, shownOpacity)
  useBeatBlock('reader-text', shownText, subscribeMix, (share) => readerTextLift(readerTextAlpha, share))
  // Whether anything here reads the beat: the output device (whose delay
  // places it) is followed only then.
  const reading = isVisualizerMode || flash !== null || shownEdge.effect !== 0 || shownPane.effect !== 0 || shownText.effect !== 0
  const edgeSpreadPx = shownEdge.spreadPx
  const edgeBlurPx = shownEdge.blurPx
  const { edge: edgeColor, pane: paneColor, wave: waveColor, pulse: pulseColor, accent: accentColor, letterbox: letterboxColor } = colors
  const { waveBoxes, waveBeats, waveTurn, pulseSpeed, pulseHalfLifeSec, pulseFadeSec, pulseSoftness, pulseWidth, pulseWidthBoost, pulseBoost, thumperRest, thumperMax, thumperSpringHz, thumperDamping, cutoutRound, waveShape, waveFallSec, waveMix, glazeMix, swayPush, pulseMix } = visualizer.immersive
  const { shape: edgeShape, fallSec: edgeFallSec } = visualizer.edge
  useEffect(() => setGridWaveSettings({ waveTurn, waveBoxes, waveBeats, pulseSpeed, pulseHalfLifeSec, pulseFadeSec, waveShape, waveFallSec, waveMix, glazeMix, glazePushes: swayPush !== 0, pulseMix, edgeShape, edgeFallSec, cutoutRound, pulseColor, waveColor, pulseSoftness, pulseWidth, pulseWidthBoost, pulseBoost, thumperRest, thumperMax, thumperSpringHz, thumperDamping }), [waveTurn, waveBoxes, waveBeats, pulseSpeed, pulseHalfLifeSec, pulseFadeSec, waveShape, waveFallSec, waveMix, glazeMix, swayPush, pulseMix, edgeShape, edgeFallSec, cutoutRound, pulseColor, waveColor, pulseSoftness, pulseWidth, pulseWidthBoost, pulseBoost, thumperRest, thumperMax, thumperSpringHz, thumperDamping])
  const { spectrumDelaySec, spectrumGravity, crestDelaySec, crestFallReduction, spectrumStripRows } = visualizer.immersive
  useEffect(() => setSpectrumStripRows(spectrumStripRows), [spectrumStripRows])
  const { spectrumSoundscape } = visualizer
  useEffect(() => setSpectrumIncludesSoundscape(spectrumSoundscape), [spectrumSoundscape])
  useEffect(() => setSpectrumFall({ delaySec: spectrumDelaySec, gravity: spectrumGravity, crestDelaySec, crestFallReduction }), [spectrumDelaySec, spectrumGravity, crestDelaySec, crestFallReduction])
  useEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--beat-edge-color', edgeColor)
    root.setProperty('--beat-edge-spread', `${edgeSpreadPx}px`)
    root.setProperty('--beat-edge-blur', `${edgeBlurPx}px`)
    root.setProperty('--beat-pane-color', paneColor)
    root.setProperty('--visualizer-wave-color', waveColor)
    root.setProperty('--visualizer-wave-boxes', String(waveBoxes))
    root.setProperty('--visualizer-pulse-color', pulseColor)
    // Empty means "follow the theme": the property is removed so the CSS
    // fallback (the caret, the zone colours) applies.
    if (accentColor) root.setProperty('--visualizer-accent-color', accentColor)
    else root.removeProperty('--visualizer-accent-color')
    if (letterboxColor) root.setProperty('--visualizer-letterbox-color', letterboxColor)
    else root.removeProperty('--visualizer-letterbox-color')
  }, [edgeColor, edgeSpreadPx, edgeBlurPx, paneColor, waveColor, waveBoxes, pulseColor, accentColor, letterboxColor])
  const device = useOutputDevice(reading)
  const delayMs = settings.delayMsByDevice[device] ?? 0
  useEffect(() => setBeatVisualDelaySec(delayMs / 1000), [delayMs])
  useEffect(() => setBeatResponseHeadroomDb(visualizer.responseDb), [visualizer.responseDb])
}
