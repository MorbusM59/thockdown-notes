import { describe, expect, it } from 'vitest'
import { EMPTY_POOL_FILTER, type MusicPoolFilter } from '../shared/audioPlayer'
import { publishNowPlaying, readNowPlaying } from '../sound/nowPlaying'
import { applyPoolFilterDraft, clearPoolFilter, endPoolFilterEdit, readShownPoolFilter, setPoolFilterQuery, subscribePoolFilterDraft, togglePoolFilter } from './poolFilterDraft'

/** Playback as the desktop has it: a filter handed over is published LATER (`land`). */
function installPlayback() {
  let filter: MusicPoolFilter = EMPTY_POOL_FILTER
  let handed: MusicPoolFilter | null = null
  const publish = () => publishNowPlaying({
    ...readNowPlaying(),
    pool: { slots: [], active: [], counts: {} as never, filter, playMode: 'mix', playOrder: 'folder' },
    setPoolFilter: (next) => { handed = next },
  })
  publish()
  return {
    land() { if (handed) { filter = handed; handed = null; publish() } },
    applied: () => filter,
    setFromOutside(next: MusicPoolFilter) { filter = next; publish() },
  }
}

describe('the pool filter outside text entry is the applied one', () => {
  const playback = installPlayback()
  const unsubscribe = subscribePoolFilterDraft(() => {})

  it('drops an edit left without Enter', () => {
    setPoolFilterQuery('rain')
    expect(readShownPoolFilter().query).toBe('rain')
    endPoolFilterEdit()
    playback.land()
    expect(playback.applied()).toEqual(EMPTY_POOL_FILTER)
    expect(readShownPoolFilter()).toEqual(EMPTY_POOL_FILTER)
  })

  it('applies on Enter, showing the new filter until playback publishes it', () => {
    setPoolFilterQuery('rain')
    applyPoolFilterDraft()
    endPoolFilterEdit()
    expect(readShownPoolFilter().query).toBe('rain')
    playback.land()
    expect(playback.applied()).toEqual({ query: 'rain', enabled: true })
    expect(readShownPoolFilter()).toBe(playback.applied())
  })

  it('shows a filter changed from outside', () => {
    playback.setFromOutside({ query: 'rain', enabled: false })
    expect(readShownPoolFilter()).toEqual({ query: 'rain', enabled: false })
  })

  it('toggles and clears through playback', () => {
    togglePoolFilter()
    playback.land()
    expect(playback.applied()).toEqual({ query: 'rain', enabled: true })
    clearPoolFilter()
    playback.land()
    expect(playback.applied()).toEqual(EMPTY_POOL_FILTER)
    expect(readShownPoolFilter()).toEqual(EMPTY_POOL_FILTER)
    unsubscribe()
  })
})
