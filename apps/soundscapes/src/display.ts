/**
 * The visualizer's display switches (MainActivity, DisplayPlugin): the x n
 * mode -- the whole page drawn at 1/n of the screen's resolution and scaled
 * up n times, so everything is n times larger and costs n squared less to
 * draw, applied only while the visualizer is open -- the system's bars
 * hidden for a page that has the whole screen, and the screen kept on.
 * and whether the screen is on its side, for an open note, which Android turns
 * (the keys stay clear of its home gesture that way, and are heard as ever).
 * Native only; in a browser none of it exists. The visualizer's orientation is
 * not here: the page turns its own root (screenFrame.ts) and the activity stays
 * portrait.
 *
 * WHAT IS SHOWN is changed in one place only, `useDisplayMode.ts`, which
 * runs every change (whole screen or not, double on or off) as one fixed
 * sequence; nothing else calls `setDisplayMode`.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'

export const MIN_DISPLAY_SCALE = 1

/**
 * What a change of mode did: the x n mode now in effect, the WebView's
 * new width in device pixels when the change was made under a frozen copy
 * of the screen (MainActivity's scaleCover), -1 when the scale did not change,
 * and the height of the system's navigation bar in CSS pixels, which the
 * browser no longer says once the bar is hidden.
 */
export interface DisplayApplied {
  scale: number
  width: number
  navigationBarPx: number
}

interface DisplayPlugin {
  setMode(options: { fullScreen: boolean, scale: number, landscape: boolean }): Promise<DisplayApplied>
  ready(): Promise<void>
  keepAwake(options: { on: boolean }): Promise<void>
  screenCorner(): Promise<{ radius: number }>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<DisplayPlugin>('Display') : null

/** Freezes the screen if the scale changes, then shows or hides the system's bars, turns the screen and applies the WebView's size and scale. */
export async function setDisplayMode(fullScreen: boolean, scale: number, landscape: boolean): Promise<DisplayApplied> {
  return plugin ? plugin.setMode({ fullScreen, scale, landscape }) : { scale: MIN_DISPLAY_SCALE, width: -1, navigationBarPx: 0 }
}

/** The page has drawn what the new mode shows: the frozen copy goes in the frame the WebView first draws it. */
export async function revealDisplay(): Promise<void> {
  if (plugin) await plugin.ready()
}

/** Keeps the screen on while the page is watched and not touched (speed reading). */
export async function keepScreenAwake(on: boolean): Promise<void> {
  if (plugin) await plugin.keepAwake({ on })
}

/** The radius of the screen's own rounded corners in CSS pixels at x 1, as Android reports it; 0 where it does not. */
export async function readScreenCorner(): Promise<number> {
  return plugin ? (await plugin.screenCorner()).radius : 0
}
