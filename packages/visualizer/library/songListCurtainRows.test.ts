import { describe, expect, it } from 'vitest'
import { poolListSequence, setListSequence, type SetListRowKind } from './songListCurtainRows'
import { SLICE_ALBUM_START, SLICE_ARTIST_END, SLICE_ARTIST_START } from './poolListGroups'

const ALL: SetListRowKind[] = ['heading', 'heading-open', 'divider', 'divider-open', 'song', 'song-last']

describe('setListSequence', () => {
  it('uses only the kinds it was given', () => {
    for (const available of [['heading'], ['heading-open', 'song', 'song-last'], ALL, ['heading', 'heading-open', 'divider']] as SetListRowKind[][]) {
      const sequence = setListSequence(new Set(available), 0.5)
      expect(sequence.length).toBeGreaterThan(0)
      expect(sequence.every((kind) => available.includes(kind))).toBe(true)
    }
  })

  it('is only closed headings when nothing is open, as the list then is', () => {
    expect(new Set(setListSequence(new Set(ALL), 0))).toEqual(new Set(['heading']))
  })

  it('starts each tile on a heading and keeps every open run well formed, so the tile joins itself', () => {
    const sequence = setListSequence(new Set(ALL), 0.5)
    expect(sequence[0]).toMatch(/^heading/)
    for (let index = 0; index < sequence.length; index += 1) {
      const kind = sequence[index]
      const next = sequence[(index + 1) % sequence.length]
      // A song run ends on its last song; nothing but a song follows an open divider.
      if (kind === 'divider-open') expect(next).toBe('song')
      if (kind === 'song') expect(next === 'song' || next === 'song-last').toBe(true)
      if (kind === 'song-last') expect(next).not.toBe('song')
      if (kind === 'heading-open') expect(['divider', 'divider-open']).toContain(next)
    }
  })

  it('is the same sequence every time, so the tile is drawn once', () => {
    expect(setListSequence(new Set(ALL), 0.3)).toEqual(setListSequence(new Set(ALL), 0.3))
  })

  it('has nothing to draw without a heading of either kind', () => {
    expect(setListSequence(new Set(['song', 'song-last']), 0.5)).toEqual([])
  })
})

describe('poolListSequence', () => {
  const OPEN = SLICE_ARTIST_START | SLICE_ALBUM_START
  // Containers of 1, 3 and 2 songs.
  const kinds = [OPEN | SLICE_ARTIST_END, OPEN, 0, SLICE_ARTIST_END, OPEN, SLICE_ARTIST_END]

  it('starts on a container and stops before one, so the tile joins itself', () => {
    const sequence = poolListSequence(kinds, 2)
    expect(sequence[0] & SLICE_ARTIST_START).toBeTruthy()
    expect(sequence[sequence.length - 1] & SLICE_ARTIST_END).toBeTruthy()
    expect(sequence.length).toBeGreaterThanOrEqual(64)
  })

  it('repeats the list\'s own kinds in order', () => {
    const sequence = poolListSequence(kinds, 4)
    expect(sequence.slice(0, 6)).toEqual([kinds[4], kinds[5], kinds[0], kinds[1], kinds[2], kinds[3]])
  })

  it('has nothing to draw for an empty list', () => {
    expect(poolListSequence([], 0)).toEqual([])
  })
})
