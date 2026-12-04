/**
 * The MIX's transport: the music and the soundscape played and paused
 * together, as the dashboard's transport button and the visualizer's orb both
 * drive them (one rule, so the two cannot disagree about what a tap does).
 *
 * A button shows what a press WILL DO, not what is: play while nothing is
 * heard, pause while anything is. There is no stop: pausing during a
 * scheduled run switches the schedule off, visibly, rather than holding it
 * back unseen (SoundscapePlaybackService.pauseAll).
 */
import { logPlayback } from './playbackLog'
import { pauseMusic, startMusic } from './mobileMusicPlayer'
import type { RegularMode } from './backgroundAudioHost'
import { readAudioConnection, resumeAudioConnection } from './audioRoute'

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
  logPlayback(() => `toggleMix (heard ${heard}, connected ${readAudioConnection().connected})`)
  if (!readAudioConnection().connected) {
    resumeAudioConnection()
    return 'resume'
  }
  if (heard) {
    pauseMusic()
    pauseSoundscape()
    return 'pause'
  }
  void startMusic()
  setSoundscape('playing')
  return 'play'
}

/** Switches the soundscape's channel; switched in while the mix plays, the soundscape joins it at once rather than waiting for the next play. */
export function switchSoundscapeChannel(on: boolean, heard: boolean, soundscape: RegularMode, setSoundscape: SoundscapeTransport, setChannel: (on: boolean) => void): void {
  logPlayback(() => `switchSoundscapeChannel ${on} (mix heard ${heard}, soundscape ${soundscape})`)
  if (on && heard && soundscape !== 'playing') setSoundscape('playing')
  setChannel(on)
}
