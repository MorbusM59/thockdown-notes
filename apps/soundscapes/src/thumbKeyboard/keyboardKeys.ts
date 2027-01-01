/**
 * WHAT THE THUMB KEYBOARD'S KEYS TYPE: the characters of its pages, by the
 * slots of keyboardLayout.ts, and what a slide on a key makes of its character
 * (keyDrag.ts). QWERTZ, with comma and period in the two places the letters
 * leave. There is no Shift: a slide up types a key's second character, which
 * for a letter is its capital.
 */
import { AS_TYPED, capitalOf, type Amendment } from '../typedLetter'
import type { KeyDrag } from './keyDrag'
import type { KeySlot } from './keyboardLayout'

/** Three lines for each thumb, each written from left to right as it is seen. */
interface KeyPage {
  readonly left: readonly [string, string, string]
  readonly right: readonly [string, string, string]
}

export type PageName = 'letters' | 'symbols'

/** Each page as a tap types it, and as a slide up does. */
export const KEY_PAGES: Readonly<Record<PageName, { readonly tap: KeyPage; readonly up: KeyPage }>> = {
  letters: {
    tap: { left: ['qwert', 'asdfg', 'yxcv'], right: ['zuiop', 'hjkl.', 'bnm,'] },
    up: { left: ['QWERT', 'ASDFG', 'YXCV'], right: ['ZUIOP', 'HJKL?', 'BNM;'] },
  },
  symbols: {
    tap: { left: ['12345', '-\'":;', '#*_`'], right: ['67890', '/()!?', 'äöüß'] },
    up: { left: ['+=<>~', '@&%$€', '„“”’'], right: ['[]{}|', '\\^°§–', 'ÄÖÜẞ'] },
  },
}

/** What a slide down types on a key that is no letter's, where it types anything. */
const MARKS_DOWN: Readonly<Partial<Record<string, string>>> = { '.': '!', ',': ':' }

/** What a slide to the middle offers on a letter's key, nearest first; the first is also what a slide down types until another was picked. */
export const ACCENTS: Readonly<Partial<Record<string, string>>> = {
  a: 'äàáâå', c: 'çćč', e: 'éèêë', i: 'íîïì', l: 'ł', n: 'ñń', o: 'öóôœø', s: 'ßśš', u: 'üúùû', y: 'ýÿ', z: 'žźż',
}

/** The one last picked, by the letter. */
export type PickedAccents = Readonly<Partial<Record<string, string>>>

/** What was stored, as far as it is still on offer. */
export function sanitizePickedAccents(stored: unknown): PickedAccents {
  if (typeof stored !== 'object' || stored === null) return {}
  return Object.fromEntries(Object.entries(stored).filter(([letter, accent]) => typeof accent === 'string' && accent.length === 1 && Object.hasOwn(ACCENTS, letter) && ACCENTS[letter]?.includes(accent)))
}

/** What a letter's slot types, or null for any other slot. */
export function charactersAt(page: PageName, slot: KeySlot): { tap: string; up: string } | null {
  if (slot.kind !== 'letter') return null
  const { side, line, place } = slot
  const read = (keys: KeyPage) => keys[side][line][side === 'left' ? place : keys[side][line].length - 1 - place]
  return { tap: read(KEY_PAGES[page].tap), up: read(KEY_PAGES[page].up) }
}

/** What stands on a key: a letter as its capital, as on a keycap, any other character with what slides up and down on it type. */
export function faceOf({ tap, up }: { tap: string; up: string }): { main: string; up: string | null; down: string | null } {
  if (up !== capitalOf(tap)) return { main: tap, up, down: MARKS_DOWN[tap] ?? null }
  // No keycap shows the capital of ß.
  return { main: tap === 'ß' ? tap : up, up: null, down: null }
}

/** What a slide makes of the character a key has typed. One that has nothing to offer leaves it. */
export function amendmentFor({ tap, up }: { tap: string; up: string }, drag: KeyDrag | null, picked: PickedAccents): Amendment {
  if (!drag) return AS_TYPED
  const accents = ACCENTS[tap] ?? ''
  switch (drag.direction) {
    case 'up': return { kind: 'become', text: up }
    case 'down': {
      const text = MARKS_DOWN[tap] ?? picked[tap] ?? accents[0]
      return text === undefined ? AS_TYPED : { kind: 'become', text }
    }
    case 'center': return accents === '' ? AS_TYPED : { kind: 'become', text: accents[Math.min(drag.step, accents.length - 1)] }
    // An S does not ask for the ß of a word to be a capital.
    case 'side': return capitalOf(tap) === tap ? AS_TYPED : { kind: 'capitalize earlier', among: tap + accents.replace('ß', '') }
  }
}
