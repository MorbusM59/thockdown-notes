import { describe, expect, it, vi } from 'vitest'
import { tapTransport, type TransportTapState } from './transportTap'

const base: TransportTapState = { scheduleHeard: false, heard: false, musicChannel: true, soundscapeChannel: true, hasActiveSets: true, soundscapeEnabled: false }
const actions = () => ({ scheduleOff: vi.fn(), openMusicLibrary: vi.fn(), setSoundscapeMode: vi.fn(), pauseSoundscape: vi.fn() })

describe('the music bar play button (tapTransport)', () => {
  it('toggles the mix with the media-key trace OFF', () => {
    const toggle = vi.fn(() => 'play' as never)
    tapTransport(base, actions(), toggle)
    expect(toggle).toHaveBeenCalledTimes(1)
  })
  it('turns the schedule off while it is heard', () => {
    const a = actions(); const toggle = vi.fn()
    tapTransport({ ...base, scheduleHeard: true }, a, toggle)
    expect(a.scheduleOff).toHaveBeenCalledTimes(1)
    expect(toggle).not.toHaveBeenCalled()
  })
  it('opens the library with nothing to play from', () => {
    const a = actions()
    tapTransport({ ...base, hasActiveSets: false, soundscapeChannel: false }, a, vi.fn())
    expect(a.openMusicLibrary).toHaveBeenCalledTimes(1)
  })
})
