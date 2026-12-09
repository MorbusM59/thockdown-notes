import { beforeEach, describe, expect, it, vi } from 'vitest'

const music = vi.hoisted(() => ({ pauseMusic: vi.fn(), startMusic: vi.fn(async () => {}) }))
vi.mock('./nowPlaying', () => ({ readNowPlaying: () => music }))
const route = vi.hoisted(() => ({ connected: true, resumeAudioConnection: vi.fn() }))
vi.mock('./audioConnection', () => ({ readAudioConnection: () => ({ connected: route.connected }), resumeAudioConnection: () => route.resumeAudioConnection() }))

import { installMixPorts, mixHeard, switchSoundscapeChannel, toggleMix } from './mixTransport'

installMixPorts({ log: () => {} })

describe('the mix transport', () => {
  beforeEach(() => {
    music.pauseMusic.mockClear()
    music.startMusic.mockClear()
    route.resumeAudioConnection.mockClear()
    route.connected = true
  })

  it('resumes a disconnected output and changes nothing else, whatever is heard', () => {
    route.connected = false
    for (const heard of [true, false]) {
      const setSoundscape = vi.fn()
      const pause = vi.fn()
      expect(toggleMix(heard, setSoundscape, pause)).toBe('resume')
      expect(setSoundscape).not.toHaveBeenCalled()
      expect(pause).not.toHaveBeenCalled()
    }
    expect(route.resumeAudioConnection).toHaveBeenCalledTimes(2)
    expect(music.pauseMusic).not.toHaveBeenCalled()
    expect(music.startMusic).not.toHaveBeenCalled()
  })

  it('has something to pause while the music or a soundscape is heard, the schedule\'s included', () => {
    expect(mixHeard(false, false)).toBe(false)
    expect(mixHeard(true, false)).toBe(true)
    expect(mixHeard(false, true)).toBe(true)
  })

  it('pauses both while anything is heard, and never asks for play', () => {
    const setSoundscape = vi.fn()
    const pause = vi.fn()
    toggleMix(true, setSoundscape, pause)
    expect(music.pauseMusic).toHaveBeenCalledOnce()
    expect(pause).toHaveBeenCalledOnce()
    expect(setSoundscape).not.toHaveBeenCalled()
    expect(music.startMusic).not.toHaveBeenCalled()
  })

  it('plays both while nothing is heard', () => {
    const setSoundscape = vi.fn()
    const pause = vi.fn()
    toggleMix(false, setSoundscape, pause)
    expect(music.startMusic).toHaveBeenCalledOnce()
    expect(setSoundscape).toHaveBeenCalledWith('playing')
    expect(pause).not.toHaveBeenCalled()
  })

  it('lets a soundscape switched in join a mix that is heard, and only then', () => {
    const setSoundscape = vi.fn()
    const setChannel = vi.fn()
    switchSoundscapeChannel(true, true, 'paused', setSoundscape, setChannel)
    expect(setSoundscape).toHaveBeenCalledWith('playing')
    setSoundscape.mockClear()
    switchSoundscapeChannel(true, false, 'paused', setSoundscape, setChannel)
    expect(setSoundscape).not.toHaveBeenCalled()
    expect(setChannel).toHaveBeenCalledWith(true)
  })
})
