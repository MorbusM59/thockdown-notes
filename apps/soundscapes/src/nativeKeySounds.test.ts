import { expect, it } from 'vitest'
import { voiceNumbers } from './nativeKeySounds'

it('writes a voice as Android reads it, its samples counted through every channel', () => {
  const strike = { reverse: false, flip: false, rate: 1, gain: 0.5, delaySec: 0 }
  expect(voiceNumbers({ pan: -0.25, strikes: [
    { ...strike, channel: 'pops', sample: 3 },
    { ...strike, channel: 'pins', sample: 2, reverse: true, rate: 1.5, delaySec: 0.1 },
    { ...strike, channel: 'bass', sample: 0, flip: true },
  ] })).toEqual([-0.25, 3, 0, 0, 1, 0.5, 0, 12, 1, 0, 1.5, 0.5, 0.1, 40, 0, 1, 1, 0.5, 0])
})
