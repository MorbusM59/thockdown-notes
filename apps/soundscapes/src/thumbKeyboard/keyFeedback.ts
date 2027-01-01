/**
 * WHAT A PRESS ON THE THUMB KEYBOARD SOUNDS AND FEELS LIKE. The sounds are the
 * desktop's keystroke sounds.
 *
 * On the phone Android hears and feels a landing thumb by itself
 * (nativeKeySounds.ts), before this page has the touch: what is said here is
 * where the keys stand and what each will sound like next. A browser plays
 * each press as it comes.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { isKeystrokeSoundAudible } from '@thockdown/keystrokes/keystrokeSounds'
import { BACKSPACE_KEY_VOICE, DELETION_VOICE, ENTER_KEY_VOICE } from '@thockdown/keystrokes/keyVoices'
import { TypingSoundManager, typingSoundManager, type TypingSoundPlayOptions } from '@thockdown/keystrokes/TypingSoundManager'
import { readFrameTurn } from '@thockdown/interaction/screenFrame'
import { hapticTap } from '../haptics'
import { nativeKeySounds, NativeKeystrokeOutput, traceKeySounds, voiceNumbers } from '../nativeKeySounds'
import { readKeyboard, useKeyboard, useNotes } from '../noteStore'
import type { KeyPress, KeysOnScreen } from './ThumbKeyboard'

const sounds = nativeKeySounds ? new TypingSoundManager(new NativeKeystrokeOutput(nativeKeySounds)) : typingSoundManager

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}
const isPageVisible = () => document.visibilityState === 'visible'

/** The key's voice, from where it stands; none for a key that types nothing. */
function soundOf({ key, across }: KeyPress): TypingSoundPlayOptions | null {
  if (key === null) return null
  const voice = key === 'Enter' ? ENTER_KEY_VOICE : key === 'Backspace' ? { ...BACKSPACE_KEY_VOICE, ...DELETION_VOICE } : { keyId: `key:${key}` }
  return { ...voice, pan: across }
}

function nextVoice(press: KeyPress): number[] | null {
  const sound = soundOf(press)
  const voice = sound && sounds.voiceOf(sound)
  return voice && voiceNumbers(voice)
}

/** The keys as Android has them, and where the board stood on the page. */
let armed: { keys: KeysOnScreen; left: number; top: number; width: number } | null = null

/** Not in a turned visualizer, whose board Android would look for upright: there each press is played as the page has it. */
function arm(keys: KeysOnScreen): void {
  if (!nativeKeySounds) return
  if (readFrameTurn() !== 0) {
    armed = null
    nativeKeySounds.disarm()
    return
  }
  const { left, top, width, height } = keys.board.getBoundingClientRect()
  armed = { keys, left, top, width }
  nativeKeySounds.arm({
    left,
    top,
    width,
    height,
    pixelRatio: window.devicePixelRatio,
    keys: keys.layout.keys.map(({ x, y, stretch, touch, slot }, index) => ({ x, y, stretch, touch, slides: slot.kind === 'letter' || (slot.kind === 'bar' && keys.isBarEdited), voice: nextVoice(keys.presses[index]) })),
    haptics: readKeyboard().haptics,
  })
}

/**
 * The keys heard and felt for as long as the keyboard is `shown`, and not
 * longer: sound that runs costs battery even while it is silent. Returns what
 * takes the keys whenever they stand elsewhere or type something else.
 */
export function useKeyFeedback(shown: boolean): (keys: KeysOnScreen) => void {
  const { keystrokesMuted } = useNotes()
  const { sound: settings, haptics } = useKeyboard()
  const visible = useSyncExternalStore(subscribeVisibility, isPageVisible)
  const on = shown && !keystrokesMuted && visible && isKeystrokeSoundAudible(settings)
  const keysRef = useRef<KeysOnScreen | null>(null)
  useEffect(() => sounds.setSound(settings), [settings])
  useEffect(() => {
    sounds.setTypingSoundEnabled(on)
    return () => sounds.setTypingSoundEnabled(false)
  }, [on])
  useEffect(() => {
    if (!shown) return undefined
    return () => {
      armed = null
      nativeKeySounds?.disarm()
    }
  }, [shown])
  // After those above: a voice is worked out from what they set.
  useEffect(() => { if (shown && keysRef.current) arm(keysRef.current) }, [settings, on, haptics, shown])
  return (keys) => {
    keysRef.current = keys
    if (shown) arm(keys)
  }
}

/** Every key is felt; those that type are heard too. */
export function pressFeedback(press: KeyPress): void {
  if (nativeKeySounds && !press.isRepeat && readFrameTurn() === 0) {
    // Heard and felt already. A press is no two times the same: Android gets the next one's.
    traceKeySounds()
    if (!armed) return
    const { left, top, width } = armed.keys.board.getBoundingClientRect()
    if (left !== armed.left || top !== armed.top || width !== armed.width) arm(armed.keys)
    else nativeKeySounds.setVoice({ key: press.index, voice: nextVoice(press) })
    return
  }
  hapticTap(readKeyboard().haptics)
  const sound = soundOf(press)
  if (sound) sounds.playRandomClick(sound)
}
