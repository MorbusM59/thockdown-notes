/**
 * KEYSTROKE VOICES PLAYED BY THE BROWSER: one buffer source and one gain per
 * strike, summed into one optional stereo panner per voice, into the shared
 * dry path and the shared reverb send (one convolver for every voice).
 * Nothing is rendered ahead and nothing is cached but the decoded samples.
 */
import { applyOutputSink, readOutputSink, subscribeOutputSink } from '@thockdown/soundscape/audioOutputBus'
import type { KeystrokeOutput } from './keystrokeOutput'
import { KEYSTROKE_CHANNEL_IDS, type KeystrokeChannelId } from './keystrokeSounds'
import type { KeystrokeVoice } from './keystrokeVoice'
import { KEYSTROKE_CHANNEL_ASSETS } from './typingSounds'

/**
 * A channel's samples in the four forms a strike can ask for. The plain ones
 * are decoded at load; each of the others is made from them by the first
 * strike that plays it (`sampleBuffer`) and kept, because most are never
 * played: a key keeps one sample and one side, and few voices are reversed.
 */
interface ChannelBuffers {
  plain: AudioBuffer[]
  flipped: Array<AudioBuffer | undefined>
  reversed: Array<AudioBuffer | undefined>
  reversedFlipped: Array<AudioBuffer | undefined>
}

export class WebKeystrokeOutput implements KeystrokeOutput {
  private audioContext: AudioContext | null = null
  private masterGain: GainNode | null = null
  private reverbNode: ConvolverNode | null = null
  private reverbFilter: BiquadFilterNode | null = null
  private reverbDryGain: GainNode | null = null
  private reverbWetGain: GainNode | null = null
  private reverbStrength = 0
  private reverbSpace = 0
  private buffers: Partial<Record<KeystrokeChannelId, ChannelBuffers>> = {}
  private enabled = false
  private volume = 1
  private loaded = false
  private loadingPromise: Promise<void> | null = null
  private unsubscribeSink: (() => void) | null = null

  /** Loads the samples; a voice played before they are is not heard. */
  async load(): Promise<void> {
    if (this.loaded) return
    if (this.loadingPromise) return this.loadingPromise

    this.loadingPromise = (async () => {
      const context = this.createAudioContext()
      const masterGain = context.createGain()
      const dryGain = context.createGain()
      const wetGain = context.createGain()
      const reverb = context.createConvolver()
      const reverbFilter = context.createBiquadFilter()

      masterGain.gain.value = this.volume
      dryGain.gain.value = 1 - this.reverbStrength
      wetGain.gain.value = this.reverbStrength
      reverbFilter.type = 'lowpass'
      reverbFilter.frequency.value = 12000
      reverbFilter.Q.value = 0.7

      dryGain.connect(masterGain)
      reverb.connect(reverbFilter).connect(wetGain).connect(masterGain)
      masterGain.connect(context.destination)

      this.audioContext = context
      this.masterGain = masterGain
      this.reverbNode = reverb
      this.reverbFilter = reverbFilter
      this.reverbDryGain = dryGain
      this.reverbWetGain = wetGain
      this.applyReverbSpace()
      this.updateReverbImpulseResponse()

      const decoded = await Promise.all(KEYSTROKE_CHANNEL_IDS.map(async (id) => {
        const plain = await Promise.all(KEYSTROKE_CHANNEL_ASSETS[id].map((url) => this.loadSingleBuffer(url, context)))
        const channel: ChannelBuffers = { plain, flipped: [], reversed: [], reversedFlipped: [] }
        return [id, channel] as const
      }))
      this.buffers = Object.fromEntries(decoded)
      this.loaded = true
      this.applyContextState()
    })()

    return this.loadingPromise
  }

  // Resumes the (already-created) AudioContext ahead of the first keystroke,
  // so the one-time hardware spin-up cost lands on an earlier user gesture
  // (window focus, first click) instead of stalling the first typing sound.
  wake(): void {
    if (!this.enabled) return
    void this.ensureContextRunning()
  }

  setVolume(volume: number): void {
    this.volume = volume
    if (this.masterGain) this.masterGain.gain.value = volume
  }

