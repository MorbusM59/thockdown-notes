/**
 * The phone's AUDIO DEVICE CONNECTION (AudioConnection.java, through
 * AudioRoutePlugin): the output media plays through, published as
 * `outputDevice.ts`'s source for the settings kept per device (the beat
 * delay); whether that output is connected (a disconnect halts everything
 * heard without touching what plays or the schedule, and a reconnect or the
 * listener's resume carries on); and the outputs the listener can pick.
 * The WebView cannot tell any of it: its media devices list no labels, and
 * its audio is not what the app plays (AudioOutput.java is). In a browser
 * the web source stays and the connection reads as always connected.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { setOutputDeviceSource } from '@thockdown/visualizer/sound/outputDevice'
import { installAudioConnection, type AudioConnectionState } from '@thockdown/visualizer/sound/audioConnection'

interface AudioRoutePlugin {
  get(): Promise<AudioConnectionState>
  resume(options: { id?: number }): Promise<void>
  addListener(event: 'change', listener: (data: AudioConnectionState) => void): Promise<PluginListenerHandle>
}

export function installAudioRoute(): void {
  if (!Capacitor.isNativePlatform()) return
  const registered = registerPlugin<AudioRoutePlugin>('AudioRoute')
  const publishState = installAudioConnection({ resume: (id) => { void registered.resume(id === undefined ? {} : { id }) } })
  setOutputDeviceSource((publish) => {
    const take = (next: AudioConnectionState) => {
      publishState(next)
      publish(next.name)
    }
    void registered.addListener('change', take)
    void registered.get().then(take, () => {})
  })
}
