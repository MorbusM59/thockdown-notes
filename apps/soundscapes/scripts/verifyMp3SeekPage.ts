/**
 * The browser half of `verifyMp3Seek.mjs`: decodes a file once from its start and then from each asked position,
 * through the real `MusicDecodeStream`, and compares every sample of each window with the same samples of the
 * whole decode. Exposed as `window.verifyMp3Seek`.
 */
import { MusicDecodeStream } from '../../../packages/visualizer/sound/musicDecodeStream'

interface Window_ {
  startIndex: number
  /** How far the first sample's stamp is from a whole sample, in samples. */
  stampError: number
  samples: Float32Array
  firstChunkSec: number
  trace: string
}

function decodeWindow(stream: MusicDecodeStream, fromSec: number, untilSec: number, rate: number): Promise<Window_> {
  return new Promise((resolve, reject) => {
    const parts: Float32Array[] = []
    let start = NaN
    let total = 0
    const began = performance.now()
    let firstChunkSec = NaN
    const finish = () => {
      stream.halt()
      const samples = new Float32Array(total)
      let at = 0
      for (const part of parts) { samples.set(part, at); at += part.length }
      const exact = start * rate
      resolve({ startIndex: Math.round(exact), stampError: exact - Math.round(exact), samples, firstChunkSec, trace: stream.describe() })
    }
    stream.run(fromSec, untilSec, (chunk, startTime) => {
      if (Number.isNaN(start)) { start = startTime; firstChunkSec = (performance.now() - began) / 1000 }
      const expected = start + total / rate
      if (Math.abs(startTime - expected) * rate > 0.01) reject(new Error(`gap at ${startTime}: expected ${expected}`))
      parts.push(chunk.slice())
      total += chunk.length
      if (startTime + chunk.length / rate >= untilSec) finish()
    }, (_at, error) => (error ? reject(new Error(error)) : finish()))
  })
}

async function verify(url: string, positions: number[], windowSec: number, timingOnly: boolean) {
  const whole = new MusicDecodeStream(url)
  const rate = await whole.sampleRate()
  if (!rate) throw new Error('cannot decode')
  const reference = timingOnly ? { startIndex: 0, samples: new Float32Array(0) } : await decodeWindow(whole, 0, 1e6, rate)
  whole.dispose()
  const results = []
  for (const position of positions) {
    const stream = new MusicDecodeStream(url)
    await stream.sampleRate()
    const got = await decodeWindow(stream, position, position + windowSec, rate)
    stream.dispose()
    let mismatches = 0
    let maxDiff = 0
    const offset = got.startIndex - reference.startIndex
    for (let i = 0; i < (timingOnly ? 0 : got.samples.length); i++) {
      const want = reference.samples[offset + i]
      const diff = Math.abs(got.samples[i] - want)
      if (!(diff === 0)) mismatches++
      if (diff > maxDiff || Number.isNaN(diff)) maxDiff = diff
    }
    results.push({ position, startIndex: got.startIndex, stampError: got.stampError, compared: got.samples.length, mismatches, maxDiff, firstChunkSec: got.firstChunkSec, trace: got.trace })
  }
  return { rate, referenceStart: reference.startIndex, referenceLength: reference.samples.length, results }
}

;(window as unknown as { verifyMp3Seek: typeof verify }).verifyMp3Seek = verify