  async play(voice: KeystrokeVoice): Promise<void> {
    if (!this.enabled || !this.loaded || !this.audioContext) return
    // Awaiting a running context would still put the sound behind whatever the press goes on to do.
    if (this.audioContext.state !== 'running') await this.ensureContextRunning()
    const context = this.audioContext

    // One panner per voice, and only when there is somewhere to pan to.
    let output: AudioNode | null = null
    if (voice.pan !== 0) {
      const panner = context.createStereoPanner()
      panner.pan.value = voice.pan
      this.connectToOutput(panner)
      output = panner
    }
    const nodes: AudioNode[] = []
    // Every node of the voice goes once its last strike has played. The sources
    // say when that is, because only the audio clock knows it: an output that
    // starts late would have a voice timed by the page cut off before it is heard.
    let playing = 0
    const strikeEnded = () => {
      playing -= 1
      if (playing === 0) for (const node of nodes) this.safeDisconnect(node)
    }

    for (const strike of voice.strikes) {
      const set = this.buffers[strike.channel]
      const buffer = set && this.sampleBuffer(set, strike.sample, strike.reverse, strike.flip, context)
      if (!buffer) continue
      const source = context.createBufferSource()
      source.buffer = buffer
      if (strike.rate !== 1) source.playbackRate.value = strike.rate
      const gain = context.createGain()
      gain.gain.value = strike.gain
      source.connect(gain)
      if (output) gain.connect(output)
      else this.connectToOutput(gain)
      source.onended = strikeEnded
      source.start(strike.delaySec === 0 ? 0 : context.currentTime + strike.delaySec)
      playing += 1
      nodes.push(source, gain)
    }

    if (output) nodes.push(output)
  }

