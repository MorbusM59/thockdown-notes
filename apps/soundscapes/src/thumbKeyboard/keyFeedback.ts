/**
 * WHAT A PRESS ON THE THUMB KEYBOARD SOUNDS AND FEELS LIKE. The sounds are the
 * desktop's keystroke sounds, played by the page itself: what the app plays
 * through its native output is made seconds ahead. They are heard only where
 * they arrive with the press, on the phone's speaker or a cable; the page's
 * sound goes where Android sends media, so any output connected by radio or
 * HDMI silences them, whichever output is picked for the music.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { activePreset } from '@thockdown/interaction/presetList'
import { isKeystrokeSoundAudible, KEYSTROKE_SOUND_KIND } from '@thockdown/keystrokes/keystrokeSounds'
import { BACKSPACE_KEY_VOICE, DELETION_VOICE, ENTER_KEY_VOICE } from '@thockdown/keystrokes/keyVoices'
import { typingSoundManager, type TypingSoundPlayOptions } from '@thockdown/keystrokes/TypingSoundManager'
import { readAudioConnection, subscribeAudioConnection, type AudioOutputKind } from '@thockdown/visualizer/sound/audioConnection'
import { hapticTap } from '../haptics'
import { readNotes, useNotes } from '../noteStore'
import type { KeyPress } from './ThumbKeyboard'

const PROMPT_OUTPUTS: ReadonlySet<AudioOutputKind> = new Set(['speaker', 'wired'])

// Seconds of sound kept ready. The browser's default is 4 ms, which ran dry
// again and again on a phone; at 16 it did not while clicks were played, and
// they are heard about 20 ms later (docs/failure-log.md, 2026-12-29).
typingSoundManager.setLatency(0.016)

const arePressesHeardInTime = () => readAudioConnection().outputs.every(({ kind }) => PROMPT_OUTPUTS.has(kind))

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}
const isPageVisible = () => document.visibilityState === 'visible'

/** Whether an output that would sound them late keeps the keys silent. */
export const useKeySoundsHeldBack = (): boolean => !useSyncExternalStore(subscribeAudioConnection, arePressesHeardInTime)

/** The keys' sounds, ready for as long as the keyboard is on screen: sound that runs costs battery even while it is silent. */
export function useKeySounds(): void {
  const { keystrokeSounds, keystrokesMuted } = useNotes()
  const heldBack = useKeySoundsHeldBack()
  const visible = useSyncExternalStore(subscribeVisibility, isPageVisible)
  const { settings } = activePreset(KEYSTROKE_SOUND_KIND, keystrokeSounds)
  const on = !keystrokesMuted && !heldBack && visible && isKeystrokeSoundAudible(settings)
  useEffect(() => typingSoundManager.setSound(settings), [settings])
  useEffect(() => {
    typingSoundManager.setTypingSoundEnabled(on)
    return () => typingSoundManager.setTypingSoundEnabled(false)
  }, [on])
}

const voiceOf = (key: string): TypingSoundPlayOptions => {
  if (key === 'Enter') return ENTER_KEY_VOICE
  if (key === 'Backspace') return { ...BACKSPACE_KEY_VOICE, ...DELETION_VOICE }
  return { keyId: `key:${key}` }
}

/** Every key is felt; those that type are heard too, from where they stand. */
export function pressFeedback({ key, across }: KeyPress): void {
  hapticTap(readNotes().haptics)
  if (key !== null) void typingSoundManager.playRandomClick({ ...voiceOf(key), pan: across })
}
