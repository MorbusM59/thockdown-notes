/**
 * The visualizer mode's scene (F5), drawn over the active slot in place of
 * its note: a grid of square boxes framing the empty scene's tumbling solid,
 * the music's spectrum along the bottom, its estimated semitone notes above it and
 * what is playing along the top. Where everything goes is
 * `visualizerLayout.ts`; the spectrum reads `spectrumBands.ts` and
 * `spectrumTap.ts`, while the time-indexed semitone score is prepared by
 * `musicSemitoneScore.ts`; the glaze's sway is
 * `parallaxSway.ts`, moved from this scene's frame loop because this is
 * where the music is read.
 *
 * Colours are the editor's own: the top strip on the top area's box
 * background, the spectrum strip on the bottom area's, the middle and every
 * letter's box on the regular one, and lit boxes (spectrum bars, peaks, the
 * progress track) in the caret's box colour. The grid lines are the editor's
 * own two layers at a square pitch, and the outline layer is what the beat
 * pane copies (`gridOutlineRef`), so the beat's grid flash lands on these
 * boxes.
 *
 * ONE FRAME LOOP, while the scene is mounted: it reads the spectrum
 * analysers and latest semitone score, moves the bars and key lights, draws
 * them into canvases only when a box actually changed,
 * says when the playhead crosses into another box (the gap itself is state,
 * so React draws it and a re-render cannot leave it stale),
 * and widens the glaze's sway with the bass. Once nothing is heard and every
 * bar has fallen, a frame only asks whether anything is heard again and where
 * the playhead is (a seek while paused announces itself nowhere); with the OS
 * asking for reduced motion the loop then stops altogether until the music
 * plays again. A hidden window gets no animation frames at all.
 */

import { pointInElement } from '@thockdown/interaction/screenFrame'
import { flushSync } from 'react-dom'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { musicListening, subscribeMusicPlaying } from '../sound/musicListening'
import { subscribeMusicMix, subscribeMusicSemitoneScore } from '../sound/musicBeat'
import { MUSIC_SEMITONE_CONFIRM_SEC } from '../sound/musicSemitoneScore'
import { readNowPlaying, subscribeNowPlaying, type NowPlaying } from '../sound/nowPlaying'
import { songAlbumText, songArtistText, songTitleText } from '../shared/audioPlayer'
import {
  SemitoneActivityFilter,
  SemitoneFade,
  SpectrumBallistics,
  readSpectrumStripRows,
  subscribeSpectrumStripRows,
  litRows,
  semitoneLoudnessOffsetDb,
  semitoneShare,
  bassBandCount,
  bassPower,
  logBandEdges,
} from './spectrumBands'
import { GridWave } from './GridWave'
import { SongList } from './SongList'
import { readPanelsShown, setPanelsShown, subscribePanelsShown } from './panelsShown'
import { hitFrame } from './hitFrame'
import { useGlyphOffset } from './glyphCentering'
import { readSoundstageControls, subscribeSoundstageControls } from '../sound/soundstageControls'
import { useOrbGestures, type OrbGestures } from './orbGestures'
import { useTwoFingerGestures, type TwoFingerGestures } from './twoFingerGestures'
import { FACTORY_SOUNDSTAGE_IDS } from '../shared/soundstages'
import { CUSTOM_SOLID_INDEX, RHOMBIC_SOLID_INDEX, solidSeed } from '../editor/EmptyStateScene'
import { BucketList } from './BucketList'
import { PoolFilter } from './PoolFilter'
import { BarEndGlyphs, LevelBars } from './LevelBars'
import { CutoutGlyphBox } from './CutoutGlyphBox'
import { CursorIdle } from './CursorIdle'
import { dropWideGlyphs } from './cellGlyphs'
import { pulseAmount, subscribePulseHits } from './pulseHits'
import { SolidCanvas, type SolidThump } from '../editor/SolidCanvas'
import { readGridWaveSettings, subscribeGridWaveSettings } from './gridWaveTurn'
import { useBoxBevelImages } from '../shared/boxBevelStore'
import { cutoutClosure, gridOutlineMask, type CutoutRing } from './cutoutRing'
import { MusicBreath, breathScales, setSwayBreath } from './parallaxSway'
import {
  computeVisualizerLayout,
  fitVisualizerBox,
  creditsLine,
  type RowText,
  fitToRow,
  playheadColumn,
  progressPress,
  songListArea,
  bucketListArea,
  poolFilterArea,
  levelBarsArea,
  progressBarArea,
  ROW_INSET_BOXES,
  trackSpan,
  type VisualizerLayout,
} from './visualizerLayout'

