// verify: reads-repository (builds the native engine from its source, serves the browser's through Vite and plays both)
// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { KeystrokeVoice } from '@thockdown/keystrokes/keystrokeVoice'
import type { WebKeystrokeOutput } from '@thockdown/keystrokes/webKeystrokeOutput'

/**
 * THE PHONE'S KEY SOUNDS ARE THE DESKTOP'S: the same voices through the native
 * engine (android/app/src/main/cpp/keySoundEngine.cpp) and through the
 * browser's (packages/keystrokes/webKeystrokeOutput.ts, on an
 * OfflineAudioContext) come out the same. The room is noise; the browser is
 * given the native engine's generator for it. Needs a C++ compiler, which a
 * Windows machine may not have; CI does.
 */

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const CPP = `${ROOT}apps/soundscapes/android/app/src/main/cpp`
const SOUNDS = `${ROOT}packages/keystrokes/sounds`
/** The file of each channel that is played below: its first sample, of the pops its second, a file of 16 bits. */
const SAMPLES = { bass: `${SOUNDS}/bass.wav`, creamy: `${SOUNDS}/keys/setc/ckey-01.wav`, forge: `${SOUNDS}/keys/setd/dkey-01.wav`, pops: `${SOUNDS}/keys/seta/akey02.wav` }
const CHANNELS = Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]
const COMPILER = ['c++', 'g++', 'clang++'].find((name) => spawnSync(name, ['--version']).status === 0)

interface Mix { rate: number; frames: number; volume: number; reverb: number; space: number }

const strike = { sample: 0, reverse: false, flip: false, rate: 1, gain: 0.4, delaySec: 0 } as const
/** Each side of the pan, each form of a sample, pitched up and down, layered and repeated. */
const VOICES: KeystrokeVoice[] = [
  { pan: 0, strikes: [{ ...strike, channel: 'creamy' }, { ...strike, channel: 'bass', rate: 0.93 }] },
  { pan: -0.4, strikes: [{ ...strike, channel: 'forge', delaySec: 0.1, rate: 1.7, flip: true }] },
  { pan: 0.7, strikes: [{ ...strike, channel: 'pops', sample: 1, delaySec: 0.15, reverse: true, rate: 1.41 }, { ...strike, channel: 'forge', delaySec: 0.23, gain: 0.1, reverse: true, flip: true }] },
]

let folder: string
let browser: Browser
let server: ViteDevServer
let page: Page

beforeAll(async () => {
  if (!COMPILER) return
  folder = mkdtempSync(join(tmpdir(), 'key-sounds-'))
  execFileSync(COMPILER, ['-std=c++17', '-O2', '-o', join(folder, 'depth'), `${CPP}/host/keySoundDepth.cpp`])
  execFileSync(COMPILER, ['-std=c++17', '-O2', '-o', join(folder, 'render'), `${CPP}/host/keySoundRender.cpp`, `${CPP}/keySoundEngine.cpp`])
  server = await createServer({ configFile: `${ROOT}apps/soundscapes/vite.config.ts`, logLevel: 'silent', server: { port: 0, strictPort: false } })
  await server.listen()
  browser = await chromium.launch()
  page = await browser.newPage()
  // A page of the server's without the app in it.
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  await page.goto(`${server.resolvedUrls?.local[0]}blank`)
  await page.addScriptTag({ type: 'module', content: `import { WebKeystrokeOutput } from '/@fs${ROOT}packages/keystrokes/webKeystrokeOutput.ts'; window.WebKeystrokeOutput = WebKeystrokeOutput` })
  await page.waitForFunction(() => 'WebKeystrokeOutput' in window)
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await server?.close()
  if (folder) rmSync(folder, { recursive: true })
})

function native(mix: Mix, callback: number): Float32Array {
  const voices = join(folder, 'voices')
  writeFileSync(voices, new Float32Array(VOICES.flatMap(({ pan, strikes }) => [pan, strikes.length, ...strikes.flatMap((each) => [CHANNELS.indexOf(each.channel as keyof typeof SAMPLES), Number(each.reverse), Number(each.flip), each.rate, each.gain, each.delaySec])])))
  const args = [mix.rate, mix.frames, callback, mix.volume, mix.reverb, mix.space].map(String)
  const out = execFileSync(join(folder, 'render'), [...args, voices, ...Object.values(SAMPLES)], { maxBuffer: 1 << 28 })
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength))
}

