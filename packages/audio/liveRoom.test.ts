import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveRoom, ROOM_REBUILD_DELAY_MS } from './liveRoom'
import { ROOM_CROSSFADE_SEC, type RoomShape } from './room'

/** Just enough Web Audio on a clock the test moves: gains that ramp linearly, and sources that end when the clock passes their stop. */
class FakeContext {
  sampleRate = 8000
  currentTime = 0
  /** Every change of a convolver's buffer, with the gain it was heard at. */
  swaps: number[] = []
  private readonly sources: Array<{ stopAt: number; ended: boolean; onended: (() => void) | null }> = []

  createGain() {
    let from = { value: 1, at: 0 }
    let to = { value: 1, at: 0 }
    const read = () => (this.currentTime >= to.at ? to.value : from.value + ((to.value - from.value) * (this.currentTime - from.at)) / (to.at - from.at))
    const set = (value: number) => { from = { value, at: this.currentTime }; to = from }
    const gain = {
      get value() { return read() },
      set value(value: number) { set(value) },
      cancelScheduledValues: () => {},
      setValueAtTime: (value: number) => set(value),
      linearRampToValueAtTime: (value: number, at: number) => { from = { value: read(), at: this.currentTime }; to = { value, at } },
    }
    return { gain, connect: () => {}, disconnect: () => {} }
  }

  createConvolver() {
    const swaps = this.swaps
    let output: { gain: { value: number } } | null = null
    return {
      normalize: true,
      set buffer(_: unknown) { swaps.push(output?.gain.value ?? 0) },
      connect: (node: { gain: { value: number } }) => { output = node },
      disconnect: () => {},
    }
  }

  createBuffer() { return { copyToChannel: () => {} } }

  createConstantSource() {
    const source = { stopAt: Infinity, ended: false, onended: null as (() => void) | null, offset: { value: 1 }, connect: () => {}, disconnect: () => {}, start: () => {}, stop: (at: number) => { source.stopAt = at } }
    this.sources.push(source)
    return source
  }

  advance(seconds: number): void {
    const steps = Math.round(seconds * 1000)
    for (let i = 0; i < steps; i += 1) {
      this.currentTime += 0.001
      vi.advanceTimersByTime(1)
      for (const source of this.sources) {
        if (source.ended || this.currentTime < source.stopAt) continue
        source.ended = true
        source.onended?.()
      }
    }
  }
}

const room = (size: number): RoomShape => ({ size, foliage: 0.5 } as RoomShape)

describe('LiveRoom', () => {
  let context: FakeContext
  let live: LiveRoom
  const heard = () => (live as unknown as { builtKey: string }).builtKey

  beforeEach(() => {
    vi.useFakeTimers()
    context = new FakeContext()
    live = new LiveRoom(context as unknown as BaseAudioContext)
    live.setRoom(room(0.1))
  })
  afterEach(() => vi.useRealTimers())

  it('never gives a convolver a new room while it is heard, however fast the rooms change', () => {
    for (let step = 0; step < 12; step += 1) {
      live.setRoom(room(0.15 + step * 0.05))
      context.advance((ROOM_REBUILD_DELAY_MS + 30) / 1000)
    }
    context.advance(ROOM_CROSSFADE_SEC * 3)
    expect(context.swaps.length).toBeGreaterThan(3)
    for (const gain of context.swaps.slice(1)) expect(gain).toBeCloseTo(0, 6)
  })

  it('ends on the last room asked for, and on the first again if that is where the control returned', () => {
    const before = heard()
    live.setRoom(room(0.4))
    context.advance(0.2)
    live.setRoom(room(0.9))
    context.advance(2)
    const last = heard()
    expect(last).not.toBe(before)
    live.setRoom(room(0.4))
    context.advance(0.2)
    const middle = heard()
    live.setRoom(room(0.9))
    context.advance(0.15)
    live.setRoom(room(0.4))
    context.advance(2)
    expect(heard()).toBe(middle)
  })

  it('builds nothing after it is taken down', () => {
    live.setRoom(room(0.4))
    context.advance(0.2)
    live.setRoom(room(0.9))
    context.advance(0.15)
    const swaps = context.swaps.length
    live.dispose()
    context.advance(2)
    expect(context.swaps).toHaveLength(swaps)
  })
})