/** The empty state's diameter (`--circle-diameter`, editor.css), which the cutout matches. */
const EMPTY_SCENE_DIAMETER_PX = 220

/** The longest step a frame may take, so a frame after a stall does not drop every bar at once. */
const MAX_FRAME_SEC = 0.1

export type VisualizerSceneProps = {
  /** The scene's box, this wide and this tall: Soundkeeper > Visualization (its font)'s box size (`shared/visualizerFont.ts`'s `visualizerBoxPx`). */
  boxPx: number
  fontFamily: string
  fontSizePx: number
  /** Passed to the cutout's SolidCanvas (`maxPixelRatio`). */
  solidMaxPixelRatio?: number
  /**
   * How many screen pixels one of the page's CSS pixels covers when the host
   * draws the whole page at reduced resolution and scales it up (the phone's
   * x n mode). The box and its font are fitted to the screen as at x1 and
   * kept in the page's pixels, so on screen they are n times larger and n
   * times fewer fit; the cutout keeps its x1 size on screen. 1 when absent.
   */
  pixelScale?: number
  /** The empty scene's seed (EmptyStateScene.ts), whose tumble the cutout's solid takes; the solid itself names the music's EQ preset. */
  sceneSeed: string
  /** The grid outline layer, for the beat pane's copy (useBeatGridMirror.ts). */
  gridOutlineRef: (element: HTMLDivElement | null) => void
  /**
   * Leaves the visualizer: the same toggle as F5 (App.tsx's `toggleVisualizerMode`),
   * pressed on the exit box. Absent, there is no exit box: the phone leaves
   * by the system's back gesture instead.
   */
  onExit?: () => void
  /**
   * What a finger on the orb (the cutout) does: a tap and four
   * swipes (`orbGestures.ts`), supplied by the phone. Absent, the cutout
   * keeps the desktop's presses: a left press steps the soundstage forward,
   * a right press back.
   */
  orbGestures?: OrbGestures
  /** Two fingers on the scene, a twist or a pinch (`twoFingerGestures.ts`), supplied by the phone. */
  twoFingers?: TwoFingerGestures
}

/** The hooks' stand-in while the scene keeps the desktop's presses. */
const NO_ORB_GESTURES: OrbGestures = { tap: () => {}, swipe: () => {} }

/** Which quarter of the spectrum a point `across` it (0..1) lies in: the outer two, or the centre half. */
function spectrumZone(across: number): 'left' | 'centre' | 'right' {
  return across < 0.25 ? 'left' : across > 0.75 ? 'right' : 'centre'
}

// The spectrum in quarters: a tap on the outer right or left quarter is the
// next or previous song, a tap on the centre half shows or hides the panels;
// a swipe from the centre half into the right or left quarter likes the
// playing song one step more or less.
const SPECTRUM_GESTURES: OrbGestures = {
  tap: ({ from }) => {
    const zone = spectrumZone(from)
    if (zone === 'centre') setPanelsShown(!readPanelsShown())
    else readNowPlaying().jumpSong(zone === 'right' ? 1 : -1)
  },
  swipe: (direction, { from, to }) => {
    if (direction !== 'left' && direction !== 'right') return
    if (spectrumZone(from) !== 'centre' || spectrumZone(to) !== direction) return
    const { song, likeSong } = readNowPlaying()
    if (song && likeSong) likeSong(song.id, direction === 'right' ? 1 : -1)
  },
}

/** The lit runs of the track: all of it, or the boxes before and after `gap`. */
function trackRuns(track: { first: number; count: number }, gap: number | null): Array<{ first: number; count: number }> {
  const end = track.first + track.count
  const runs = gap === null || gap < track.first || gap >= end
    ? [track]
    : [{ first: track.first, count: gap - track.first }, { first: gap + 1, count: end - gap - 1 }]
  return runs.filter((run) => run.count > 0)
}

function useBoxSize(element: HTMLElement | null): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!element) return
    // flushSync: the observer reports before the frame paints, and an
    // ordinary update from here is applied after it, so a resize (the page
    // zoom of double size mode above all) painted one frame of the old
    // layout at the new size. Committed here, the new layout is that frame.
    // An unchanged size bails out of the render as usual.
    const observer = new ResizeObserver(() => flushSync(() => setSize({ width: element.clientWidth, height: element.clientHeight })))
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return size
}

