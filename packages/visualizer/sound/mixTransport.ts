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
import { readAudioConnection, resumeAudioConnection } from './audioConnection'

/** The soundscape's own mode, as each app's soundscape transport reports it. */
export type RegularMode = 'playing' | 'paused' | 'stopped'

/**
 * What the transport needs from the platform beyond the music (`nowPlaying.ts`)
 * and the output (`audioConnection.ts`): a log line. The phone installs its
 * Playback log (`installMixPorts`); the desktop keeps none.
 */
export type MixPorts = {
  log: (line: () => string) => void
}

let ports: MixPorts = { log: () => {} }

export function installMixPorts(next: MixPorts): void {
  ports = next
}

/** Regular mode as this page sets it (MobileSoundscapeApp's `setRegularMode`). */
export type SoundscapeTransport = (mode: 'playing' | 'paused') => void

/**
 * The soundscape as the transport reaches it from outside a transport button:
 * whether it is heard, its regular mode's setter and its channel switch. Each
 * app installs its own while it is mounted (`installMixSoundscape`); none
 * means no soundscape.
 */
export type MixSoundscape = { heard: boolean; set: SoundscapeTransport; setChannel: (on: boolean) => void }

let soundscapePort: MixSoundscape | null = null

export function installMixSoundscape(next: MixSoundscape | null): void {
  soundscapePort = next
}

/** The Soundkeeper tab something was picked to play in (`playFrom`). */
export type MixSource = 'dashboard' | 'songs' | 'soundscapes'

/**
 * Something PICKED to play now, by the tab it was picked in
 * (docs/soundkeeper-session.md, rules N1-N3); called just before the pick
 * itself plays, after any change of soundscape preset was made:
 * - DASHBOARD (the pool list, and the visualizer's song list, which shows the
 *   same pool): regular playback. A pick is navigation of what plays, like next
 *   and previous, so from silence it starts the mix as play does, the
 *   soundscape with it; while anything is heard only the song changes.
 * - SONGS: the music alone. The music channel goes in and the soundscape's out.
 * - SOUNDSCAPES: the soundscape alone. The soundscape channel goes in, the
 *   music's out, and the soundscape plays.
 */
export function playFrom(source: MixSource): void {
  const music = readNowPlaying()
  const heard = mixHeard(music.musicPlaying, soundscapePort?.heard ?? false)
  ports.log(() => `playFrom ${source} (heard ${heard})`)
  if (source === 'dashboard') {
    if (!heard) soundscapePort?.set('playing')
  } else if (source === 'songs') {
    music.setMusicChannel(true)
    soundscapePort?.setChannel(false)
  } else {
    music.setMusicChannel(false)
    soundscapePort?.setChannel(true)
    soundscapePort?.set('playing')
  }
}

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
  ports.log(() => `toggleMix (heard ${heard}, connected ${readAudioConnection().connected})`)
  if (!readAudioConnection().connected) {
    resumeAudioConnection()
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

/**
 * Switches the soundscape's channel; switched in while the mix plays, the
 * soundscape joins it at once rather than waiting for the next play.
 *
 * A soundscape still playing with its channel out is not heard, so the mix
 * can be silent with it playing; switching it in then makes the mix HEARD,
 * and the music, if its channel is in, starts with it. Without that the
 * transport would show playing over a music channel that is in and silent
 * (docs/failure-log.md, 2026-12-20). The rule is the one every switch keeps:
 * while the mix is heard, every channel switched in plays.
 */
export function switchSoundscapeChannel(on: boolean, heard: boolean, soundscape: RegularMode, setSoundscape: SoundscapeTransport, setChannel: (on: boolean) => void): void {
  ports.log(() => `switchSoundscapeChannel ${on} (mix heard ${heard}, soundscape ${soundscape})`)
  if (on && heard && soundscape !== 'playing') setSoundscape('playing')
  setChannel(on)
  if (on && !heard && soundscape === 'playing') void readNowPlaying().startMusic()
}

/** Switches the music's channel; switched out, the music pauses, and switched in while the mix plays, it joins it at once. */
export function switchMusicChannel(on: boolean, heard: boolean): void {
  ports.log(() => `switchMusicChannel ${on} (mix heard ${heard})`)
  const music = readNowPlaying()
  music.setMusicChannel(on)
  if (on && heard) void music.startMusic()
}