async function inBrowser(mix: Mix): Promise<Float32Array> {
  return new Float32Array(await page.evaluate(async ({ mix, voices }) => {
    let context: OfflineAudioContext | undefined
    Object.assign(window, { AudioContext: function () {
      context = new OfflineAudioContext(2, mix.frames, mix.rate)
      Object.defineProperty(context, 'state', { value: 'running' })
      return context
    } })
    let seed = 0x6b657973
    Math.random = () => {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
      return (seed >>> 0) / 4294967296
    }
    const output = new (window as unknown as { WebKeystrokeOutput: new () => WebKeystrokeOutput }).WebKeystrokeOutput()
    output.setVolume(mix.volume)
    output.setReverb(mix.reverb, mix.space)
    output.setEnabled(true)
    await output.load()
    for (const voice of voices) await output.play(voice)
    const rendered = await context!.startRendering()
    const out: number[] = []
    const [left, right] = [rendered.getChannelData(0), rendered.getChannelData(1)]
    for (let i = 0; i < mix.frames; i += 1) out.push(left[i], right[i])
    return out
  }, { mix, voices: VOICES }))
}

/** How far below `heard` what differs from it lies, in dB. */
function difference(heard: Float32Array, other: Float32Array): number {
  let signal = 0
  let error = 0
  heard.forEach((value, i) => {
    signal += value * value
    error += (value - other[i]) ** 2
  })
  expect(signal).toBeGreaterThan(0)
  return 10 * Math.log10(error / signal)
}

it.skipIf(!COMPILER)('sounds as the browser does, dry and in a room', { timeout: 60_000 }, async () => {
  const mix = { rate: 44100, frames: 44100, volume: 0.8, reverb: 0, space: 0 }
  expect(difference(await inBrowser(mix), native(mix, 192))).toBeLessThan(-80)
  for (const [reverb, space] of [[0.3, 0], [1, 0.7]]) {
    const room = { ...mix, reverb, space }
    expect(difference(await inBrowser(room), native(room, 192))).toBeLessThan(-80)
  }
  // At the phone's rate the samples are resampled, each by its own code.
  const phone = { ...mix, rate: 48000, reverb: 0.3, space: 0.3 }
  expect(difference(await inBrowser(phone), native(phone, 96))).toBeLessThan(-60)
})

it.skipIf(!COMPILER)('sounds the same whatever the device asks for at a time, and never beyond full scale', () => {
  const mix = { rate: 48000, frames: 96000, volume: 1, reverb: 0.5, space: 0.5 }
  const whole = native(mix, mix.frames)
  expect(difference(whole, native(mix, 97))).toBeLessThan(-120)
  const loud = native({ ...mix, volume: 40 }, 192)
  expect(loud.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0)).toBeLessThanOrEqual(1)
})

it.skipIf(!COMPILER)('keeps the output as shallow as it holds, and never deeper for one gap', () => {
  const depths = (needed: number, seconds: number, dryEvery: number, soundEvery: number) =>
    execFileSync(join(folder, 'depth'), [needed, seconds, dryEvery, soundEvery].map(String), { encoding: 'utf8' }).trim().split('\n').map(Number)
  const typing = 200
  // Finds what the phone needs and hardly ever tries less.
  const found = depths(3, 1200, 0, typing)
  expect(Math.max(...found)).toBe(3)
  expect(found.slice(-600).filter((depth) => depth !== 3).length).toBeLessThan(5)
  // A phone that stalls every half minute whatever the depth stays shallow.
  const stalling = depths(1, 1200, 30, 100)
  expect(Math.max(...stalling)).toBe(2)
  expect(stalling.filter((depth) => depth !== 1).length).toBeLessThan(120)
  // Nothing is heard of an output running dry in silence.
  expect(Math.max(...depths(8, 60, 0, 0))).toBe(1)
})
