/**
 * The visualizer's smooth wave: soft bands of the layout's wave colour
 * (Soundkeeper > Visualization, `--visualizer-wave-color`), travelling left to
 * right across the box grid's LINES (the 1px lines
 * between the boxes, `.thockdown-grid-lines`), brightening them as they pass.
 *
 * It is painted ABOVE the glaze, so the bands keep their colour instead of
 * being blended by the glaze stacks: the wave is portalled to the end of
 * `.app-saturate-wrapper` (the fixed, window-sized layer that holds the glaze)
 * at a z-index just above `.glaze-overlay-stack`. Being outside the scene, it
 * places itself over the scene by measuring an anchor the scene lays out
 * (its full box), and re-measures when that box resizes or the window does.
 * The scene's centre cutout is a hole in the mask, so the image stays clean.
 *
 * Where WebGL2 runs (`canUseShaderPulse`), all of what follows is ONE
 * shader on one canvas (GridWaveCanvas.tsx), computing the same picture per
 * pixel from the same numbers: the masked layers cost the GPU a full-screen
 * offscreen pass each per frame, which a phone could not afford. The layers
 * below remain only for a WebView without WebGL2.
 *
 * A frame repaints nothing. The outer element is masked to everything but
 * the cutout; the one inside it is masked to the grid lines by the same
 * gradients that draw them, at the same tile size and position. Neither
 * moves. Inside the lines sits a square as wide as the scene's diagonal,
 * centred on it, turned with the music's beat by one transform written per
 * frame (`gridWaveTurn.ts`: three nested pivots reduced to the single
 * rotation and shift that draw the same stripes); and inside that, one
 * repeating band pattern, one wave length wider than the square, moved by a
 * CSS animation of `transform` one wave length per cycle, so the loop is
 * seamless. Nothing repaints.
 *
 * Beside the turning square, inside the same line mask, sits the centre
 * PULSE: a stack of rings, each at the rim of a layer exactly the cutout's
 * square, so at rest hidden behind the cutout. Each hit of the edge's band
 * (`pulseHits.ts`) scales the next ring at rest out until its inner edge
 * reaches the scene's farthest corner, so pulses overlap.
 *
 * The colour, wave length and travel time are the layout's, published as
 * CSS variables by `useBeatFeedback`, and the rotation step and wave length
 * through `gridWaveTurn.ts`'s settings store.
 *
 * Self-contained: it reads only the box size, the grid's origin and the
 * cutout, which the scene already has, so it can be switched off or moved
 * into a package without touching anything else.
 */

import { frameRect } from '@thockdown/interaction/screenFrame'
import { cutoutClosure } from './cutoutRing'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { FALL_MIN_SEC, pulseRingStrength, pulseRingWidth, pulseTimeToTravel, roundedSquareGauge, roundedSquareOffsetGauge, pulseTravelBoxes } from '@thockdown/look/visualizer'
import { canUseShaderPulse } from './glazeShaderSupport'
import { GridWaveCanvas, type GridWaveCanvasHandle, type WaveFrame } from './GridWaveCanvas'
import { subscribeMusicMix, subscribeMusicTempo, type MusicMixChannel } from '../sound/musicBeat'
import { beatAlignedStart } from '../sound/musicTempo'
import { emitPulseHit, pulseAmount, subscribePulseHits } from './pulseHits'
import { setSwayReturnFall, swaySnareHit } from './parallaxSway'
import { WAVE_ANGLES_AT_REST, advanceWaveAngles, readGridWaveSettings, subscribeGridWaveSettings, waveTurnPlacement, waveTurnTransform } from './gridWaveTurn'

/**
 * The scale a pulse whose ring is `width` of the face's half-side sets off
 * at: the ring's middle, its strongest line, on
 * the face's rim, so on the hit it is already showing at the rim at full
 * strength with its inner half still behind the face. Set off from the
 * resting layer (the ring wholly behind the face), the middle would only
 * reach the rim after travelling an eighth of the face's half-side, and the
 * pulse read as starting outside the face.
 */
function pulseStartScale(width: number): number {
  return 1 / (1 - width / 2)
}
/** Keyframes sampled along the pulse's travel curve; linear between them. */
const PULSE_KEYFRAMES = 24
/**
 * Prerendered rings in the pulse STACK: a hit scales the first one not
 * already travelling, so pulses overlap rather than cut each other off. With
 * every one travelling, the oldest is taken. Six covers a kick every beat at
 * 120 BPM with three seconds of travel; each is a cutout-sized layer.
 */
