import { beforeEach, describe, expect, it, vi } from 'vitest'

const music = vi.hoisted(() => ({ pauseMusic: vi.fn(), startMusic: vi.fn(async () => {}), musicPlaying: false, setMusicChannel: vi.fn() }))
vi.mock('./nowPlaying', () => ({ readNowPlaying: () => music }))
const route = vi.hoisted(() => ({ connected: true, resumeAudioConnection: vi.fn() }))
vi.mock('./audioConnection', () => ({ readAudioConnection: () => ({ connected: route.connected }), resumeAudioConnection: () => route.resumeAudioConnection() }))

import { installMixPorts, installMixSoundscape, mixHeard, playFrom, switchSoundscapeChannel, toggleMix } from './mixTransport'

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

  it('starts the music with a soundscape that, switched in, makes a silent mix heard', () => {
    const setSoundscape = vi.fn()
    const setChannel = vi.fn()
    switchSoundscapeChannel(true, false, 'playing', setSoundscape, setChannel)
    expect(music.startMusic).toHaveBeenCalledTimes(1)
    music.startMusic.mockClear()
    for (const [heard, soundscape] of [[true, 'playing'], [false, 'paused'], [true, 'paused']] as const) {
      switchSoundscapeChannel(true, heard, soundscape, setSoundscape, setChannel)
    }
    switchSoundscapeChannel(false, false, 'playing', setSoundscape, setChannel)
    expect(music.startMusic).not.toHaveBeenCalled()
  })

  it('plays a dashboard pick as regular playback: from silence the soundscape starts with it (N1)', () => {
    const set = vi.fn()
    const setChannel = vi.fn()
    for (const [musicPlaying, heard, starts] of [[false, false, true], [true, false, false], [false, true, false]] as const) {
      set.mockClear()
      music.musicPlaying = musicPlaying
      installMixSoundscape({ heard, set, setChannel })
      playFrom('dashboard')
      expect(set.mock.calls).toEqual(starts ? [['playing']] : [])
    }
    expect(setChannel).not.toHaveBeenCalled()
    music.musicPlaying = false
  })

  it('plays a Songs pick as the music alone and a Soundscapes pick as the soundscape alone (N2, N3)', () => {
    const set = vi.fn()
    const setChannel = vi.fn()
    installMixSoundscape({ heard: true, set, setChannel })
    music.setMusicChannel.mockClear()
    playFrom('songs')
    expect(music.setMusicChannel.mock.calls).toEqual([[true]])
    expect(setChannel.mock.calls).toEqual([[false]])
    expect(set).not.toHaveBeenCalled()
    music.setMusicChannel.mockClear()
    setChannel.mockClear()
    playFrom('soundscapes')
    expect(music.setMusicChannel.mock.calls).toEqual([[false]])
    expect(setChannel.mock.calls).toEqual([[true]])
    expect(set.mock.calls).toEqual([['playing']])
    installMixSoundscape(null)
    expect(() => playFrom('dashboard')).not.toThrow()
  })
})
