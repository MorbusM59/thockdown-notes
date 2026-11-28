/**
 * The visualizer's display switches (MainActivity, DisplayPlugin), both
 * applied only while it is open: the x n mode -- the whole page drawn at 1/n of the screen's resolution and
 * scaled up n times, so everything is n times larger and costs n squared
 * less to draw -- and the visualizer's orientation, portrait or landscape,
 * chosen rather than detected, applied only while the visualizer is open
 * (the rest of the app is always portrait). Native only; in a browser neither exists.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'

export const MIN_DISPLAY_SCALE = 1

export interface DisplayState {
  scale: number
  landscape: boolean
}

/**
 * What a change of x n mode did: the mode now in effect, and the WebView's
 * new width in device pixels when the change was made under a copy of the
 * screen (MainActivity's scaleCover), -1 when nothing changed.
 */
interface DisplayApplied {
  scale: number
  width: number
}

interface DisplayPlugin {
  get(): Promise<DisplayState>
  setScale(options: { scale: number }): Promise<DisplayApplied>
  setLandscape(options: { landscape: boolean }): Promise<void>
  setVisualizerOpen(options: { open: boolean }): Promise<DisplayApplied>
  ready(): Promise<void>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<DisplayPlugin>('Display') : null

export async function readDisplay(): Promise<DisplayState> {
  return plugin ? plugin.get() : { scale: MIN_DISPLAY_SCALE, landscape: false }
}

/**
 * Renders a page for the x n mode in effect: `commit(scale)` resolves once
 * the page's DOM is the one for that mode (React committed it).
 */
export type DisplayCommit = (scale: number) => Promise<void>

/**
 * A change of x n mode is ONE frame on screen. The native side copies the
 * screen, lays the copy over it and changes the WebView's size and scale
 * under it; this waits for the page's viewport to reach the new size, lets
 * the page render for the new mode (`commit`), and only then tells the
 * native side, which takes the copy away in the frame the WebView first
 * draws that state. Waiting on the viewport is bounded by the native
 * cover's own bound, after which the copy is gone anyway.
 */
async function settle(applied: DisplayApplied, commit: DisplayCommit): Promise<void> {
  if (applied.width < 0) return commit(applied.scale)
  await viewportReaches(applied.width)
  await commit(applied.scale)
  await plugin?.ready()
}

const VIEWPORT_BOUND_MS = 1000

function viewportReaches(width: number): Promise<void> {
  const reached = () => Math.abs(Math.round(window.innerWidth * window.devicePixelRatio) - width) <= 1
  if (reached()) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('resize', check)
      clearTimeout(bound)
      resolve()
    }
    const check = () => { if (reached()) done() }
    const bound = setTimeout(done, VIEWPORT_BOUND_MS)
    window.addEventListener('resize', check)
  })
}

export async function setDisplayScale(scale: number, commit: DisplayCommit): Promise<void> {
  if (plugin) await settle(await plugin.setScale({ scale }), commit)
  else await commit(MIN_DISPLAY_SCALE)
}

export async function setLandscape(landscape: boolean): Promise<void> {
  if (plugin) await plugin.setLandscape({ landscape })
}


/** Reports the visualizer open or closed; its orientation applies only while open. */
export async function setVisualizerOpen(open: boolean, commit: DisplayCommit): Promise<void> {
  if (plugin) await settle(await plugin.setVisualizerOpen({ open }), commit)
  else await commit(MIN_DISPLAY_SCALE)
}
