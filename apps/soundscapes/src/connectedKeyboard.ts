/**
 * A CONNECTED KEYBOARD, as Android tells of it (KeyboardPlugin.java).
 *
 * Whether there is one: the app's own keyboard is drawn only while there is
 * none, and comes and goes with it in the middle of a text.
 *
 * Characters typed with two keys, ´ and then e: a text field has Android put
 * them together; the Editor is none, and the page
 * is told of the first key only that it is a dead one. So Android's side
 * composes them (DeadKeys.java) while a page asks for it, and hands over
 * what comes of it.
 */
import { useSyncExternalStore } from 'react'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

interface KeyboardPlugin {
  compose(options: { on: boolean }): Promise<void>
  isConnected(): Promise<{ connected: boolean }>
  addListener(event: 'composed', listener: (event: { characters: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'connected', listener: (event: { connected: boolean }) => void): Promise<PluginListenerHandle>
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<KeyboardPlugin>('Keyboard') : null

let connected = false
const listeners = new Set<() => void>()

/** Also for a check in a browser, which cannot tell. */
export function setConnected(now: boolean): void {
  if (now === connected) return
  connected = now
  for (const listener of listeners) listener()
}

/** Follows the keyboards from here on. */
export function installConnectedKeyboard(): void {
  if (!plugin) return
  void plugin.addListener('connected', (event) => setConnected(event.connected))
  void plugin.isConnected().then((event) => setConnected(event.connected))
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useConnectedKeyboard = (): boolean => useSyncExternalStore(subscribe, () => connected)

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
