import { describe, expect, it } from 'vitest'
import { typedCharacter } from './keyInput'

const press = (key: string, held: { ctrl?: boolean; alt?: boolean; meta?: boolean; altGraph?: boolean; keyCode?: number } = {}) => typedCharacter({
  key,
  keyCode: held.keyCode ?? key.toUpperCase().charCodeAt(0),
  ctrlKey: held.ctrl ?? false,
  altKey: held.alt ?? false,
  metaKey: held.meta ?? false,
  getModifierState: (name) => name === 'AltGraph' && (held.altGraph ?? false),
})

describe('typedCharacter', () => {
  it('is the character of a plain press', () => {
    expect(['a', 'A', ' ', 'ß', '7'].map((key) => press(key))).toEqual(['a', 'A', ' ', 'ß', '7'])
  })
  it('is nothing for the other keys', () => {
    expect(['Enter', 'Backspace', 'Dead', 'Shift', 'F1', 'Unidentified'].map((key) => press(key))).toEqual([null, null, null, null, null, null])
  })
  it('is nothing for a shortcut', () => {
    expect(press('b', { ctrl: true })).toBeNull()
    expect(press('b', { meta: true })).toBeNull()
    expect(press('l', { alt: true })).toBeNull()
  })
  it('is what AltGr makes of a key, however it is told', () => {
    expect(press('@', { alt: true, keyCode: 81 })).toBe('@')
    expect(press('ł', { alt: true, keyCode: 76 })).toBe('ł')
    expect(press('€', { ctrl: true, alt: true, altGraph: true, keyCode: 69 })).toBe('€')
  })
})
