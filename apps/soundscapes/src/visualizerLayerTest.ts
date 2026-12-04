/**
 * The visualizer's LAYER TEST (Settings > Debugging): with it switched on,
 * the next visit to the visualizer hides one layer at a time and measures the
 * frame rate without it, so what each layer costs the GPU is read on the
 * phone itself, without DevTools attached (which costs frames of its own).
 *
 * Each step hides its layers with one injected stylesheet (`display: none`,
 * which removes the layer and every compositing pass it causes), waits
 * `SETTLE_MS` for the change to land, then counts frames for `MEASURE_MS`.
 * A line per step goes to the console (`[layers]`, which the WebView forwards
 * to logcat) and to `window.__layerTrace`. The test switches itself off when
 * it finishes, so it runs once per press. Costs nothing while off.
 */

const FLAG = 'thockdown:debug-layers'
const SETTLE_MS = 1500
const MEASURE_MS = 3000

/** What each step hides; the baseline hides nothing and runs first and last, to show drift (heat, throttling). */
const STEPS: { name: string; css: string }[] = [
  { name: 'all on', css: '' },
  { name: 'no glare canvas (luminosity blend)', css: '.visualizer-glare-over{display:none!important}' },
  { name: 'no grid wave + pulse canvas', css: '.visualizer-grid-wave{display:none!important}' },
  { name: 'no flair/gloom glaze stack', css: '.glaze-overlay-stack{display:none!important}' },
  { name: 'no texture', css: '.visualizer-texture{display:none!important}' },
  { name: 'no grid lines', css: '.visualizer-grid{display:none!important}' },
  { name: 'no scene filter', css: '.app-saturate-wrapper{filter:none!important}' },
  { name: 'no blend overlays', css: '.theme-blend-overlay{display:none!important}' },
  { name: 'no orb + solid', css: '.visualizer-cutout-orb,.visualizer-scene canvas:not(.visualizer-spectrum){display:none!important}' },
  { name: 'no spectrum', css: '.visualizer-spectrum{display:none!important}' },
  { name: 'no will-change', css: '.visualizer-page *{will-change:auto!important}' },
  { name: 'all of the above off', css: '' },
  { name: 'all on (again)', css: '' },
]
// will-change is left out: without it every layer repaints each frame, which hides what the others cost.
STEPS[STEPS.length - 2].css = STEPS.filter((step) => !step.name.includes('will-change')).map((step) => step.css).join('')

export function layerTestOn(): boolean {
  try { return localStorage.getItem(FLAG) === '1' } catch { return false }
}

export function setLayerTest(on: boolean): void {
  try {
    if (on) localStorage.setItem(FLAG, '1')
    else localStorage.removeItem(FLAG)
  } catch { /* storage unavailable: the switch stays as it was */ }
}

export function layerTrace(): string[] {
  return (window as unknown as { __layerTrace?: string[] }).__layerTrace ?? []
}

const layerListeners = new Set<() => void>()

/** Told on every line the test writes. */
export function subscribeLayerTrace(listener: () => void): () => void {
  layerListeners.add(listener)
  return () => layerListeners.delete(listener)
}

function log(line: string): void {
  const store = window as unknown as { __layerTrace?: string[] }
  ;(store.__layerTrace ??= []).push(line)
  console.info(`[layers] ${line}`)
  for (const listener of layerListeners) listener()
}

/** Runs the test if it is switched on; the returned stop ends it early (leaving the visualizer). */
export function runLayerTest(): () => void {
  if (!layerTestOn()) return () => {}
  const style = document.createElement('style')
  document.head.appendChild(style)
  ;(window as unknown as { __layerTrace?: string[] }).__layerTrace = []
  log(`${window.innerWidth}x${window.innerHeight} css px at dpr ${window.devicePixelRatio}`)
  let frame = 0
  let timer = 0
  let stopped = false
  const runStep = (index: number) => {
    if (stopped) return
    if (index >= STEPS.length) {
      setLayerTest(false)
      log('done')
      style.remove()
      return
    }
    style.textContent = STEPS[index].css
    timer = window.setTimeout(() => {
      let frames = 0
      let worstMs = 0
      let start = 0
      let previous = 0
      frame = requestAnimationFrame(function tick(now) {
        if (start === 0) start = now
        else { frames += 1; worstMs = Math.max(worstMs, now - previous) }
        previous = now
        if (now - start < MEASURE_MS) { frame = requestAnimationFrame(tick); return }
        log(`${(frames * 1000 / (now - start)).toFixed(1)} fps, worst frame ${worstMs.toFixed(0)} ms: ${STEPS[index].name}`)
        runStep(index + 1)
      })
    }, SETTLE_MS)
  }
  runStep(0)
  return () => {
    stopped = true
    cancelAnimationFrame(frame)
    window.clearTimeout(timer)
    style.remove()
  }
}
