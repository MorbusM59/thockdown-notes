import { describe, expect, it } from 'vitest'
import { carriesTags, remainingPoolTags, sanitizeTags, tagName, tagsIn, withoutTag, withTag } from './songTags'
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
    expect(createPoolMatcher({ slots: [1], filter: EMPTY_POOL_FILTER, tags: ['calm'] })(song)).toBe(true)
    expect(createPoolMatcher({ slots: [1], filter: EMPTY_POOL_FILTER, tags: ['Fast'] })(song)).toBe(false)
  })
})
