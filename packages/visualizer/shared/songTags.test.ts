import { describe, expect, it } from 'vitest'
import { carriesPoolTags, carriesTags, remainingPoolTags, remainingPoolTagsByKind, sanitizeFileTags, sanitizePoolTags, sanitizeTags, tagName, tagsIn, withoutTag, withPoolTag, withTag } from './songTags'
import { createPoolMatcher, EMPTY_POOL_FILTER } from './audioPlayer'

describe('Thockdown Tags', () => {
  it('stores a name on one line, trimmed, and compares without case', () => {
    expect(tagName('  Night \n drive  ')).toBe('Night drive')
    expect(sanitizeTags(['Calm', 'calm ', '', 3, 'Night'])).toEqual(['Calm', 'Night'])
  })

  it('adds a tag once, in the library\'s spelling', () => {
    expect(withTag(['Calm'], 'calm')).toEqual(['Calm'])
    expect(withTag([], 'dnb', ['DnB'])).toEqual(['DnB'])
    expect(withTag(['Calm'], '   ')).toEqual(['Calm'])
    expect(withoutTag(['Calm', 'DnB'], 'CALM')).toEqual(['DnB'])
  })

  it('lists the library\'s tags once each, alphabetically', () => {
    expect(tagsIn([['b', 'A'], undefined, ['a', 'C']])).toEqual(['A', 'b', 'C'])
  })

  it('narrows the pool to songs carrying every picked tag, and offers only what is left', () => {
    const songs = [['Calm', 'Night'], ['Calm'], ['Fast'], undefined]
    expect(songs.map((tags) => carriesTags(tags, ['calm']))).toEqual([true, true, false, false])
    expect(songs.map((tags) => carriesTags(tags, []))).toEqual([true, true, true, true])
    const narrowed = songs.filter((tags) => carriesTags(tags, ['Calm']))
    expect(remainingPoolTags(narrowed, ['Calm'])).toEqual(['Night'])
    // Picking every remaining tag in turn always leaves a song: a tag offered is carried by one.
    let picked: string[] = []
    let pool = songs
    for (let step = 0; step < 5; step += 1) {
      const left = remainingPoolTags(pool, picked)
      if (left.length === 0) break
      picked = [...picked, left[0]!]
      pool = pool.filter((tags) => carriesTags(tags, picked))
      expect(pool.length).toBeGreaterThan(0)
    }
  })

  it('is part of pool membership', () => {
    const song = { setIds: [1], title: 'A', artist: '', album: '', filePath: '/a.mp3', customTags: ['Calm'] }
    expect(createPoolMatcher({ slots: [1], filter: EMPTY_POOL_FILTER, tags: [{ kind: 'soundkeeper', name: 'calm' }] })(song)).toBe(true)
    expect(createPoolMatcher({ slots: [1], filter: EMPTY_POOL_FILTER, tags: [{ kind: 'soundkeeper', name: 'Fast' }] })(song)).toBe(false)
  })
})

describe('pool tags of every kind', () => {
  const jazz = { customTags: ['Calm'], embeddedTags: { genre: ['Jazz'], mood: ['Calm', 'Night'] } }
  const rock = { embeddedTags: { genre: ['Rock'], grouping: ['Live'] } }

  it('matches a tag only in its own kind', () => {
    expect(carriesPoolTags(jazz, [{ kind: 'genre', name: 'jazz' }, { kind: 'mood', name: 'night' }])).toBe(true)
    expect(carriesPoolTags(jazz, [{ kind: 'genre', name: 'Calm' }])).toBe(false)
    expect(carriesPoolTags(rock, [{ kind: 'soundkeeper', name: 'Calm' }])).toBe(false)
    expect(carriesPoolTags(rock, [])).toBe(true)
  })

  it('adds a tag once per kind', () => {
    const one = withPoolTag([], { kind: 'mood', name: ' Calm ' })
    expect(one).toEqual([{ kind: 'mood', name: 'Calm' }])
    expect(withPoolTag(one, { kind: 'mood', name: 'calm' })).toEqual(one)
    expect(withPoolTag(one, { kind: 'soundkeeper', name: 'Calm' })).toHaveLength(2)
  })

  it('offers what is left, kind by kind, the reader\'s own first, every offer leaving a song', () => {
    expect(remainingPoolTagsByKind([jazz, rock], [{ kind: 'genre', name: 'Rock' }])).toEqual([
      { kind: 'soundkeeper', tags: ['Calm'] },
      { kind: 'genre', tags: ['Jazz'] },
      { kind: 'mood', tags: ['Calm', 'Night'] },
      { kind: 'grouping', tags: ['Live'] },
    ])
    for (const { kind, tags } of remainingPoolTagsByKind([jazz, rock], [])) {
      for (const name of tags) expect([jazz, rock].some((song) => carriesPoolTags(song, [{ kind, name }]))).toBe(true)
    }
  })

  it('reads a stored list soundly, a bare name being a Thockdown Tag', () => {
    expect(sanitizePoolTags(['Calm', { kind: 'genre', name: 'Calm' }, { kind: 'nope', name: 'x' }, 3, null])).toEqual([
      { kind: 'soundkeeper', name: 'Calm' }, { kind: 'genre', name: 'Calm' },
    ])
    expect(sanitizePoolTags('Calm')).toEqual([])
  })

  it("cleans a file's tags and drops empty kinds", () => {
    expect(sanitizeFileTags({ genre: ['Jazz', 'jazz', ''], mood: [], other: ['x'] })).toEqual({ genre: ['Jazz'] })
    expect(sanitizeFileTags({})).toBeUndefined()
    expect(sanitizeFileTags(null)).toBeUndefined()
  })
})