  // Off, nothing here may cost anything: the samples are not loaded until
  // the first time it is on, and a running AudioContext renders silence on
  // the audio thread for as long as it exists, so it is suspended. On, the
  // samples load and the context is primed at once rather than on the first
  // keystroke -- Electron's autoplay policy needs no gesture, and a typed
  // first action would otherwise take the ~100-300ms hardware spin-up.
  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (enabled) void this.load()
    this.applyContextState()
  }

  // Runs again when a load finishes, since the setting may have changed
  // while it was in flight and the context is created running.
  private applyContextState(): void {
    if (this.enabled) {
      void this.ensureContextRunning()
    } else if (this.audioContext && this.audioContext.state !== 'closed') {
      void this.audioContext.suspend()
    }
  }

  setReverb(strength: number, space: number): void {
    if (this.reverbStrength === strength && this.reverbSpace === space) return
    this.reverbStrength = strength
    this.reverbSpace = space
    if (this.reverbDryGain && this.reverbWetGain) {
      this.reverbDryGain.gain.value = 1 - strength
      this.reverbWetGain.gain.value = strength
    }
    this.applyReverbSpace()
    this.updateReverbImpulseResponse()
  }

  private applyReverbSpace(): void {
    if (!this.reverbFilter) return
    const minFreq = 2000
    const maxFreq = 12000
    this.reverbFilter.frequency.value = minFreq + (maxFreq - minFreq) * (1 - this.reverbSpace)
    this.reverbFilter.Q.value = 0.7 + this.reverbSpace * 0.8
  }

  // The one place a voice reaches the speakers: the dry path and the reverb
  // send. With no reverb the send is left out: the convolver would work
  // through its whole tail after every press for nothing.
  private connectToOutput(node: AudioNode): void {
    if (this.reverbDryGain && this.reverbNode) {
      node.connect(this.reverbDryGain)
      if (this.reverbStrength > 0) node.connect(this.reverbNode)
    } else if (this.masterGain) {
      node.connect(this.masterGain)
    }
  }

  private safeDisconnect(node: AudioNode): void {
    try {
      node.disconnect()
    } catch {
      // best effort cleanup
    }
  }

  private createFlippedBuffer(buffer: AudioBuffer, context: AudioContext): AudioBuffer {
    const flipped = context.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const sourceData = buffer.getChannelData(channel)
      const flippedData = flipped.getChannelData(channel)
      flippedData.set(sourceData)
    }

    if (buffer.numberOfChannels >= 2) {
      const left = flipped.getChannelData(0)
      const right = flipped.getChannelData(1)
      for (let i = 0; i < buffer.length; i += 1) {
        const temp = left[i]
        left[i] = right[i]
        right[i] = temp
      }
    }

    return flipped
  }

  private async loadSingleBuffer(assetUrl: string, context: AudioContext): Promise<AudioBuffer> {
    const response = await fetch(assetUrl)
    if (!response.ok) {
      throw new Error(`Failed to load typing sound asset: ${assetUrl}`)
    }
    const arrayBuffer = await response.arrayBuffer()
    return await context.decodeAudioData(arrayBuffer)
  }

  private async ensureContextRunning(): Promise<void> {
    if (!this.audioContext) return
    if (this.audioContext.state !== 'suspended') return

    try {
      await this.audioContext.resume()
    } catch {
      // If resume fails, the next user gesture may still allow playback.
    }
    // Switched off while the resume was in flight (a quick on-off, or a
    // sound already past its own enabled check): put it back to sleep.
    if (!this.enabled) this.applyContextState()
  }

  private createAudioContext(): AudioContext {
    if (this.audioContext) return this.audioContext
    const AudioContextConstructor =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const context = new AudioContextConstructor()
    // The keystroke sounds go where the rest of the app's sound goes (the dashboard's output picker).
    if (readOutputSink()) void applyOutputSink(context)
    this.unsubscribeSink?.()
    this.unsubscribeSink = subscribeOutputSink((id) => { if (this.audioContext === context) void applyOutputSink(context, id) })
    return context
  }

  /**
   * The room of the reverb as it is set. None is built while the reverb is
   * off: nothing is sent to it (`connectToOutput`), and turning it on is a
   * change of its strength, which builds it.
   */
  private updateReverbImpulseResponse(): void {
    if (!this.audioContext || !this.reverbNode || this.reverbStrength === 0) return

    const durationSec = 0.8 + this.reverbStrength * 1.7
    const decay = 1 + this.reverbStrength * 3
    const buffer = this.createReverbImpulseResponse(this.audioContext, durationSec, decay, this.reverbSpace)
    this.reverbNode.buffer = buffer
  }

  private createReverbImpulseResponse(context: AudioContext, durationSec: number, decay: number, roomSpace: number): AudioBuffer {
    const sampleRate = context.sampleRate
    const length = Math.round(sampleRate * durationSec)
    const impulse = context.createBuffer(2, length, sampleRate)
    const diffusion = 0.3 + roomSpace * 0.55

    for (let channel = 0; channel < 2; channel += 1) {
      const channelData = impulse.getChannelData(channel)
      let previous = 0
      for (let i = 0; i < length; i += 1) {
        const progress = i / length
        const envelope = Math.pow(1 - progress, decay)
        const noise = (Math.random() * 2 - 1) * envelope
        previous = previous * diffusion + noise * (1 - diffusion)
        channelData[i] = previous
      }
    }
    return impulse
  }

  private sampleBuffer(set: ChannelBuffers, index: number, reverse: boolean, flip: boolean, context: AudioContext): AudioBuffer | undefined {
    const plain = set.plain[index]
    if (!plain || (!reverse && !flip)) return plain
    if (!reverse) return (set.flipped[index] ??= this.createFlippedBuffer(plain, context))
    const reversed = (set.reversed[index] ??= this.createReversedBuffer(plain, context))
    return flip ? (set.reversedFlipped[index] ??= this.createFlippedBuffer(reversed, context)) : reversed
  }

  private createReversedBuffer(buffer: AudioBuffer, context: AudioContext): AudioBuffer {
    const reversed = context.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const sourceData = buffer.getChannelData(channel)
      const reversedData = reversed.getChannelData(channel)
      for (let i = 0; i < buffer.length; i += 1) {
        reversedData[i] = sourceData[buffer.length - 1 - i]
      }
    }
    return reversed
  }
}
