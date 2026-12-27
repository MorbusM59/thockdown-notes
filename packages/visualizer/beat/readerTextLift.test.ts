import { describe, expect, it } from 'vitest'
import { canLiftReaderText, READER_TEXT_LIFT_STEPS, readerTextLiftFilter, readerTextLiftSlope } from './readerTextLift'

describe('the reader text lift', () => {
  it('leaves the text at the layout\'s alpha at rest and brings it to full on a full hit', () => {
    for (const alpha of [0.2, 200 / 255, 0.95]) {
      expect(alpha * readerTextLiftSlope(alpha, 0)).toBeCloseTo(alpha)
      expect(alpha * readerTextLiftSlope(alpha, READER_TEXT_LIFT_STEPS)).toBeCloseTo(1)
    }
  })

  it('takes the share it is given off what is missing to full', () => {
    const step = READER_TEXT_LIFT_STEPS / 5
    expect(0.8 * readerTextLiftSlope(0.8, step)).toBeCloseTo(0.84)
  })

  it('has nothing to lift in a text that is full or not there', () => {
    expect([0, 0.5, 1].map(canLiftReaderText)).toEqual([false, true, false])
  })

  it('names a filter for every share while music plays, and none without', () => {
    expect(readerTextLiftFilter(0)).toBe('url(#reader-text-lift-0)')
    expect(readerTextLiftFilter(1)).toBe(`url(#reader-text-lift-${READER_TEXT_LIFT_STEPS})`)
    expect(readerTextLiftFilter(null)).toBeNull()
  })
})
