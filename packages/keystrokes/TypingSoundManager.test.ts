import { describe, expect, it, vi } from 'vitest'
import { NEUTRAL_KEYSTROKE_SOUND } from './keystrokeSounds'
import type { KeystrokeOutput } from './keystrokeOutput'
import type { KeystrokeVoice } from './keystrokeVoice'
import { WebKeystrokeOutput } from './webKeystrokeOutput'
import {
  TypingSoundManager,
  resolveKeyboardPanForCode,
  shouldSuppressPlainTypingSoundForInsertion,
  suppressNextPlainTypingSoundOnce,
} from './TypingSoundManager'

const silentOutput: KeystrokeOutput = { setEnabled: () => {}, wake: () => {}, setVolume: () => {}, setReverb: () => {}, play: () => {} }

describe('typing sounds', () => {
  it('suppresses the plain key-hit when Enter inserts a newline', () => {
    expect(
      shouldSuppressPlainTypingSoundForInsertion({
        source: 'user-input',
        text: 'a\n',
        previousText: 'a',
        selection: { start: 2 },
      })
    ).toBe(true)
  })

  it('suppresses the follow-on plain click after a dedicated Tab sound', () => {
    suppressNextPlainTypingSoundOnce()
    expect(
      shouldSuppressPlainTypingSoundForInsertion({
        source: 'user-input',
        text: '    a',
        previousText: 'a',
        selection: { start: 5 },
      })
    ).toBe(true)
  })

  it('keeps normal character taps for ordinary letters', () => {
    expect(
      shouldSuppressPlainTypingSoundForInsertion({
        source: 'user-input',
        text: 'ab',
        previousText: 'a',
        selection: { start: 2 },
      })
    ).toBe(false)
  })

  it('uses the same explicit-pan intensity for +50 and -50', () => {
    const manager = new TypingSoundManager(silentOutput) as unknown as {
      spatialAmount: number
      resolveEffectivePan: (physicalKeyCode: string | undefined, explicitPan: number | undefined) => number
    }
    manager.spatialAmount = -0.5
    expect(manager.resolveEffectivePan(undefined, 0.6)).toBeCloseTo(0.3, 10)
    manager.spatialAmount = 0.5
    expect(manager.resolveEffectivePan(undefined, 0.6)).toBeCloseTo(0.3, 10)
  })

  describe('spatial mode A: keyboard-position pan', () => {
    it('pans the far corners of the keyboard to the far edges', () => {
      expect(resolveKeyboardPanForCode('Backquote')).toBe(-1)
      expect(resolveKeyboardPanForCode('Equal')).toBe(1)
      expect(resolveKeyboardPanForCode('Slash')).toBe(1)
    })

    it('centers the space bar', () => {
      expect(resolveKeyboardPanForCode('Space')).toBe(0)
    })

    it('centers non-character keys (arrows, tab, backspace, modified keys)', () => {
      expect(resolveKeyboardPanForCode('ArrowLeft')).toBe(0)
      expect(resolveKeyboardPanForCode('Tab')).toBe(0)
      expect(resolveKeyboardPanForCode('Backspace')).toBe(0)
      expect(resolveKeyboardPanForCode('ControlLeft')).toBe(0)
      expect(resolveKeyboardPanForCode(undefined)).toBe(0)
    })

    // The whole point of keying this table by KeyboardEvent.code rather
    // than by the produced character: `code` identifies a physical key and
    // is reported the same way regardless of the OS keyboard layout. A US
    // (QWERTY) and German (QWERTZ) layout both report `code: "KeyY"` for
    // the physical key that sits left-of-center on row 2 -- even though
    // QWERTY produces "y" there and QWERTZ produces "z". If this table were
    // keyed by character instead, German Z/Y would pan on the swapped
    // (wrong) side relative to a US keyboard.
    it('pans a physical key the same regardless of what character the active layout produces there (QWERTY vs QWERTZ)', () => {
      const physicalKeyLeftOfCenterRow2 = resolveKeyboardPanForCode('KeyY')
      const physicalKeyLeftmostRow4 = resolveKeyboardPanForCode('KeyZ')
      expect(physicalKeyLeftOfCenterRow2).toBeLessThan(0)
      expect(physicalKeyLeftmostRow4).toBeLessThan(physicalKeyLeftOfCenterRow2)
    })

    it('gives the German/ISO-only extra key (left of Z) its own left-of-Z position instead of colliding with KeyZ', () => {
      const intlBackslashPan = resolveKeyboardPanForCode('IntlBackslash')
      const keyZPan = resolveKeyboardPanForCode('KeyZ')
      expect(intlBackslashPan).toBeLessThan(keyZPan)
    })
  })

  it('makes a flipped or reversed sample when a press first asks for it, and once', () => {
    class FakeBuffer {
      private readonly data: Float32Array[]
      constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
        this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
      }
      getChannelData(channel: number) { return this.data[channel] }
    }
    let made = 0
    const context = { createBuffer: (channels: number, length: number, rate: number) => { made += 1; return new FakeBuffer(channels, length, rate) } }
    const plain = new FakeBuffer(2, 3, 48000)
    plain.getChannelData(0).set([1, 2, 3])
    plain.getChannelData(1).set([4, 5, 6])
    const set = { plain: [plain], flipped: [], reversed: [], reversedFlipped: [] }
    const manager = new WebKeystrokeOutput() as unknown as {
      sampleBuffer: (buffers: typeof set, index: number, reverse: boolean, flip: boolean, target: typeof context) => FakeBuffer
    }
    const sidesOf = (buffer: FakeBuffer) => [0, 1].map((channel) => [...buffer.getChannelData(channel)])
    expect(manager.sampleBuffer(set, 0, false, false, context)).toBe(plain)
    expect(made).toBe(0)
    expect(sidesOf(manager.sampleBuffer(set, 0, false, true, context))).toEqual([[4, 5, 6], [1, 2, 3]])
    expect(sidesOf(manager.sampleBuffer(set, 0, true, true, context))).toEqual([[6, 5, 4], [3, 2, 1]])
    expect(sidesOf(manager.sampleBuffer(set, 0, true, false, context))).toEqual([[3, 2, 1], [6, 5, 4]])
    expect(made).toBe(3)
    expect(manager.sampleBuffer(set, 0, true, true, context)).toBe(manager.sampleBuffer(set, 0, true, true, context))
    expect(made).toBe(3)
  })

  it('lets a voice go when its last strike has ended, however late the output played it', () => {
    vi.useFakeTimers()
    try {
      interface FakeNode { disconnected: boolean; onended?: () => void }
      const made: FakeNode[] = []
      const sources: FakeNode[] = []
      const node = () => {
        const fake = { disconnected: false, gain: { value: 1 }, playbackRate: { value: 1 }, detune: { value: 0 }, connect: (to: unknown) => to, start: () => {}, disconnect() { fake.disconnected = true } }
        made.push(fake)
        return fake
      }
      const output = new WebKeystrokeOutput()
      Object.assign(output, {
        enabled: true,
        loaded: true,
        masterGain: node(),
        audioContext: { state: 'running', currentTime: 0, createGain: node, createBufferSource: () => { const source = node(); sources.push(source); return source } },
        buffers: { bass: { plain: [{ duration: 0.018 }], flipped: [{ duration: 0.018 }], reversed: [], reversedFlipped: [] } },
      })
      const strike = { channel: 'bass', sample: 0, reverse: false, flip: false, rate: 1, gain: 1 } as const
      const voice: KeystrokeVoice = { pan: 0, strikes: [{ ...strike, delaySec: 0 }, { ...strike, delaySec: 0.01 }] }
      const voiceFrom = made.length
      void output.play(voice)
      const nodes = made.slice(voiceFrom)
      expect(sources).toHaveLength(2)
      vi.advanceTimersByTime(10_000)
      sources[0].onended?.()
      expect(nodes.some((part) => part.disconnected)).toBe(false)
      sources[1].onended?.()
      expect(nodes.every((part) => part.disconnected)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('works a press out from the settings, one strike per channel and repeat, and nothing while silent', () => {
    const played: KeystrokeVoice[] = []
    const manager = new TypingSoundManager({ ...silentOutput, play: (voice) => played.push(voice) })
    manager.setSound({ ...NEUTRAL_KEYSTROKE_SOUND, pitch: 100, channels: { ...NEUTRAL_KEYSTROKE_SOUND.channels, bass: { on: true, volume: 1, jitter: 0, pitch: 0 } } })
    manager.playRandomClick({ keyId: 'a' })
    expect(played).toHaveLength(0)
    manager.setTypingSoundEnabled(true)
    manager.playRandomClick({ keyId: 'a', detune: 1200, gain: 0.5, pan: 1, echo: { count: 1, delayMs: 80, decay: 0.4 } })
    expect(played).toHaveLength(1)
    expect(played[0].pan).toBeCloseTo(0.5)
    const [first, repeat] = played[0].strikes
    expect(first).toMatchObject({ channel: 'bass', sample: 0, reverse: false, gain: 0.5, delaySec: 0 })
    // An octave from the mix's pitch and one from the key's detune.
    expect(first.rate).toBeCloseTo(4)
    expect(repeat).toEqual({ ...first, gain: 0.2, delaySec: 0.08 })
    expect(manager.voiceOf({ keyId: 'a' })?.strikes[0].flip).toBe(first.flip)
  })
})
