/**
 * THE DESKTOP'S AUDIO OUTPUT CONNECTION (`audioConnection.ts`'s source), the
 * phone's rules on the page's own media devices (Joe, 2026-12-21):
 *
 * - The outputs the listener can pick are the system's audio outputs, named
 *   by their labels; a pick sends everything the app plays there, the
 *   keystroke sounds included (`audioOutputBus.ts`'s `setOutputSink`), and
 *   is remembered (App's `audioOutputDeviceId`).
 * - The output heard is the picked one, or the system's default while none
 *   is picked or the picked one is absent at start.
 * - When the output heard DISAPPEARS while anything is heard, everything is
 *   HALTED where it is (`haltOutput`, the music player's `halt`) and the
 *   connection reads as disconnected; nothing about what plays changes. The
 *   transport's tap (mixTransport.ts) or a pick resumes on the output
 *   available. With nothing heard, the output simply follows.
 * - The beat delay kept per device follows the output heard (`outputDevice.ts`).
 */
import { haltOutput, resumeOutput, setOutputSink } from '@thockdown/soundscape/audioOutputBus'
import { installAudioConnection, type AudioOutputChoice, type AudioOutputKind } from '@thockdown/visualizer/sound/audioConnection'
import { musicPlayerService } from '@thockdown/visualizer/sound/MusicPlayerService'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { setOutputDeviceSource } from '@thockdown/visualizer/sound/outputDevice'
import { soundscapeHeardGain } from '@thockdown/soundscape/soundscapeTap'

const DEFAULT_ID = 'default'

/** How an output is drawn, guessed from its label: the page is told no more. */
export function outputKindOf(label: string): AudioOutputKind {
  if (/bluetooth|airpods|buds|\bbt\b|hands-?free/i.test(label)) return 'bluetooth'
  if (/hdmi|displayport|\bdp\b|\btv\b|monitor|nvidia high definition/i.test(label)) return 'hdmi'
  if (/head(phone|set)|earphone|usb|line out|jack|digital|s\/pdif|optical/i.test(label)) return 'wired'
  return 'speaker'
}

/** A label as the picker shows it: without the system's "Default - " or "Communications - " prefix. */
export function outputNameOf(label: string): string {
  return label.replace(/^(default|communications)\s*-\s*/i, '').trim() || 'Audio output'
}

let devices: MediaDeviceInfo[] = []
/** The device picked ('' for none: the system's default). */
let chosen = ''
/** The group of the device heard on, to tell when it is gone. */
let heardGroup: string | null = null
let connected = true
let onChoose: (deviceId: string) => void = () => {}
let publishState: ((next: { name: string, connected: boolean, outputs: readonly AudioOutputChoice[] }) => void) | null = null
let publishName: ((name: string) => void) | null = null
/** Stable numeric ids for device ids, the port's currency. */
const numbers = new Map<string, number>()
const numberOf = (deviceId: string) => {
  let number = numbers.get(deviceId)
  if (number === undefined) { number = numbers.size + 1; numbers.set(deviceId, number) }
  return number
}

const realOutputs = () => devices.filter((device) => device.deviceId !== DEFAULT_ID && device.deviceId !== 'communications')
const defaultGroup = () => devices.find((device) => device.deviceId === DEFAULT_ID)?.groupId ?? realOutputs()[0]?.groupId ?? null
/** The device the sound goes to now: the picked one while it is present, else the system's default. */
const sinkDevice = () => devices.find((device) => device.deviceId === chosen) ?? null
const heardDevice = () => sinkDevice() ?? realOutputs().find((device) => device.groupId === defaultGroup()) ?? null

function anythingHeard(): boolean {
  return readNowPlaying().musicPlaying || soundscapeHeardGain() > 0
}

function publish(): void {
  const heard = heardDevice()
  const outputs = realOutputs().map((device): AudioOutputChoice => ({
    id: numberOf(device.deviceId),
    kind: outputKindOf(device.label),
    name: outputNameOf(device.label),
    active: device.deviceId === heard?.deviceId,
  }))
  const name = heard ? outputNameOf(heard.label) : ''
  publishState?.({ name, connected, outputs })
  if (connected) publishName?.(name)
}

async function refresh(): Promise<void> {
  try {
    devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audiooutput')
  } catch {
    devices = []
  }
  const group = heardDevice()?.groupId ?? null
  if (connected && heardGroup !== null && group !== heardGroup && !devices.some((device) => device.groupId === heardGroup) && anythingHeard()) {
    // The output heard is gone while something is heard: halt (the phone's rule).
    connected = false
    haltOutput()
    musicPlayerService.halt()
  } else if (connected) {
    heardGroup = group
    void setOutputSink(sinkDevice()?.deviceId ?? '')
  }
  publish()
}

/** Connected again: on the output `number` picked, or on whatever is available. */
function resume(number?: number): void {
  const picked = number === undefined ? null : [...numbers].find(([, value]) => value === number)?.[0] ?? null
  if (picked !== null) {
    chosen = picked
    onChoose(picked)
  }
  void setOutputSink(sinkDevice()?.deviceId ?? '')
  heardGroup = heardDevice()?.groupId ?? null
  if (!connected) {
    connected = true
    musicPlayerService.unhalt()
    void resumeOutput()
  }
  publish()
}

/**
 * Installs the source, once at start-up. `remember` persists a pick; the
 * remembered one arrives through `useOutputChoice` once the app state is read.
 */
export function installDesktopAudioConnection(remember: (deviceId: string) => void): void {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return
  onChoose = remember
  publishState = installAudioConnection({ resume })
  setOutputDeviceSource((found) => {
    publishName = found
    publish()
  })
  navigator.mediaDevices.addEventListener('devicechange', () => void refresh())
  void refresh()
}

/** The output remembered from the last session (or '' for the system's default), applied as the app state is read. */
export function setRememberedOutput(deviceId: string): void {
  if (deviceId === chosen) return
  chosen = deviceId
  if (connected) {
    void setOutputSink(sinkDevice()?.deviceId ?? '')
    heardGroup = heardDevice()?.groupId ?? null
  }
  publish()
}
