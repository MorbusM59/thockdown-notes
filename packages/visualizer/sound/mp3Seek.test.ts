import { describe, expect, it } from 'vitest'
import { mp3FrameAt, mp3FrameStart, mp3Layout } from './mp3Seek'

/** An MPEG-1 Layer III header at `bitrateIndex` (128 kbit/s is 9), 44.1 kHz, stereo, with or without padding. */
function header(bitrateIndex: number, padding: number): number[] {
  return [0xff, 0xfb, (bitrateIndex << 4) | (padding << 1), 0x00]
}

/** A frame of `bytes` bytes starting with its header, `tag` written where an Info/Xing tag goes. */
function frame(bitrateIndex: number, padding: number, bytes: number, tag = ''): number[] {
  const out = new Array<number>(bytes).fill(0)
  out.splice(0, 4, ...header(bitrateIndex, padding))
  for (let i = 0; i < tag.length; i++) out[4 + 32 + i] = tag.charCodeAt(i)
  return out
}

/** A 128 kbit/s 44.1 kHz file laid out as an encoder pads it: frame k starts at floor(k x 417.96). */
function constantFile(tagFrame: number[], frames: number): Uint8Array {
  const mean = (144 * 128000) / 44100
  const bytes: number[] = [...tagFrame]
  for (let k = 0; k < frames; k++) {
    const length = Math.floor((k + 1) * mean) - Math.floor(k * mean)
    bytes.push(...frame(9, length - 417, length))
  }
  return new Uint8Array(bytes)
}

describe('mp3Seek', () => {
  it('reads a frame header', () => {
    expect(mp3FrameAt(new Uint8Array(header(9, 1)), 0)).toMatchObject({ sampleRate: 44100, bitrateKbps: 128, samplesPerFrame: 1152, bytes: 418 })
  })

  it('takes the bitrate from the first audio frame, not the tag frame', () => {
    // LAME writes the Info frame at whatever bitrate holds the tag.
    const file = constantFile(frame(5, 0, 208, 'Info'), 4)
    expect(mp3Layout(file, 100)).toMatchObject({ constant: true, audioStart: 308, bitrateKbps: 128 })
  })

  it('marks a Xing file variable', () => {
    expect(mp3Layout(constantFile(frame(9, 0, 417, 'Xing'), 4), 0)?.constant).toBe(false)
  })

  it('finds every frame of a constant file where the arithmetic puts it', () => {
    const file = constantFile(frame(9, 0, 417, 'Info'), 300)
    const layout = mp3Layout(file, 0)!
    for (let k = 0; k < 298; k++) {
      expect(mp3FrameStart(layout, k, file, 0)).toBe(417 + Math.floor(k * layout.meanFrameBytes))
    }
  })
})
