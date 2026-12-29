/**
 * WHAT THE THUMB KEYBOARD'S KEYS TYPE: the characters of its pages, by the
 * slots of keyboardLayout.ts, and what Shift does. QWERTZ, with comma and
 * period in the two places the letters leave.
 */
import type { KeySlot } from './keyboardLayout'

/** Three lines for each thumb, each written from left to right as it is seen. */
interface KeyPage {
  readonly left: readonly [string, string, string]
  readonly right: readonly [string, string, string]
}

type PageName = 'letters' | 'symbols'

/** Each page as it is, and with Shift. */
export const KEY_PAGES: Readonly<Record<PageName, { readonly plain: KeyPage; readonly shifted: KeyPage }>> = {
  letters: {
    plain: { left: ['qwert', 'asdfg', 'yxcv'], right: ['zuiop', 'hjkl.', 'bnm,'] },
    shifted: { left: ['QWERT', 'ASDFG', 'YXCV'], right: ['ZUIOP', 'HJKL:', 'BNM;'] },
  },
  symbols: {
    plain: { left: ['12345', '-\'":;', '#*_`'], right: ['67890', '/()!?', 'äöüß'] },
    shifted: { left: ['+=<>~', '@&%$€', '„“”’'], right: ['[]{}|', '\\^°§–', 'ÄÖÜẞ'] },
  },
}

/** `once`: for the next character; `held`: for as long as a thumb is on Shift. */
export type ShiftState = 'off' | 'once' | 'locked' | 'held'

export interface KeyboardState {
  readonly page: PageName
  readonly shift: ShiftState
}

export const START_STATE: KeyboardState = { page: 'letters', shift: 'off' }

/** The character a letter's slot types, or null for any other slot. */
export function characterAt({ page, shift }: KeyboardState, slot: KeySlot): string | null {
  if (slot.kind !== 'letter') return null
  const line = KEY_PAGES[page][shift === 'off' ? 'plain' : 'shifted'][slot.side][slot.line]
  return line[slot.side === 'left' ? slot.place : line.length - 1 - slot.place]
}

/** A tap on Shift is for one character, the next one locks it, the third lets go. */
export const pressShift = (state: KeyboardState): KeyboardState =>
  ({ ...state, shift: state.shift === 'off' ? 'once' : state.shift === 'once' ? 'locked' : 'off' })

/** After a character: a Shift for one is used up, unless the thumb is still on it. */
export function afterCharacter(state: KeyboardState, shiftDown: boolean): KeyboardState {
  if (state.shift !== 'once') return state
  return { ...state, shift: shiftDown ? 'held' : 'off' }
}

export const releaseShift = (state: KeyboardState): KeyboardState => (state.shift === 'held' ? { ...state, shift: 'off' } : state)

export const switchPage = ({ page }: KeyboardState): KeyboardState => ({ page: page === 'letters' ? 'symbols' : 'letters', shift: 'off' })
