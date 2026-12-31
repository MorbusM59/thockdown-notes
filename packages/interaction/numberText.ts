/**
 * A number while it is being typed, as pure rules: what a number field's text
 * may hold, and what a key of the on-screen number keys (NumberKeys.tsx) does
 * to it.
 */

export type NumberKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'sign' | 'backspace'

/** The text and what is selected of it; `start` equal to `end` is a caret. */
export interface NumberText {
  text: string
  start: number
  end: number
}

/** `text` with everything left out that cannot be part of a number: digits, one point (a comma is read as one) and, for a `signed` number, a leading minus. */
export function cleanNumberText(text: string, signed: boolean): string {
  let clean = ''
  for (const character of text.replace(/,/g, '.')) {
    if (/\d/.test(character)
      || (character === '.' && !clean.includes('.'))
      || (character === '-' && signed && clean === '')) clean += character
  }
  return clean
}

/** The number typed, or null for none yet ("", "-", "."). */
export function numberOfText(text: string): number | null {
  const value = Number.parseFloat(text)
  // The sum turns -0 into 0.
  return Number.isFinite(value) ? value + 0 : null
}

/**
 * What a key does: a digit or the point takes the place of the selection,
 * Backspace deletes the selection or the character before the caret, and the
 * sign key turns the minus on or off and keeps the same digits selected, so it
 * works before, after and without typing a new number.
 */
export function pressNumberKey({ text, start, end }: NumberText, key: NumberKey): NumberText {
  if (key === 'sign') {
    const negative = text.startsWith('-')
    const shift = negative ? -1 : 1
    return { text: negative ? text.slice(1) : `-${text}`, start: Math.max(0, start + shift), end: Math.max(0, end + shift) }
  }
  if (key === 'backspace') {
    const from = start === end ? Math.max(0, start - 1) : start
    return { text: text.slice(0, from) + text.slice(end), start: from, end: from }
  }
  // Nothing is typed in front of a minus.
  const from = start === end && text.startsWith('-') ? Math.max(1, start) : start
  const to = Math.max(from, end)
  const kept = text.slice(0, from) + text.slice(to)
  if (key === '.' && kept.includes('.')) return { text, start, end }
  return { text: text.slice(0, from) + key + text.slice(to), start: from + 1, end: from + 1 }
}
