/**
 * THE AUDIO OUTPUT CONNECTION as the Soundkeeper shows it: the output media
 * plays through, whether it is connected (a disconnect halts what is heard;
 * the transport's tap resumes, `mixTransport.ts`), and the outputs the
 * listener can pick. Each app installs its source (`installAudioConnection`):
 * the phone its AudioRoute plugin (apps/soundscapes/src/audioRoute.ts).
 * Without one the output reads as always connected, with nothing to pick.
 */

/** How the app draws an output: speaker, a cable (jack, USB, line), Bluetooth, HDMI, a hearing aid. */
export type AudioOutputKind = 'speaker' | 'wired' | 'bluetooth' | 'hdmi' | 'hearing'

export interface AudioOutputChoice {
  id: number
  kind: AudioOutputKind
  name: string
  /** Media plays through it now. */
  active: boolean
}

export interface AudioConnectionState {
  name: string
  connected: boolean
  outputs: readonly AudioOutputChoice[]
}

let state: AudioConnectionState = { name: '', connected: true, outputs: [] }
const listeners = new Set<() => void>()
let resume: (id?: number) => void = () => {}

/** The platform's source: it publishes every change and resumes on an output. */
export function installAudioConnection(source: { resume: (id?: number) => void }): (next: AudioConnectionState) => void {
  resume = source.resume
  return (next) => {
    state = next
    for (const listener of listeners) listener()
  }
}

export function subscribeAudioConnection(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function readAudioConnection(): AudioConnectionState {
  return state
}

/** Connected again: on the output `id`, or without one on whatever the system routes to. */
export function resumeAudioConnection(id?: number): void {
  resume(id)
}

/** The Font Awesome solid icon of an output kind; Bluetooth's is a brand glyph, drawn by `AudioOutputIcon` from its SVG path rather than shipping the whole brands font for it. */
export function audioOutputIcon(kind: AudioOutputKind): string {
  switch (kind) {
    case 'speaker': return 'fa-volume-high'
    case 'wired': return 'fa-plug'
    case 'bluetooth': return 'fa-bluetooth-b'
    case 'hdmi': return 'fa-tv'
    case 'hearing': return 'fa-ear-listen'
  }
}

/** Font Awesome Free's bluetooth-b (CC BY 4.0), viewBox 0 0 256 512. */
export const BLUETOOTH_B_PATH = 'M164.9 260L257.5 156.7 111.6 0 111.6 206.3 25.4 120.2-6 151.6 102.1 260-6 368.4 25.4 399.8 111.6 313.7 114.3 512 262.8 363.4 164.9 260zm40.9-103l-50 50-.3-100.3 50.3 50.3zm-50 156l50 50-50.3 50.3 .3-100.3z'