const PULSE_LAYERS = 6

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

interface SceneBox { left: number; top: number; width: number; height: number }

/** The pulse's mix is followed for its hits alone. */
function ignoreResponse(): void {}

export function GridWave({ boxPx, originXPx, originYPx, cutout, cutoutRound }: {
  boxPx: number
  originXPx: number
  originYPx: number
  /** The centre cutout in scene pixels, left out of the wave; null for none. */
  cutout: { left: number; top: number; size: number } | null
  /** The cutout face's corner roundness (`cutoutRing.ts`): the wave follows the grid ring round it. */
  cutoutRound: number
}) {
  const anchorRef = useRef<HTMLDivElement>(null)
  const [sceneBox, setSceneBox] = useState<SceneBox | null>(null)
  const [host, setHost] = useState<Element | null>(null)

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!anchor) return
    setHost(anchor.closest('.app-saturate-wrapper'))
    const measure = () => {
      // In the frame (screenFrame.ts): the host it is placed in may be turned.
      const rect = frameRect(anchor)
      setSceneBox(previous => previous && previous.left === rect.left && previous.top === rect.top
        && previous.width === rect.width && previous.height === rect.height
        ? previous
        : { left: rect.left, top: rect.top, width: rect.width, height: rect.height })
    }
    measure()
    // A resize (the page zoom of double size mode among them) is reported
    // before the frame paints; an ordinary update from here would be applied
    // after it, painting one frame of the wave at the old box. flushSync
    // commits it inside the callback, so the wave moves with the scene.
    const remeasure = () => flushSync(measure)
    const observer = new ResizeObserver(remeasure)
    observer.observe(anchor)
    window.addEventListener('resize', remeasure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', remeasure)
    }
  }, [])

  // With WebGL2 the wave and the pulse are one shader on one canvas
  // (GridWaveCanvas.tsx) and none of the masked layers below exist: the
  // three effects that move the wave write its frame to the canvas instead
  // of to the layers' styles.
  const shader = useMemo(() => canUseShaderPulse(), [])
  const canvasRef = useRef<GridWaveCanvasHandle>(null)
  const waveFrame = useRef<WaveFrame>({ angle: 0, x: 0, y: 0, share: 0, opacity: 0 })
  const showWave = (change: Partial<WaveFrame>) => {
    waveFrame.current = { ...waveFrame.current, ...change }
    canvasRef.current?.wave(waveFrame.current)
  }
  const showWaveRef = useRef(showWave)
  showWaveRef.current = showWave

  const turnRef = useRef<HTMLDivElement>(null)
  const { waveTurn, waveBoxes, waveBeats, pulseSpeed, pulseHalfLifeSec, pulseFadeSec, pulseColor, waveColor, pulseSoftness, pulseWidth, waveShape, waveFallSec, waveMix, glazeMix, glazePushes, pulseMix } = useSyncExternalStore(subscribeGridWaveSettings, readGridWaveSettings)
  const widthPx = sceneBox?.width ?? 0
  // The rotation turns at the app's one TEMPO (`subscribeMusicTempo`,
  // `musicTempo.ts`), one transform written per frame on the beat loop's own
  // frame: each frame advances by the beats that passed, so the angle never
  // takes the beat clock's phase jumps after a seek or a change of section,
  // and every change of tempo, a beat found or lost included, is the one
  // shared glide. With no beat it turns at 60 BPM. Entering the visualizer
  // starts upright; step 0 rests upright.
  // ONE subscription for the visualizer's whole stay: the settings and the
  // scene's size are read through a ref, so moving a slider or resizing the
  // window changes the rate or the shift and never the angle reached.
  const turnInputs = useRef({ waveTurn, widthPx, periodPx: waveBoxes * boxPx })
  turnInputs.current = { waveTurn, widthPx, periodPx: waveBoxes * boxPx }
  useEffect(() => {
    const turn = turnRef.current
    if (!turn && !shader) return
    const place = (angles: typeof WAVE_ANGLES_AT_REST, width: number, periodPx: number) => {
      if (turn) turn.style.transform = angles === WAVE_ANGLES_AT_REST ? '' : waveTurnTransform(angles, width, periodPx)
      else {
        const { angle, x, y } = angles === WAVE_ANGLES_AT_REST ? { angle: 0, x: 0, y: 0 } : waveTurnPlacement(angles, width, periodPx)
        showWaveRef.current({ angle, x, y })
      }
    }
    place(WAVE_ANGLES_AT_REST, 0, 0)
    let angles = WAVE_ANGLES_AT_REST
    let aligned = false
    return subscribeMusicTempo((passed, _rate, count) => {
      // The first frame takes the count's share of a beat, so every step of
      // the turn lands on a beat (`beatAlignedStart`).
      const beats = aligned ? passed : beatAlignedStart(count)
      const { waveTurn: step, widthPx: width, periodPx } = turnInputs.current
      if (step === 0) {
        if (angles !== WAVE_ANGLES_AT_REST) {
          angles = WAVE_ANGLES_AT_REST
          place(angles, width, periodPx)
        }
        return
      }
      if (beats <= 0 || width === 0 || reducedMotion.matches) return
      aligned = true
      angles = advanceWaveAngles(angles, step, beats)
      place(angles, width, periodPx)
    })
  }, [host, shader])

  // The bands TRAVEL one wave length every `waveBeats` beats, at the same
  // app's one tempo (`subscribeMusicTempo`, `musicTempo.ts`), so a seek's
  // phase jump never moves them, and with no beat they travel at its 60 BPM. Frames run only while music plays; a pause holds the place
  // reached. The place is a share of one wave length, so a change of length
  // or of beats changes the speed and never jumps the bands.
  const bandsRef = useRef<HTMLDivElement>(null)
  const travelInputs = useRef({ waveBeats, periodPx: waveBoxes * boxPx })
  travelInputs.current = { waveBeats, periodPx: waveBoxes * boxPx }
  useEffect(() => {
    const bands = bandsRef.current
    if (!bands && !shader) return
    if (bands) bands.style.transform = ''
    else showWaveRef.current({ share: 0 })
    let share = 0
    let aligned = false
    return subscribeMusicTempo((passed, _rate, count) => {
      const beats = aligned ? passed : beatAlignedStart(count)
      const { waveBeats: perLength, periodPx } = travelInputs.current
      if (beats <= 0 || reducedMotion.matches) return
      aligned = true
      share = (share + beats / perLength) % 1
      if (bands) bands.style.transform = `translateX(${(share * periodPx).toFixed(2)}px)`
      else showWaveRef.current({ share })
    })
  }, [host, shader])

  // The wave SHOWS ON ITS MIX's hits (the layout's `waveMix` of the
  // trackers, the snare's hits by default), as an edge or pane block does:
  // its response (full on a hit, falling to nothing on the layout's fall)
  // written as the bands' opacity. Subscribed here rather than with the other
  // blocks, so the trackers are followed only while the visualizer is up;
  // retuned in place when the mix or the fall changes.
  const waveChannel = useMemo<MusicMixChannel>(() => ({ mix: waveMix, shape: waveShape, fallSec: waveFallSec }), [waveMix, waveShape, waveFallSec])
  const waveChannelRef = useRef(waveChannel)
  waveChannelRef.current = waveChannel
  const waveBandRef = useRef<{ update: (next: MusicMixChannel) => void } | null>(null)
  useEffect(() => {
    const bands = bandsRef.current
    if (!bands && !shader) return
    let shown = -1
    const show = (response: number) => {
      // Quantized to what an 8-bit alpha resolves, and written only when it changes.
      const steps = Math.round(response * 255)
      if (steps === shown) return
      shown = steps
      if (bands) bands.style.opacity = String(steps / 255)
      else showWaveRef.current({ opacity: steps / 255 })
    }
    show(0)
    const band = subscribeMusicMix(waveChannelRef.current, show)
    waveBandRef.current = band
    return () => {
      waveBandRef.current = null
      band.unsubscribe()
    }
  }, [host, shader])
  useEffect(() => {
    waveBandRef.current?.update(waveChannel)
    setSwayReturnFall(waveFallSec, waveShape)
  }, [waveChannel, waveFallSec, waveShape])

  // What pushes the glaze's linear stacks: the hits of the layout's own
  // `glazeMix` (`parallaxSway.ts`'s `swaySnareHit`). Only the hits are read;
  // the push slides back on the wave's fall, set just above. The channel's
  // fall is the shortest, so each hit is told apart from the next.
  const glazeChannel = useMemo<MusicMixChannel>(() => ({ mix: glazeMix, shape: 0, fallSec: FALL_MIN_SEC }), [glazeMix])
  const glazeChannelRef = useRef(glazeChannel)
  glazeChannelRef.current = glazeChannel
  const glazeBandRef = useRef<{ update: (next: MusicMixChannel) => void } | null>(null)
  useEffect(() => {
    if (!glazePushes) return
    const band = subscribeMusicMix(glazeChannelRef.current, () => {}, () => swaySnareHit())
    glazeBandRef.current = band
    return () => {
      glazeBandRef.current = null
      band.unsubscribe()
    }
  }, [host, glazePushes])
  useEffect(() => {
    glazeBandRef.current?.update(glazeChannel)
  }, [glazeChannel])

  // What sets the centre pulse off: the hits of the layout's `pulseMix` (the
  // kick and snare trackers only), one pulse per hit (`pulseHits.ts`). Its
  // response is drawn nowhere, so its fall is only the shortest a block has,
  // which keeps two hits a frame or two apart (a kick and a snare together)
  // from setting off two rings.
  const pulseChannel = useMemo<MusicMixChannel>(() => ({ mix: pulseMix, shape: 0, fallSec: FALL_MIN_SEC }), [pulseMix])
  const pulseChannelRef = useRef(pulseChannel)
  pulseChannelRef.current = pulseChannel
  const pulseBandRef = useRef<{ update: (next: MusicMixChannel) => void } | null>(null)
  useEffect(() => {
    const band = subscribeMusicMix(pulseChannelRef.current, ignoreResponse, emitPulseHit)
    pulseBandRef.current = band
    return () => {
      pulseBandRef.current = null
      band.unsubscribe()
    }
  }, [host])
  useEffect(() => {
    pulseBandRef.current?.update(pulseChannel)
  }, [pulseChannel])

  // The centre pulse: a ring at the rim of a layer exactly the cutout's
  // square, invisible at rest. On each hit of the pulse's mix
  // (`pulseHits.ts`) the next ring of the stack sets off with its middle on
  // the face's rim (`pulseStartScale`) and is scaled out, its inner edge travelling at the layout's
  // starting speed and losing its decay share of that speed each second
  // (`pulseTravelBoxes`), until that edge reaches the scene's farthest corner
  // from the cutout's centre. A decay that stops it short ends it once it has
  // all but stopped. A Web
  // Animation of `transform` sampled from that curve: the compositor runs it,
  // nothing repaints.
  const pulseRefs = useRef<Array<HTMLDivElement | null>>([])
  // With WebGL2 the rings are a real wavefront (GridWaveCanvas.tsx): the
  // face's offset curves rather than its scaled copies, so the gauge the
  // exit is measured on is the offset one too.
  const shaderPulse = shader
  const exitGauge = shaderPulse ? roundedSquareOffsetGauge : roundedSquareGauge
  const pulseHalfPx = cutout && cutout.size > 0 ? cutout.size / 2 : 0
  // The ring is the cutout face's shape, so its inner edge clears the scene
  // when the farthest corner lies on it: that corner's gauge, in half-sides.
  const pulseExitGauge = sceneBox && cutout && pulseHalfPx > 0
    ? exitGauge(
      Math.max(cutout.left + cutout.size / 2, sceneBox.width - cutout.left - cutout.size / 2) / (cutout.size / 2),
      Math.max(cutout.top + cutout.size / 2, sceneBox.height - cutout.top - cutout.size / 2) / (cutout.size / 2),
      cutoutRound,
    )
    : 0
  // The ring itself (the layers without WebGL2): the face's rounded square,
  // `pulseWidth` of its half-side wide at the rim, drawn once per change of
  // colour, softness, roundness, width or size and then only scaled. Those
  // prerendered layers keep the base width; only the shader's rings take
  // the hit's strength into their width.
  const pulseRingSize = cutout?.size ?? 0
  const pulseRingImage = useMemo(
    () => (pulseRingSize > 0 && !shaderPulse ? drawPulseRing(pulseRingSize, cutoutRound, pulseColor, pulseSoftness, pulseWidth) : 'none'),
    [pulseRingSize, cutoutRound, pulseColor, pulseSoftness, pulseWidth, shaderPulse],
  )
  // Read through a ref, so a resize or a slider changes the next pulse
  // without cancelling the pulses under way.
  const pulseInputs = useRef({ pulseExitGauge, pulseHalfPx, boxPx, pulseSpeed, pulseHalfLifeSec, pulseFadeSec })
  pulseInputs.current = { pulseExitGauge, pulseHalfPx, boxPx, pulseSpeed, pulseHalfLifeSec, pulseFadeSec }
  const hasPulse = pulseHalfPx > 0
  useEffect(() => {
    const layers = pulseRefs.current.filter((layer): layer is HTMLDivElement => layer !== null)
    if (layers.length === 0 && !shaderPulse) return
    const running: Array<Animation | null> = layers.map(() => null)
    const startedAt: number[] = layers.map(() => -Infinity)
    const unsubscribe = subscribePulseHits((strength) => {
      const { pulseBoost, pulseWidth: baseWidth, pulseWidthBoost } = readGridWaveSettings()
      const amount = pulseAmount(strength, pulseBoost)
      const { pulseExitGauge: exitGauge, pulseHalfPx: halfPx, boxPx: box, pulseSpeed: speed, pulseHalfLifeSec: halfLife, pulseFadeSec: fadeSec } = pulseInputs.current
      // The shader draws each ring at its own width; the prerendered layers only at the base width.
      const width = shaderPulse ? pulseRingWidth(baseWidth, pulseWidthBoost, strength) : baseWidth
      const innerPx = halfPx * (1 - width)
      const startScale = pulseStartScale(width)
      const exitScale = innerPx > 0 ? (exitGauge * halfPx) / innerPx : 0
      if (reducedMotion.matches || !(exitScale > startScale) || !(box > 0)) return
      const exitBoxes = ((exitScale - startScale) * innerPx) / box
      // Done when it has left the screen or faded out, whichever is first;
      // a ring the half-life stops short has faded by then all the same.
      const durationSec = Math.min(pulseTimeToTravel(exitBoxes, speed, halfLife), fadeSec)
      if (shaderPulse) {
        canvasRef.current?.launch({
          durationSec,
          inner: 1 - width,
          sample: (t) => ({ scale: startScale + (pulseTravelBoxes(t, speed, halfLife) * box) / innerPx, opacity: amount * (1 - t / fadeSec) }),
        })
        return
      }
      const keyframes: Keyframe[] = []
      for (let i = 0; i <= PULSE_KEYFRAMES; i++) {
        const t = (i / PULSE_KEYFRAMES) * durationSec
        keyframes.push({ transform: `scale(${startScale + (pulseTravelBoxes(t, speed, halfLife) * box) / innerPx})`, opacity: amount * (1 - t / fadeSec) })
      }
      // The first layer at rest, or else the one that set off longest ago.
      let pick = 0
      for (let i = 0; i < layers.length; i++) {
        if (running[i]?.playState !== 'running') { pick = i; break }
        if (startedAt[i] < startedAt[pick]) pick = i
      }
      running[pick]?.cancel()
      running[pick] = layers[pick].animate(keyframes, { duration: durationSec * 1000, easing: 'linear' })
      startedAt[pick] = performance.now()
    })
    return () => {
      unsubscribe()
      for (const animation of running) animation?.cancel()
    }
  }, [host, hasPulse, shaderPulse])

  // The rotating layer is a square as wide as the scene's diagonal, centred
  // on the scene, so the bands cover every corner at every angle.
  const turnSide = sceneBox ? Math.ceil(Math.hypot(sceneBox.width, sceneBox.height)) : 0
  const lines = `repeating-linear-gradient(to right, #000 0, #000 1px, transparent 1px, transparent ${boxPx}px), `
    + `repeating-linear-gradient(to bottom, #000 0, #000 1px, transparent 1px, transparent ${boxPx}px)`
  // A mask composites each layer onto the ones BELOW it, so "two line sets
  // minus a rectangle" cannot be one element's mask (the union of the lines
  // would have to be formed before the rectangle is taken out). The cutout's
  // hole is therefore the outer element's mask and the lines the inner one's.
  // With a rounded face the grid closes round it with a ring (cutoutRing.ts),
  // which is a line too: added on top of both, so it survives the hole and
  // the line mask alike.
  const closure = cutout && cutout.size > 0 ? cutoutClosure(cutout, cutoutRound) : null
  const ring = closure?.gridRing ?? null
  const lineMask: CSSProperties = ring ? {
    maskImage: `${ring.mask}, ${lines}`,
    maskSize: `${ring.size}px ${ring.size}px, ${boxPx}px ${boxPx}px, ${boxPx}px ${boxPx}px`,
    maskPosition: `${ring.left}px ${ring.top}px, ${originXPx}px ${originYPx}px, ${originXPx}px ${originYPx}px`,
    maskRepeat: 'no-repeat, repeat, repeat',
  } : {
    maskImage: lines,
    maskSize: `${boxPx}px ${boxPx}px`,
    maskPosition: `${originXPx}px ${originYPx}px`,
  }
  const hole = closure?.hole
  const holeMask: CSSProperties = !hole ? {} : ring ? {
    maskImage: `${ring.mask}, ${hole.maskImage}`,
    maskSize: `${ring.size}px ${ring.size}px, ${hole.maskSize}`,
    maskPosition: `${ring.left}px ${ring.top}px, ${hole.maskPosition}`,
    maskRepeat: 'no-repeat',
    maskComposite: 'add, exclude',
  } : hole

  return (
    <>
      <div ref={anchorRef} className="visualizer-grid-wave-anchor" aria-hidden="true" />
      {host && sceneBox && shader ? createPortal(
        <div className="visualizer-grid-wave" aria-hidden="true" style={sceneBox}>
          <GridWaveCanvas
            ref={canvasRef}
            boxPx={boxPx}
            originXPx={originXPx}
            originYPx={originYPx}
            face={cutout && cutout.size > 0 ? cutout : null}
            round={cutoutRound}
            pulseColor={pulseColor}
            softness={pulseSoftness}
            waveColor={waveColor}
            periodPx={waveBoxes * boxPx}
          />
        </div>,
        host,
      ) : host && sceneBox ? createPortal(
        <div
          className="visualizer-grid-wave"
          aria-hidden="true"
          style={{
            ...sceneBox,
            ...holeMask,
            '--grid-wave-box': `${boxPx}px`,
          } as CSSProperties}
        >
          <div className="visualizer-grid-wave-lines" style={lineMask}>
            <div
              ref={turnRef}
              className="visualizer-grid-wave-turn"
              style={{
                width: turnSide,
                height: turnSide,
                left: (sceneBox.width - turnSide) / 2,
                top: (sceneBox.height - turnSide) / 2,
              }}
            >
              <div ref={bandsRef} className="visualizer-grid-wave-bands" />
            </div>
            {cutout && cutout.size > 0 ? Array.from({ length: PULSE_LAYERS }, (_, i) => (
              <div
                key={i}
                ref={(layer) => { pulseRefs.current[i] = layer }}
                className="visualizer-grid-wave-pulse"
                style={{ left: cutout.left, top: cutout.top, width: cutout.size, height: cutout.size, backgroundImage: pulseRingImage }}
              />
            )) : null}
          </div>
        </div>,
        host,
      ) : null}
    </>
  )
}

/**
 * The pulse ring as an image `size` CSS px square at the device's pixel
 * ratio: the colour, its alpha scaled per pixel by `pulseRingStrength` on the
 * rounded square's gauge, so the colour's own alpha is the ring's peak.
 */
function drawPulseRing(size: number, round: number, color: string, softness: number, width: number): string {
  const side = Math.max(1, Math.min(1024, Math.round(size * (window.devicePixelRatio || 1))))
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const context = canvas.getContext('2d')
  if (!context) return 'none'
  context.fillStyle = color
  context.fillRect(0, 0, side, side)
  const image = context.getImageData(0, 0, side, side)
  const data = image.data
  const half = side / 2
  for (let py = 0; py < side; py++) {
    const y = (py + 0.5 - half) / half
    for (let px = 0; px < side; px++) {
      const strength = pulseRingStrength(roundedSquareGauge((px + 0.5 - half) / half, y, round), softness, 1 - width)
      const i = (py * side + px) * 4 + 3
      data[i] = Math.round(data[i] * strength)
    }
  }
  context.putImageData(image, 0, 0)
  return `url(${canvas.toDataURL()})`
}
