import { describe, expect, it } from 'vitest'
import type { MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'
import { poolFromPlaying } from '@thockdown/visualizer/shared/poolQueue'
import { poolListEntryAt, poolListSlotWindow, poolListWindow } from './poolListWindow'
import { poolListGroups, poolSectionText, poolSubsectionText, sliceOffsets, SLICE_ALBUM_START as A, SLICE_ARTIST_END as E, SLICE_ARTIST_START as S } from './poolListGroups'

const even = (count: number, pitch: number) => Float64Array.from({ length: count + 1 }, (_, index) => index * pitch)

describe('poolListWindow', () => {
  it('mounts exactly the entries meeting the viewport, plus the overscan', () => {
    // 100px entries, viewport 250px at 300 into the list -> entries 3,4,5
    expect(poolListWindow(even(1000, 100), 300, 250, 0)).toEqual({ first: 3, last: 5 })
    expect(poolListWindow(even(1000, 100), 300, 250, 2)).toEqual({ first: 1, last: 7 })
  })
  it('clamps to the list at both ends', () => {
    expect(poolListWindow(even(3, 100), -40, 500, 5)).toEqual({ first: 0, last: 2 })
    expect(poolListWindow(even(20, 100), 10_000, 500, 1)).toEqual({ first: 0, last: -1 })
  })
  it('covers every pixel of the viewport at every scroll position, over uneven heights', () => {
    const heights = [40, 87.5, 120.25, 61]
    const offsets = new Float64Array(501)
    for (let index = 0; index < 500; index += 1) offsets[index + 1] = offsets[index] + heights[(index * 7) % 4]
    for (let top = -20; top < offsets[500]; top += 13.3) {
      const { first, last } = poolListWindow(offsets, top, 640, 0)
      expect(offsets[first]).toBeLessThanOrEqual(Math.max(0, top))
      expect(offsets[last + 1]).toBeGreaterThanOrEqual(Math.min(top + 640, offsets[500]))
      expect(poolListEntryAt(offsets, top)).toBe(Math.max(0, first))
    }
  })
  it('mounts nothing for an empty or unmeasured list', () => {
    expect(poolListWindow(even(0, 100), 0, 500, 3)).toEqual({ first: 0, last: -1 })
    expect(poolListWindow(even(10, 0), 0, 500, 3)).toEqual({ first: 0, last: -1 })
  })
})

const song = (id: number, artist: string, album: string) => ({ id, artist, album, title: `t${id}` } as unknown as MusicSongEntry)

describe('poolListGroups', () => {
  it('rotates only priority mode to the playing song', () => {
    const songs = [song(1, 'A', 'x'), song(2, 'A', 'x'), song(3, 'A', 'x')]
    expect(poolFromPlaying(songs, 2, 'mix').map((entry) => entry.id)).toEqual([2, 3, 1])
    expect(poolFromPlaying(songs, 2, 'folder').map((entry) => entry.id)).toEqual([1, 2, 3])
    expect(poolFromPlaying(songs, 2, 'artist').map((entry) => entry.id)).toEqual([1, 2, 3])
  })

  it('groups adjacent runs only, in order, with one label per adjacent album', () => {
    const songs = [
      song(1, 'A', 'x'), song(2, 'A', 'x'), song(3, 'A', 'y'),
      song(4, 'B', 'x'),
      song(5, 'A', 'y'), song(6, 'A', 'x'),
    ]
    const { kinds, artistCounts, albumCounts } = poolListGroups(songs)
    expect([...kinds]).toEqual([S | A, 0, A | E, S | A | E, S | A, A | E])
    expect([...artistCounts]).toEqual([3, 0, 0, 1, 2, 0])
    expect([...albumCounts]).toEqual([2, 0, 1, 1, 1, 1])
  })
  it('lays the slices out as a prefix sum with the gap before every container but the first', () => {
    const heights = new Float64Array(8)
    heights[S | A] = 50; heights[S | A | E] = 60; heights[0] = 10; heights[A | E] = 30
    const { kinds } = poolListGroups([song(1, 'A', 'x'), song(2, 'A', 'x'), song(3, 'A', 'y'), song(4, 'B', 'x')])
    // kinds: S|A, 0, A|E, S|A|E
    expect([...sliceOffsets(kinds, heights, 5)]).toEqual([0, 50, 60, 90, 155])
  })
  it('groups folder mode at its first divergent folder and its first child', () => {
    const songs = [
      { ...song(1, 'A', 'x'), filePath: '/Music/House/Deep/track 2.mp3' },
      { ...song(2, 'A', 'x'), filePath: '/Music/House/Other/track 10.mp3' },
      { ...song(3, 'A', 'x'), filePath: '/Music/Jazz/Album/track.mp3' },
    ]
    const groups = poolListGroups(songs, 'folder')
    expect(groups.folderDepth).toBe(1)
    expect([...groups.kinds]).toEqual([S | A, A | E, S | A | E])
    expect(poolSectionText(songs[0], 'folder', groups.folderDepth)).toBe('House')
    expect(poolSubsectionText(songs[0], 'folder', groups.folderDepth)).toBe('Deep')
    expect(poolSectionText(songs[2], 'folder', groups.folderDepth)).toBe('Jazz')
  })
})

describe('poolListSlotWindow', () => {
  it('pads a window to the slot count, so a slide by one keeps every key but one', () => {
    expect(poolListSlotWindow({ first: 10, last: 14 }, 100, 8)).toEqual({ first: 10, last: 17 })
    const a = poolListSlotWindow({ first: 10, last: 14 }, 100, 8)
    const b = poolListSlotWindow({ first: 11, last: 15 }, 100, 8)
    const keys = (w: { first: number; last: number }) => new Set(Array.from({ length: w.last - w.first + 1 }, (_, i) => (w.first + i) % 8))
    expect(keys(a)).toEqual(keys(b))
  })
  it('stays inside the list at its end, and shrinks to a short list', () => {
    expect(poolListSlotWindow({ first: 95, last: 99 }, 100, 8)).toEqual({ first: 92, last: 99 })
    expect(poolListSlotWindow({ first: 0, last: 2 }, 3, 8)).toEqual({ first: 0, last: 2 })
    expect(poolListSlotWindow({ first: 0, last: -1 }, 0, 8)).toEqual({ first: 0, last: -1 })
  })
})
