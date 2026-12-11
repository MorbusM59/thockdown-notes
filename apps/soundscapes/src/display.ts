/**
 * The visualizer's display switches (MainActivity, DisplayPlugin): the x n
 * mode -- the whole page drawn at 1/n of the screen's resolution and scaled
 * up n times, so everything is n times larger and costs n squared less to
 * draw, applied only while the visualizer is open. Native only; in a
 * browser it does not exist. The visualizer's orientation is not here: the
 * page turns its own root (screenFrame.ts) and the activity is always
 * portrait.
 *
 * WHAT IS SHOWN is changed in one place only, `useDisplayMode.ts`, which
 * runs every change (visualizer in or out, double on or off) as one fixed
 * sequence; nothing else calls `setDisplayMode`.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'

export const MIN_DISPLAY_SCALE = 1

/**
 * What a change of mode did: the x n mode now in effect, and the WebView's
 * new width in device pixels when the change was made under a frozen copy
 * of the screen (MainActivity's scaleCover), -1 when the scale did not change.
 */
export interface DisplayApplied {
  scale: number
  width: number
}

interface DisplayPlugin {
  setMode(options: { visualizer: boolean, scale: number }): Promise<DisplayApplied>
  ready(): Promise<void>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<DisplayPlugin>('Display') : null

/** Freezes the screen if the scale changes, then applies the visualizer's open state and the WebView's size and scale. */
export async function setDisplayMode(visualizer: boolean, scale: number): Promise<DisplayApplied> {
  return plugin ? plugin.setMode({ visualizer, scale }) : { scale: MIN_DISPLAY_SCALE, width: -1 }
}

/** The page has drawn what the new mode shows: the frozen copy goes in the frame the WebView first draws it. */
export async function revealDisplay(): Promise<void> {
  if (plugin) await plugin.ready()
}
