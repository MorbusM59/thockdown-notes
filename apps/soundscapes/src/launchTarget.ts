/**
 * Where the app was opened TO, from outside it: the home-screen widget's art
 * opens the dashboard's pool song list, its text the dashboard, its eye the
 * visualizer (the native half is MainActivity.LAUNCH_TARGET and
 * LaunchPlugin). A cold start delivers the target before the page exists, so
 * it is taken once when the page subscribes; a running page hears it as an
 * event.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type LaunchTarget = 'dashboard' | 'pool' | 'visualizer'

interface LaunchTargetPlugin {
  takeTarget(): Promise<{ target: string | null }>
  addListener(event: 'target', listener: (data: { target: string }) => void): Promise<PluginListenerHandle>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<LaunchTargetPlugin>('Launch') : null

function known(target: string | null | undefined): LaunchTarget | null {
  return target === 'dashboard' || target === 'pool' || target === 'visualizer' ? target : null
}

/** Calls `open` with each launch target, the one pending at subscription first. Returns the unsubscribe. */
export function subscribeLaunchTarget(open: (target: LaunchTarget) => void): () => void {
  if (!plugin) return () => {}
  let live = true
  let handle: PluginListenerHandle | null = null
  // Listen first, then take: a target delivered in between is still pending for the take, and taken once.
  void plugin.addListener('target', () => {
    void plugin.takeTarget().then(({ target }) => {
      const shown = known(target)
      if (live && shown) open(shown)
    })
  }).then((added) => {
    if (live) handle = added
    else void added.remove()
  })
  void plugin.takeTarget().then(({ target }) => {
    const shown = known(target)
    if (live && shown) open(shown)
  })
  return () => {
    live = false
    void handle?.remove()
  }
}
