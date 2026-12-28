/**
 * Characters typed with two keys, ´ and then e, on a connected keyboard. A
 * text field has Android put them together; the Editor is none, and the page
 * is told of the first key only that it is a dead one. So Android's side
 * composes them (DeadKeys.java) while a page asks for it, and hands over
 * what comes of it.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

interface KeyboardPlugin {
  compose(options: { on: boolean }): Promise<void>
  addListener(event: 'composed', listener: (event: { characters: string }) => void): Promise<PluginListenerHandle>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<KeyboardPlugin>('Keyboard') : null

/** Hands every composed character to `take` until the returned function is called. */
export function takeComposedCharacters(take: (characters: string) => void): () => void {
  if (!plugin) return () => {}
  const listening = plugin.addListener('composed', ({ characters }) => take(characters))
  void plugin.compose({ on: true })
  return () => {
    void plugin.compose({ on: false })
    void listening.then((handle) => handle.remove())
  }
}