/** Boxes behind one row's runs of text: one per character, a space's included. */
function LetterBoxes({ runs, row, layout }: { runs: RowText[]; row: number; layout: VisualizerLayout }) {
  const { boxPx, originXPx, originYPx } = layout
  return (
    <>
      {runs.map((run) => (
        <div
          key={run.column}
          className="visualizer-letter-box"
          style={{ left: originXPx + run.column * boxPx, top: originYPx + row * boxPx, width: Array.from(run.text).length * boxPx, height: boxPx }}
        />
      ))}
    </>
  )
}

function Letters({ runs, row, layout }: { runs: RowText[]; row: number; layout: VisualizerLayout }) {
  const { boxPx, originXPx, originYPx } = layout
  return (
    <>
      {runs.flatMap((run) => Array.from(run.text).map((char, index) => (char === ' ' ? null : (
        <div
          key={run.column + index}
          className="visualizer-letter"
          style={{ left: originXPx + (run.column + index) * boxPx, top: originYPx + row * boxPx, width: boxPx, height: boxPx, lineHeight: `${boxPx}px` }}
        >
          {char}
        </div>
      ))))}
    </>
  )
}

/**
 * The solid's thump: on each hit the centre pulse sets off on (the pulse's
 * mix, `pulseHits.ts`), the solid is kicked toward the Thumper's max size
 * (`thumperMax`, a share of its resting size, scaled by the hit as the
 * pulse's signal boost says) and a damped spring brings it back to rest
 * (`editor/solidSpring.ts`), so the solid's beat and the ring leaving it are
 * one event. Only the solid grows, inside its canvas (`SolidCanvas.tsx`); the
 * stripes keep their scale.
 */
function subscribeSolidThump(listener: (thump: SolidThump) => void): () => void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  return subscribePulseHits((strength) => {
    if (reducedMotion.matches) return
    const { pulseBoost, thumperMax, thumperSpringHz, thumperDamping } = readGridWaveSettings()
    listener({ kick: pulseAmount(strength, pulseBoost) * (thumperMax - 1), springHz: thumperSpringHz, damping: thumperDamping })
  })
}

/** The breath below which the sway's width is its resting one: the last of it moves a layer by well under a pixel. */
const SETTLED_BREATH = 0.002

function readSong(): NowPlaying['song'] {
  return readNowPlaying().song
}

function readThumperRest(): number {
  return readGridWaveSettings().thumperRest
}

