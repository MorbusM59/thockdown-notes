import { describe, expect, it } from 'vitest'
import { canLiftReaderText, readerTextLift } from './readerTextLift'

const shown = (alpha: number, share: number) => alpha * Number(readerTextLift(alpha, share))

describe('the reader text lift', () => {
  it('leaves the text at the layout\'s alpha at rest and brings it to full on a full hit', () => {
    for (const alpha of [0.2, 200 / 255, 0.95]) {
      expect(Math.abs(shown(alpha, 0) - alpha)).toBeLessThan(1 / 255)
      expect(shown(alpha, 1)).toBeCloseTo(1, 3)
    }
  })

  it('takes the share it is given off what is missing to full', () => {
    expect(shown(0.8, 0.2)).toBeCloseTo(0.84, 2)
  })

  it('has nothing to lift in a text that is full or not there', () => {
    expect([0, 0.5, 1].map(canLiftReaderText)).toEqual([false, true, false])
    expect([readerTextLift(0, 1), readerTextLift(1, 1)]).toEqual([null, null])
  })

  it('is off without music', () => {
    expect(readerTextLift(0.5, null)).toBeNull()
  })
})
