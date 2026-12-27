import { describe, expect, it } from 'vitest'
import { READER_TEXT_LIFT_LEVELS, readerTextLift } from './readerTextLift'

const levels = (share: number) => Number(readerTextLift(share)) * 255

describe('the reader text lift', () => {
  it('adds nothing at rest and all its levels on a full hit', () => {
    expect(levels(0)).toBe(0)
    expect(levels(1)).toBeCloseTo(READER_TEXT_LIFT_LEVELS, 1)
  })

  it('adds the share it is given, in whole levels', () => {
    expect(levels(0.5)).toBeCloseTo(READER_TEXT_LIFT_LEVELS / 2, 1)
    expect(readerTextLift(0.5)).toBe(readerTextLift(0.5 + 0.2 / READER_TEXT_LIFT_LEVELS))
  })

  it('is off without music', () => {
    expect(readerTextLift(null)).toBeNull()
  })
})