export function VisualizerScene({ boxPx: readerBoxPx, fontFamily, fontSizePx: readerFontSizePx, sceneSeed, gridOutlineRef, onExit, orbGestures, twoFingers, solidMaxPixelRatio, pixelScale = 1 }: VisualizerSceneProps) {
  const [scene, setScene] = useState<HTMLDivElement | null>(null)
  const { width, height } = useBoxSize(scene)
  const cutoutPx = EMPTY_SCENE_DIAMETER_PX / pixelScale
  const { boxPx, fontSizePx } = fitVisualizerBox(width * pixelScale, height * pixelScale, readerBoxPx, readerFontSizePx, EMPTY_SCENE_DIAMETER_PX)
  const bevel = useBoxBevelImages(boxPx, boxPx)
  const bottomRowsAsked = useSyncExternalStore(subscribeSpectrumStripRows, readSpectrumStripRows)
  const layout = useMemo(() => computeVisualizerLayout(width, height, boxPx, cutoutPx, bottomRowsAsked), [width, height, boxPx, cutoutPx, bottomRowsAsked])
  const { columns, originXPx, originYPx, stripRows, bottomStripRow, spectrumRow, spectrumRows, chromaRow, cutout } = layout
  const cutoutRound = useSyncExternalStore(subscribeGridWaveSettings, readCutoutRound)
  const thumperRest = useSyncExternalStore(subscribeGridWaveSettings, readThumperRest)
  const songArea = useMemo(() => songListArea(layout), [layout])
  const bucketArea = useMemo(() => bucketListArea(layout), [layout])
  const filterArea = useMemo(() => poolFilterArea(layout), [layout])
  const levelArea = useMemo(() => levelBarsArea(layout), [layout])
  const progressArea = useMemo(() => progressBarArea(layout), [layout])
  const progressColumns = progressArea?.columns ?? 0

  // The song alone: a volume step or a change of the pool draws nothing here.
  const song = useSyncExternalStore(subscribeNowPlaying, readSong)
  const glyphFont = `${fontSizePx}px ${fontFamily}`
  // The top strip's rows (credits, progress track, title) keep one empty box
  // from each screen edge: they span the columns between, from column 1.
  const rowColumns = Math.max(0, columns - 2 * ROW_INSET_BOXES)
  const titleText = song ? fitToRow(dropWideGlyphs(songTitleText(song), glyphFont), rowColumns) : ''
  const title: RowText[] = titleText.length > 0 ? [{ column: ROW_INSET_BOXES, text: titleText }] : []
  const credits = (song ? creditsLine(dropWideGlyphs(songArtistText(song), glyphFont), dropWideGlyphs(songAlbumText(song), glyphFont), rowColumns) : [])
    .map((run) => ({ ...run, column: run.column + ROW_INSET_BOXES }))

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  // The spectrum meter of the last layout, which the next one carries on from.
  const meterRef = useRef<SpectrumBallistics | null>(null)
  const chromaCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const [gapColumn, setGapColumn] = useState<number | null>(null)

  // The frame loop. Rebuilt when the layout changes, since the number of
  // bands is the number of columns and the canvas is sized to the strip.

  // A layout effect, and the first draw made in it: rebuilding resizes (and
  // so clears) the canvas, and a passive effect runs after the frame paints,
  // which showed a frame of the old strip, then an empty one. The meter
  // carries on from the last one's bars (`continuing`), so the new strip's
  // first frame is the spectrum where it stood.
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!scene || columns <= 0) return
    const edges = logBandEdges(columns)
    const bassBands = bassBandCount(edges)
    const tap = spectrumRows > 0 ? musicListening().createSpectrum(edges) : null
    tap?.start()
    const meter = SpectrumBallistics.continuing(meterRef.current, columns)
    meterRef.current = meter
    const levels = new Float32Array(columns)
    const drawnLit = new Int16Array(columns).fill(-1)
    const drawnPeak = new Int16Array(columns).fill(-1)
    const chromaCanvas = chromaCanvasRef.current
    const chromaContext = chromaCanvas?.getContext('2d') ?? null
    const semitoneMeter = chromaContext ? new SemitoneFade(columns) : null
    const semitoneTargets = semitoneMeter ? new Float32Array(columns) : null
    const normalizedSemitoneLevels = semitoneMeter ? new Float32Array(columns) : null
    const normalizedSemitoneAfterLevels = semitoneMeter ? new Float32Array(columns) : null
    const semitoneActivity = semitoneMeter ? new SemitoneActivityFilter(columns, MUSIC_SEMITONE_CONFIRM_SEC) : null
    const drawnSemitones = new Int16Array(columns).fill(-1)
    const breath = new MusicBreath()
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const context = canvas?.getContext('2d') ?? null
    const dpr = window.devicePixelRatio || 1
    let semitoneTime = NaN
    let semitoneAt: Float32Array | null = null
    let semitoneAfter: Float32Array | null = null
    let semitonePeak = 1
    const unsubscribeSemitoneScore = semitoneActivity
      ? subscribeMusicSemitoneScore(columns, (timeSec, at, after, peak) => {
          semitonePeak = peak
          if (!Number.isFinite(timeSec) || !at || !after) {
            semitoneTime = NaN
            semitoneAt = null
            semitoneAfter = null
            semitoneActivity.reset()
            return
          }
          if (Number.isFinite(semitoneTime) && (timeSec <= semitoneTime || timeSec - semitoneTime > 0.1)) {
            semitoneActivity.reset()
          }
          semitoneTime = timeSec
          semitoneAt = at
          semitoneAfter = after
        })
      : null
    const transientBand = semitoneActivity
      ? subscribeMusicMix(
          { mix: { thump: 1, pierce: 1, tick: 0 }, shape: 1, fallSec: 0 },
          () => {},
          (strength, timeSec) => semitoneActivity.recordTransient(timeSec, strength),
        )
      : null
    let activityTrackUrl = musicListening().trackUrl
    if (canvas) {
      canvas.width = Math.round(columns * boxPx * dpr)
      canvas.height = Math.round(spectrumRows * boxPx * dpr)
    }
    if (chromaCanvas) {
      chromaCanvas.width = Math.round(columns * boxPx * dpr)
      chromaCanvas.height = Math.round(boxPx * dpr)
    }

    // The accent colour (the layout's own, or the caret's when it has none, as
    // `.visualizer-lit` does in CSS), read off the scene and again whenever
    // the shell's or the root's variables are rewritten (a layout or a
    // settings change), never per frame.
    const shell = scene.closest<HTMLElement>('.app-shell') ?? scene
    let accentColor = ''
    const readColor = () => {
      const style = getComputedStyle(scene)
      accentColor = style.getPropertyValue('--visualizer-accent-color').trim() || style.getPropertyValue('--color-caret').trim()
      drawnLit.fill(-1)
      drawnSemitones.fill(-1)
    }
    readColor()
    const restyle = new MutationObserver(readColor)
    restyle.observe(shell, { attributes: true, attributeFilter: ['style'] })
    restyle.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })

    // The gap is React's to draw (`gapColumn`); the loop only says when the
    // playhead has crossed into another box, which is seconds apart.
    const moveGap = () => {
      const duration = musicListening().currentDurationSec
      setGapColumn(readNowPlaying().song ? playheadColumn(progressColumns, musicListening().currentTime, duration) : null)
    }

    const draw = () => {
      if (context && canvas) {
        let changed = false
        for (let band = 0; band < columns; band += 1) {
          const lit = litRows(meter.levels[band], spectrumRows)
          const peak = litRows(meter.peaks[band], spectrumRows)
          if (lit !== drawnLit[band] || peak !== drawnPeak[band]) {
            changed = true
            drawnLit[band] = lit
            drawnPeak[band] = peak
          }
        }
        if (changed) {
          context.setTransform(dpr, 0, 0, dpr, 0, 0)
          context.clearRect(0, 0, columns * boxPx, spectrumRows * boxPx)
          context.fillStyle = accentColor
          // Row k from the bottom (0-based) of a strip n rows tall is drawn
          // at 1 - k/(n+1), so a bar fades towards the top; the peak, the box
          // that lingers, is drawn whole. Each row at that row's alpha.
          for (let row = 0; row < spectrumRows; row += 1) {
            context.globalAlpha = 0.5 - row / (2 * spectrumRows)
            const y = (spectrumRows - 1 - row) * boxPx
            // Adjacent lit boxes of a row are one rectangle, so a row costs
            // one fill per run of bars rather than one per box.
            let runStart = -1
            for (let band = 0; band <= columns; band += 1) {
              const lit = band < columns && row < drawnLit[band] && row !== Math.max(drawnLit[band], drawnPeak[band]) - 1
              if (lit && runStart < 0) runStart = band
              else if (!lit && runStart >= 0) {
                context.fillRect(runStart * boxPx, y, (band - runStart) * boxPx, boxPx)
                runStart = -1
              }
            }
          }
          context.globalAlpha = 1
          for (let band = 0; band < columns; band += 1) {
            const top = Math.max(drawnLit[band], drawnPeak[band])
            if (top > 0) context.fillRect(band * boxPx, (spectrumRows - top) * boxPx, boxPx, boxPx)
          }
        }
      }

      if (chromaContext && semitoneMeter && chromaCanvas) {
        let changed = false
        for (let boxIndex = 0; boxIndex < columns; boxIndex += 1) {
          const alpha = Math.round(semitoneMeter.levels[boxIndex] * 255)
          if (alpha !== drawnSemitones[boxIndex]) {
            changed = true
            drawnSemitones[boxIndex] = alpha
          }
        }
        if (!changed) return
        chromaContext.setTransform(dpr, 0, 0, dpr, 0, 0)
        chromaContext.clearRect(0, 0, columns * boxPx, boxPx)
        chromaContext.fillStyle = accentColor
        for (let boxIndex = 0; boxIndex < columns; boxIndex += 1) {
          const alpha = drawnSemitones[boxIndex]
          if (alpha === 0) continue
          chromaContext.globalAlpha = alpha / 255
          chromaContext.fillRect(boxIndex * boxPx, 0, boxPx, boxPx)
        }
        chromaContext.globalAlpha = 1
      }
    }

    let frame: number | null = null
    let lastMs = NaN
    // Since when nothing here has moved (`atRest`), or null.
    let restingSince: number | null = null
    const atRest = () => !musicListening().isPlaying && !tap?.hearing && meter.isAtRest() && (!semitoneMeter || semitoneMeter.isAtRest())
    const tick = (nowMs: number) => {
      frame = null
      if (restingSince !== null) {
        if (atRest()) {
          moveGap()
          if (reducedMotion.matches) return
          frame = requestAnimationFrame(tick)
          return
        }
        // The breath heard silence meanwhile.
        breath.step(0, (nowMs - restingSince) / 1000)
        restingSince = null
        lastMs = NaN
      }
      const dt = Number.isNaN(lastMs) ? 0 : Math.min(MAX_FRAME_SEC, (nowMs - lastMs) / 1000)
      lastMs = nowMs
      if (tap) {
        tap.sample(nowMs / 1000, levels)
        meter.step(levels, dt)
      }
      const trackUrl = musicListening().trackUrl
      if (trackUrl !== activityTrackUrl) {
        activityTrackUrl = trackUrl
        semitoneTime = NaN
        semitoneAt = null
        semitoneAfter = null
        semitoneActivity?.reset()
      }
      if (semitoneAt && semitoneAfter && Number.isFinite(semitoneTime) && semitoneMeter && semitoneTargets) {
        if (
          !normalizedSemitoneLevels ||
          !normalizedSemitoneAfterLevels
        ) {
          throw new Error('Semitone rendering started without its score buffers')
        }
        const normalizationDb = Number.isFinite(semitonePeak) ? semitoneLoudnessOffsetDb(semitonePeak) : 0
        for (let boxIndex = 0; boxIndex < columns; boxIndex += 1) {
          normalizedSemitoneLevels[boxIndex] = semitoneAt[boxIndex] + normalizationDb
          normalizedSemitoneAfterLevels[boxIndex] = semitoneAfter[boxIndex] + normalizationDb
        }
        const activeLevels =
          semitoneActivity?.step(normalizedSemitoneLevels, normalizedSemitoneAfterLevels, semitoneTime) ??
          normalizedSemitoneLevels
        for (let boxIndex = 0; boxIndex < columns; boxIndex += 1) {
          semitoneTargets[boxIndex] = semitoneShare(activeLevels[boxIndex])
        }
      } else {
        semitoneTargets?.fill(0)
      }
      if (semitoneMeter && semitoneTargets) semitoneMeter.step(semitoneTargets, dt)
      draw()
      moveGap()
      setSwayBreath(breathScales(breath.step(tap ? bassPower(levels, bassBands) : 0, dt)).amplitude)
      if (atRest() && breath.value < SETTLED_BREATH) restingSince = nowMs
      frame = requestAnimationFrame(tick)
    }
    const wake = () => {
      if (frame === null) frame = requestAnimationFrame(tick)
    }
    draw()
    wake()
    const unsubscribePlaying = subscribeMusicPlaying(wake)
    const unsubscribeSong = subscribeNowPlaying(wake)
    reducedMotion.addEventListener('change', wake)

    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      // Outside the scene the glaze sways at its set width (`setSwayBreath`).
      setSwayBreath(1)
      tap?.stop()
      restyle.disconnect()
      unsubscribePlaying()
      unsubscribeSong()
      unsubscribeSemitoneScore?.unsubscribe()
      transientBand?.unsubscribe()
      reducedMotion.removeEventListener('change', wake)
    }
  }, [scene, columns, progressColumns, spectrumRows, boxPx, chromaRow])

  const handleProgressPress = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const column = Math.floor(pointInElement(event.currentTarget, event.clientX, event.clientY).x / boxPx)
    const press = progressPress(progressColumns, column)
    if (press.kind === 'previous') readNowPlaying().jumpSong(-1)
    else if (press.kind === 'next') readNowPlaying().jumpSong(1)
    else if (press.kind === 'seek') musicListening().setCurrentTimeFraction(press.fraction)
  }, [boxPx, progressColumns])

  const box = boxPx
  // The cutout covers the inside of its boxes: a box's first pixel row and
  // column are the grid line it shares with the box before, so the cutout
  // starts one pixel in and is one pixel smaller, leaving that line drawn.
  const cutoutRect = {
    left: originXPx + cutout.column * box + 1,
    top: originYPx + cutout.row * box + 1,
    size: Math.max(0, cutout.size * box - 1),
  }
  // The grid closes around the cutout (cutoutRing.ts): every grid layer
  // has a hole there, and with a rounded face the two line kinds bend round
  // it as rings. The outline grid's hole and ring are also on its inline
  // style, so the beat pane's copy of it (useBeatGridMirror.ts, drawn above
  // the scene) leaves the cutout alone and draws the same ring.
  const closure = cutout.size > 0 ? cutoutClosure(cutoutRect, cutoutRound) : null
  const outlineRing = closure?.outlineRing ?? null
  const outlineGridStyle: CSSProperties = {
    '--grid-outline-tile': bevel.tile,
    '--box-shading': bevel.shading,
    backgroundPosition: `${originXPx + 1}px ${originYPx + 1}px`,
    ...gridOutlineMask(`${box}px ${box}px`, `${originXPx + 1}px ${originYPx + 1}px`, closure?.holeShape ?? null),
    ...(outlineRing ? {
      '--grid-ring-mask': outlineRing.mask,
      '--grid-ring-left': `${outlineRing.left}px`,
      '--grid-ring-top': `${outlineRing.top}px`,
      '--grid-ring-size': `${outlineRing.size}px`,
    } : {}),
  } as CSSProperties
  // The grid-line layer needs the hole only when the rings replace the
  // straight lines; at roundness 0 the cutout covers it, as it always did.
  const gridLinesHole: CSSProperties = closure?.gridRing ? closure.hole : {}
  const track = trackSpan(progressColumns)
  const progressLeftPx = originXPx + (progressArea?.column ?? 0) * box
  const rowTop = (row: number) => originYPx + row * box
  const glyphOffset = useGlyphOffset(fontFamily, fontSizePx, box)
  const style = {
    '--editor-cell-width': `${box}px`,
    '--editor-line-height': `${box}px`,
    '--visualizer-font': fontFamily,
    '--visualizer-font-size': `${fontSizePx}px`,
    '--visualizer-glyph-dx': `${glyphOffset.dx}px`,
    '--visualizer-glyph-dy': `${glyphOffset.dy}px`,
  } as CSSProperties

  const panelsShown = useSyncExternalStore(subscribePanelsShown, readPanelsShown)
  // The solid in the cutout names the music's soundstage (shared/soundstages.ts):
  // a Platonic solid per factory stage, the stella octangula for a custom one.
  // A left press steps to the next factory stage, a right press back.
  const soundstage = useSyncExternalStore(subscribeSoundstageControls, readSoundstageControls)
  // Crisp is a rhombic dodecahedron, a custom stage the stella octangula; the other factory stages keep their Platonic solids in order.
  const solidIndex = soundstage.solid === 'custom'
    ? CUSTOM_SOLID_INDEX
    : soundstage.solid === 'crisp'
      ? RHOMBIC_SOLID_INDEX
      : FACTORY_SOUNDSTAGE_IDS.filter((id) => id !== 'crisp').indexOf(soundstage.solid)
  const solid = solidSeed(sceneSeed, solidIndex)
  const orbHandlers = useOrbGestures(orbGestures ?? NO_ORB_GESTURES)
  useTwoFingerGestures(twoFingers ? scene : null, '.visualizer-cutout', twoFingers)
  // The spectrum takes presses by the orb's rules (SPECTRUM_GESTURES): its
  // centre tap is the one way a finger has to show or hide the panels, as
  // Escape does (panelsShown.ts); likes go through NowPlaying's `likeSong`.
  const spectrumHandlers = useOrbGestures(SPECTRUM_GESTURES)
  const orbPresses = orbGestures
    ? { ...orbHandlers, className: 'visualizer-cutout is-touch-orb', 'data-secondary-press': 'none' as const, onContextMenu: (event: ReactMouseEvent) => event.preventDefault() }
    : {
      className: 'visualizer-cutout',
      onClick: () => soundstage.step(1),
      onContextMenu: (event: ReactMouseEvent) => {
        event.preventDefault()
        soundstage.step(-1)
      },
      'data-secondary-press': 'action' as const,
    }
  return (
    <div ref={setScene} className={panelsShown ? 'visualizer-scene' : 'visualizer-scene is-panels-hidden'} tabIndex={-1} data-visualizer-scene="" style={style}>
      {width > 0 && (
        <>
          <div className="visualizer-strip is-top" style={{ height: rowTop(stripRows) }} />
          <div className="visualizer-strip is-hole-fill" style={{ top: rowTop(stripRows), height: rowTop(bottomStripRow) - rowTop(stripRows) }} />
          <div className="visualizer-strip is-middle" style={{ top: rowTop(stripRows), height: rowTop(bottomStripRow) - rowTop(stripRows) }} />
          <div className="visualizer-strip is-bottom" style={{ top: rowTop(bottomStripRow) }} />

          {progressArea && progressColumns >= 2 && (
            <>
              {/* The track is drawn as the lit runs either side of the
                  playhead's box, so that box is truly missing: painting the
                  strip's colour over a lit track let the caret colour show
                  through wherever the strip's colour is translucent. */}
              {trackRuns(track, gapColumn).map((run) => (
                <div key={run.first} className="visualizer-lit" style={{ left: progressLeftPx + run.first * box, top: rowTop(progressArea.row), width: run.count * box, height: box }} />
              ))}
              <BarEndGlyphs layout={layout} bar={progressArea} glyphs={['<', '>']} font={glyphFont} onPress={(end) => readNowPlaying().jumpSong(end === 0 ? -1 : 1)} />
            </>
          )}
          {layout.titleRow !== null && <LetterBoxes runs={title} row={layout.titleRow} layout={layout} />}
          {layout.creditsRow !== null && <LetterBoxes runs={credits} row={layout.creditsRow} layout={layout} />}

          {spectrumRows > 0 && (
            <canvas
              ref={canvasRef}
              className="visualizer-spectrum"
              style={{ left: originXPx, top: rowTop(spectrumRow), width: columns * box, height: spectrumRows * box }}
            />
          )}
          {spectrumRows > 0 && (
            <div
              className="visualizer-spectrum-hit"
              style={{ left: originXPx, top: rowTop(spectrumRow), width: columns * box, height: spectrumRows * box }}
              {...spectrumHandlers}
            />
          )}
          {chromaRow !== null && (
            <canvas
              ref={chromaCanvasRef}
              className="visualizer-chroma"
              style={{
                left: originXPx,
                top: rowTop(chromaRow),
                width: columns * box,
                height: box,
              }}
            />
          )}

          {/* The edit view's own texture, the one thing the scene shares with
              the editor besides its grid: a still masked layer under the
              surfaces, as in the editor, never repainted per frame. */}
          <div className="visualizer-texture" />
          <div
            ref={gridOutlineRef}
            className="visualizer-grid thockdown-grid-outline-lines"
            style={outlineGridStyle}
          />
          <div className="visualizer-grid thockdown-grid-lines" style={{ backgroundPosition: `${originXPx}px ${originYPx}px`, zIndex: 4, ...gridLinesHole }} />
          {outlineRing && <CutoutRingLayer ring={outlineRing} className="is-outline" />}
          <GridWave boxPx={box} originXPx={originXPx} originYPx={originYPx} cutout={cutout.size > 0 ? cutoutRect : null} cutoutRound={cutoutRound} />

          {layout.titleRow !== null && <Letters runs={title} row={layout.titleRow} layout={layout} />}
          {layout.creditsRow !== null && <Letters runs={credits} row={layout.creditsRow} layout={layout} />}

          {songArea && <SongList layout={layout} area={songArea} glyphFont={glyphFont} />}
          {bucketArea && <BucketList layout={layout} area={bucketArea} glyphFont={glyphFont} />}
          {filterArea && <PoolFilter layout={layout} area={filterArea} glyphFont={glyphFont} />}
          {levelArea && <LevelBars layout={layout} area={levelArea} font={glyphFont} />}
          {onExit && layout.stripRows > 0 && layout.columns > 0 && (
            // The exit box: the top strip's first full box from the right, on
            // its empty first row, an accent box laid over the middle section's
            // colour (so it reads as a bar end's does, not tinted by the
            // letterbox), with an xmark cut out of both. A pixel in, so the grid
            // line on a box's first row and column stays drawn. One of the
            // panels, so it shows and hides with them.
              <CutoutGlyphBox
                className="visualizer-exit"
                label="Leave the visualizer"
                left={originXPx + (columns - 1) * box + 1}
                top={rowTop(0) + 1}
                sizePx={box - 1}
                text={'\uf00d'}
                font={`900 ${Math.round(box * 0.7)}px "Font Awesome 7 Free"`}
                onClick={onExit}
              />
          )}
          <CursorIdle />

          {progressArea && (
            <div
              className="visualizer-progress-hit"
              style={hitFrame({ left: progressLeftPx, top: rowTop(progressArea.row), width: progressColumns * box, height: box }, box)}
              onPointerDown={handleProgressPress}
            />
          )}

          {cutout.size > 0 && (
            <div
              {...orbPresses}
              style={{
                left: cutoutRect.left,
                top: cutoutRect.top,
                width: cutoutRect.size,
                height: cutoutRect.size,
                '--visualizer-face-radius': `${closure?.faceRadiusPx ?? 0}px`,
              } as CSSProperties}
            >
              <div className="visualizer-cutout-face">
                <SolidCanvas className="empty-state-solid" seed={solid} animateTo={solid} active subscribeThump={subscribeSolidThump} restScale={thumperRest} maxPixelRatio={solidMaxPixelRatio} cornerRadiusPx={closure?.faceRadiusPx ?? 0} />
              </div>
              <div className="visualizer-cutout-orb" />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function readCutoutRound(): number {
  return readGridWaveSettings().cutoutRound
}

/** The outline ring the grid closes round a rounded cutout with: the line's own colour, masked to the ring. */
function CutoutRingLayer({ ring, className }: { ring: CutoutRing; className: string }) {
  return (
    <div
      className={`visualizer-cutout-ring ${className}`}
      style={{ left: ring.left, top: ring.top, width: ring.size, height: ring.size, maskImage: ring.mask, WebkitMaskImage: ring.mask }}
    />
  )
}
