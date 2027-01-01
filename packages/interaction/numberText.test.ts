import { describe, expect, it } from 'vitest'
import { cleanNumberText, numberOfText, pressNumberKey, type NumberKey, type NumberText } from './numberText'

const all = (text: string): NumberText => ({ text, start: 0, end: text.length })
const typed = (from: NumberText, keys: NumberKey[]) => keys.reduce(pressNumberKey, from).text

describe('number text', () => {
  it('keeps only what a number is made of', () => {
    expect(cleanNumberText('1a2 k', false)).toBe('12')
    expect(cleanNumberText('1,5.2', false)).toBe('1.52')
    expect(cleanNumberText('-3-1', true)).toBe('-31')
    expect(cleanNumberText('-3', false)).toBe('3')
  })

  it('reads no number until there is one, and no negative zero', () => {
    for (const text of ['', '-', '.', '-.']) expect(numberOfText(text)).toBeNull()
    expect(numberOfText('.5')).toBe(0.5)
    expect(Object.is(numberOfText('-0'), 0)).toBe(true)
  })

  it('types over the selected value', () => {
    expect(typed(all('440'), ['2', '0', '0', '0', '0'])).toBe('20000')
    expect(typed(all('440'), ['backspace', '.', '5'])).toBe('.5')
  })

  it('takes one point', () => {
    expect(typed(all(''), ['1', '.', '5', '.', '2'])).toBe('1.52')
    expect(typed(all('1.5'), ['.', '2'])).toBe('.2')
  })

  it('the sign key works before, after and without a new number', () => {
    expect(typed(all('3'), ['sign'])).toBe('-3')
    expect(typed(all('3'), ['sign', '5'])).toBe('-5')
    expect(typed(all('3'), ['5', 'sign', '1'])).toBe('-51')
    expect(typed(all('-3'), ['sign', '5'])).toBe('5')
    expect(typed(all(''), ['sign', '5', 'backspace', 'backspace', 'backspace'])).toBe('')
  })

  it('works at the caret, and never in front of a minus', () => {
    expect(pressNumberKey({ text: '123', start: 1, end: 1 }, 'backspace')).toEqual({ text: '23', start: 0, end: 0 })
    expect(pressNumberKey({ text: '-3', start: 0, end: 0 }, '5')).toEqual({ text: '-53', start: 2, end: 2 })
  })

  it('whatever is pressed, the text stays one the field allows and the caret inside it', () => {
    const keys: NumberKey[] = ['7', '.', 'sign', 'backspace']
    let states: NumberText[] = [all('1.5')]
    for (let depth = 0; depth < 6; depth += 1) {
      states = states.flatMap((state) => keys.map((key) => pressNumberKey(state, key)))
      for (const { text, start, end } of states) {
        expect(cleanNumberText(text, true)).toBe(text)
        expect(start >= 0 && start <= end && end <= text.length).toBe(true)
      }
    }
  })
})
