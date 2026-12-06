/**
 * The MIX's transport: the music and the soundscape played and paused
 * together, as the dashboard's transport button and the visualizer's orb both
 * drive them (one rule, so the two cannot disagree about what a tap does).
 *
 * A button shows what a press WILL DO, not what is: play while nothing is
 * heard, pause while anything is. There is no stop: pausing during a
 * scheduled run switches the schedule off, visibly, rather than holding it
 * back unseen (SoundscapePlaybackService.pauseAll). Shared by both apps.
 */
import { readNowPlaying } from './nowPlaying'

/** The soundscape's own mode, as each app's soundscape transport reports it. */
export type RegularMode = 'playing' | 'paused' | 'stopped'

/**
 * What the transport needs from the platform beyond the music (which it reaches
 * through `nowPlaying.ts`): whether the output is connected and how to resume
 * on it, and a log line. The phone installs its audio route and Playback log
 * (`installMixPorts`); the desktop's output is always connected and keeps no log.
 */
export type MixPorts = {
  readConnected: () => boolean
  resumeConnection: () => void
  log: (line: () => string) => void
}

let ports: MixPorts = { readConnected: () => true, resumeConnection: () => {}, log: () => {} }

export function installMixPorts(next: MixPorts): void {
  ports = next
}

/** Regular mode as this page sets it (MobileSoundscapeApp's `setRegularMode`). */
export type SoundscapeTransport = (mode: 'playing' | 'paused') => void

/** Whether the transport has anything to pause: the listener's music, or a soundscape heard (theirs or the schedule's). */
export function mixHeard(musicPlaying: boolean, soundscapeHeard: boolean): boolean {
  return musicPlaying || soundscapeHeard
}

/**
 * What a tap on the transport does, read from the live state rather than from
 * a caller's snapshot of it: while the output is disconnected (audioRoute.ts)
 * it resumes on the output available and changes nothing else; otherwise a
 * pause while anything is heard, a play while nothing is.
 */
export type MixTap = 'resume' | 'pause' | 'play'

/** A tap: resumes a disconnected output, else pauses whatever is heard (`pauseSoundscape`), else plays both. Returns what it did. */
export function toggleMix(heard: boolean, setSoundscape: SoundscapeTransport, pauseSoundscape: () => void): MixTap {
  ports.log(() => `toggleMix (heard ${heard}, connected ${ports.readConnected()})`)
  if (!ports.readConnected()) {
    ports.resumeConnection()
    return 'resume'
  }
  if (heard) {
    readNowPlaying().pauseMusic()
    pauseSoundscape()
    return 'pause'
  }
  void readNowPlaying().startMusic()
  setSoundscape('playing')
  return 'play'
}

/** Switches the soundscape's channel; switched in while the mix plays, the soundscape joins it at once rather than waiting for the next play. */
export function switchSoundscapeChannel(on: boolean, heard: boolean, soundscape: RegularMode, setSoundscape: SoundscapeTransport, setChannel: (on: boolean) => void): void {
  ports.log(() => `switchSoundscapeChannel ${on} (mix heard ${heard}, soundscape ${soundscape})`)
  if (on && heard && soundscape !== 'playing') setSoundscape('playing')
  setChannel(on)
}

/** Switches the music's channel; switched out, the music pauses, and switched in while the mix plays, it joins it at once. */
export function switchMusicChannel(on: boolean, heard: boolean): void {
  ports.log(() => `switchMusicChannel ${on} (mix heard ${heard})`)
  const music = readNowPlaying()
  music.setMusicChannel(on)
  if (on && heard) void music.startMusic()
}
