/**
 * The visualizer page: the desktop's visualizer scene (`@thockdown/visualizer`)
 * full screen over the app, reading the NATIVE music (mobileMusicPlayer.ts
 * installs nativeMusicListening.ts) and showing the music pool's songs.
 *
 * Opening it plays nothing by itself: music starts from a song pressed in
 * its song list, or from the dashboard. The system's back gesture leaves it
 * for the tab it was opened from (so the scene draws no exit box); the music
 * plays on.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBeatGridMirror } from '@thockdown/visualizer/beat/useBeatGridMirror'
import { liveStyleTarget } from '@thockdown/visualizer/shared/liveStyle'
import { VisualizerScene } from '@thockdown/visualizer/visualizer/VisualizerScene'
import type { OrbGestures } from '@thockdown/visualizer/visualizer/orbGestures'
import { useBeatFeedback } from '@thockdown/visualizer/beat/useBeatFeedback'
import type { BeatSettings } from '@thockdown/visualizer/shared/beatSettings'
import type { VisualizerColors, VisualizerSettings } from '@thockdown/look/visualizer'
import { setDisplayScale, setVisualizerOpen } from './display'
import { measureVisualizerFrameRate } from './visualizerFrameRate'
import { visualizerBoxPx, visualizerFontForMode, type VisualizerFont } from '@thockdown/visualizer/shared/visualizerFont'
import { monoFontFamily } from '@thockdown/visualizer/visualizer/visualizerFonts'
import { nativeSoundscape } from './backgroundAudioHost'
import { holdFrameWhileTyping } from './keyboardSteadyFrame'

export function VisualizerPage({ onExit, colors, mode, visualizer, beatSettings, font, double, orbGestures }: {
  onExit: () => void
  colors: VisualizerColors
  mode: 'light' | 'dark'
  visualizer: VisualizerSettings
  beatSettings: BeatSettings
  font: VisualizerFont
  /** Double size: boxes and letters at twice the font setting's (visualizerStore.ts). */
  double: boolean
  /** What a finger on the orb does (MobileSoundscapeApp's `orbGestures`). */
  orbGestures: OrbGestures
}) {
  // The phone's visualizer and beat settings (visualizerStore.ts) and the
  // look preset's own colors, fed exactly as the desktop feeds them.
  useBeatFeedback(true, beatSettings, visualizer, colors, null, true, mode)
  // The beat's EDGE and PANE, as the desktop's editor shell draws them over
  // its scene (SectionEditorArea.tsx): the edge reads --beat-edge, the pane
  // --beat-pane and is a copy of the scene's grid outline (useBeatGridMirror).
  const [beatEdgeRef] = useState(() => liveStyleTarget<HTMLDivElement>({ current: null }, ['--beat-edge']))
  const [beatPaneRef] = useState(() => liveStyleTarget<HTMLDivElement>({ current: null }, ['--beat-pane']))
  const { gridRef, mirrorRef, hasGrid } = useBeatGridMirror(true)
  const setBeatPaneEl = useCallback((el: HTMLDivElement | null) => {
    beatPaneRef(el)
    mirrorRef(el)
  }, [beatPaneRef, mirrorRef])
  // Double size draws the page at half the screen's resolution and scales it
  // up 2x, a quarter of the pixels (MainActivity's x n mode), as the desktop's
  // window zoom doubles its page; the font is halved inside it.
  // The scene renders for the x n mode IN EFFECT (`scale`), not the one
  // asked for: it changes only once the WebView has its new size, under the
  // native copy of the screen, so the change is one frame (display.ts's settle).
  const [scale, setScale] = useState(1)
  const scaleRef = useRef(1)
  const committed = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    committed.current?.()
    committed.current = null
  }, [scale])
  const commit = useCallback((next: number) => new Promise<void>((resolve) => {
    if (next === scaleRef.current) { resolve(); return }
    scaleRef.current = next
    committed.current = resolve
    setScale(next)
  }), [])
  // The changes run one at a time, in the order asked.
  const changes = useRef<Promise<void>>(Promise.resolve())
  const change = useCallback((run: () => Promise<void>) => { changes.current = changes.current.then(run, run) }, [])
  const opened = useRef(false)
  useEffect(() => {
    if (!opened.current) return
    change(() => setDisplayScale(double ? 2 : 1, commit))
  }, [double, change, commit])
  useEffect(() => {
    opened.current = true
    // Opening applies the saved mode; the scale effect above covers later changes.
    change(() => setDisplayScale(double ? 2 : 1, async () => {}).then(() => setVisualizerOpen(true, commit)))
    const stopMeasuring = measureVisualizerFrameRate()
    return () => {
      stopMeasuring()
      opened.current = false
      // The page is gone: what is rendered now is the app's, already committed.
      change(() => setVisualizerOpen(false, async () => {}))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // The back gesture leaves the visualizer rather than the app.
  useEffect(() => {
    if (!nativeSoundscape) return undefined
    void nativeSoundscape.takeBack({ taken: true })
    const handle = nativeSoundscape.addListener('back', onExit)
    return () => {
      void nativeSoundscape!.takeBack({ taken: false })
      void handle.then((h) => h.remove())
    }
  }, [onExit])
  // The keyboard must not relayout the scene (keyboardSteadyFrame.ts).
  const pageRef = useRef<HTMLDivElement | null>(null)
  const pageFont = visualizerFontForMode(font, scale > 1)
  useEffect(() => holdFrameWhileTyping(pageRef.current!), [])
  return (
    <div ref={pageRef} className="visualizer-page">
      <div className="editor-stage is-visualizer">
      <VisualizerScene
        boxPx={visualizerBoxPx(pageFont)}
        fontFamily={monoFontFamily(font.style)}
        fontSizePx={pageFont.sizePx}
        pixelScale={scale}
        solidMaxPixelRatio={1.5}
        sceneSeed="soundscapes"
        gridOutlineRef={gridRef}
        orbGestures={orbGestures}
      />
      </div>
      <div ref={beatEdgeRef} className="editor-beat-edge" aria-hidden="true" />
      <div ref={setBeatPaneEl} className={`editor-beat-pane${hasGrid ? ' has-grid' : ''}`} aria-hidden="true" />
    </div>
  )
}
