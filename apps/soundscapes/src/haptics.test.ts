import { expect, it } from 'vitest'
import { DEFAULT_HAPTICS, sanitizeHaptics } from './haptics'

it('reads stored haptics, whatever was stored', () => {
  for (const stored of [null, 'x', {}, { feel: 'hammer', strength: Number.NaN }]) expect(sanitizeHaptics(stored)).toEqual(DEFAULT_HAPTICS)
  expect(sanitizeHaptics({ feel: 'soft', strength: 7 })).toEqual({ feel: 'soft', strength: 1 })
  expect(sanitizeHaptics({ feel: 'tick', strength: 0 })).toEqual({ feel: 'tick', strength: 0 })
})
