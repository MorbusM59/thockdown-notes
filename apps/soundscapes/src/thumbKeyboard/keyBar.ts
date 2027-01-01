/**
 * THE KEY BAR: the lowest row of the thumb keyboard, eight sections the reader
 * gives keys to. Neighbors with the same key are one key, as wide as they are
 * together. What its keys do is Keys.tsx's.
 */
import { FORMAT_BUTTONS } from '../formatButtons'

/** What a section does, by the thumb's way on it. So far a thumb only taps; slides would stand beside that. */
export interface BarSection {
  /** A `BarKey`'s id. */
  readonly tap: string
}
/** Eight of them, from left to right. */
export type KeyBar = readonly BarSection[]

/** A key a section can be given. */
export interface BarKey {
  /** What it types, as a `keydown` names it, or the name of what it does instead. */
  readonly id: string
  readonly name: string
  /** An icon, or what is written on it. */
  readonly icon?: string
  readonly face?: string
}

/** Turns the letters' keys to numbers and symbols, and back. The Editor's bar above the keys has it, except in the place of the text formats (KeyboardDock.tsx); a section can have it as well. */
export const PAGE_KEY = 'page'

const TYPING_KEYS: readonly BarKey[] = [
  { id: 'Backspace', name: 'Backspace', icon: 'fa-delete-left' },
  { id: ' ', name: 'Space', face: '' },
  { id: 'Enter', name: 'Enter', icon: 'fa-arrow-turn-down fa-rotate-90' },
  { id: PAGE_KEY, name: 'Numbers and symbols', face: '123' },
  { id: 'ArrowLeft', name: 'Caret left', icon: 'fa-arrow-left' },
  { id: 'ArrowRight', name: 'Caret right', icon: 'fa-arrow-right' },
]
const CHARACTER_KEYS: readonly BarKey[] = [...'#-*_`>.,:;!?\'"()[]/|+=@&'].map((character) => ({ id: character, name: character, face: character }))
/** What only the Editor's text has a use for. */
const TEXT_KEYS: readonly BarKey[] = [
  { id: 'undo', name: 'Undo', icon: 'fa-rotate-left' },
  { id: 'redo', name: 'Redo', icon: 'fa-rotate-right' },
  { id: 'Tab', name: 'Indent', icon: 'fa-indent' },
  ...FORMAT_BUTTONS.map(([id, name, icon]): BarKey => (id.startsWith('heading') ? { id, name, face: `H${id.at(-1)}` } : { id, name, icon })),
]

/** All there are, in the order they are offered in. */
export const BAR_KEYS: readonly { readonly name: string; readonly keys: readonly BarKey[] }[] = [
  { name: 'Keys', keys: TYPING_KEYS },
  { name: 'Characters', keys: CHARACTER_KEYS },
  { name: 'Text formats', keys: TEXT_KEYS },
]
const byId = new Map(BAR_KEYS.flatMap(({ keys }) => keys).map((key) => [key.id, key]))
const textOnly = new Set(TEXT_KEYS.map(({ id }) => id))

export const barKey = (id: string): BarKey => byId.get(id) ?? { id, name: id, face: id }
export const isForTextAlone = (id: string): boolean => textOnly.has(id)

/** Without these there is no typing: each keeps a section. */
const NEEDED = ['Backspace', ' ', 'Enter']

export const DEFAULT_KEY_BAR: KeyBar = ['-', '#', ' ', ' ', ' ', 'Backspace', 'Backspace', 'Enter'].map((tap) => ({ tap }))
export const BAR_SECTIONS = DEFAULT_KEY_BAR.length

/** The needed key `bar` lacks, if any. */
const lacking = (bar: KeyBar): string | null => NEEDED.find((id) => !bar.some(({ tap }) => tap === id)) ?? null

/** A stored bar, whatever was stored. */
export function sanitizeKeyBar(stored: unknown): KeyBar {
  if (!Array.isArray(stored) || stored.length !== BAR_SECTIONS) return DEFAULT_KEY_BAR
  const bar = stored.map((section: unknown, i): BarSection => {
    const tap = (section as Partial<Record<keyof BarSection, unknown>> | null)?.tap
    return typeof tap === 'string' && byId.has(tap) ? { tap } : DEFAULT_KEY_BAR[i]
  })
  return lacking(bar) === null ? bar : DEFAULT_KEY_BAR
}

/** Neighboring sections, the last one included. */
export interface SectionRange { readonly from: number; readonly to: number }

/** The bar with `id` on `range`, or the needed key that would be gone from it. */
export function assignSections(bar: KeyBar, { from, to }: SectionRange, id: string): { bar: KeyBar } | { gone: string } {
  const next = bar.map((section, i) => (i >= from && i <= to ? { ...section, tap: id } : section))
  const gone = lacking(next)
  return gone === null ? { bar: next } : { gone }
}

/** A key of the bar as it is drawn and touched: `count` sections from `first`. */
export interface BarRun { readonly tap: string; readonly first: number; readonly count: number }

/** `split`: the bar lies in two halves, which no key reaches across. */
export function runsOf(bar: KeyBar, split = false): readonly BarRun[] {
  const runs: BarRun[] = []
  bar.forEach(({ tap }, first) => {
    const last = runs.at(-1)
    if (last?.tap === tap && !(split && first === BAR_SECTIONS / 2)) runs[runs.length - 1] = { ...last, count: last.count + 1 }
    else runs.push({ tap, first, count: 1 })
  })
  return runs
}

/** Each section by itself, while they are given keys. */
export const sectionsOf = (bar: KeyBar): readonly BarRun[] => bar.map(({ tap }, first) => ({ tap, first, count: 1 }))
