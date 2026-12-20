import { describe, expect, it } from 'vitest'
import { libraryChoiceText, poolIsNarrowed, poolSourcesText, sameLibraryChoice, type PoolSourceFacts } from './poolSources'
import cases from './poolSourcesCases.json'

const sets = [{ slot: 11, name: 'Set A' }, { slot: 12, name: 'Set B' }]

describe('poolSourcesText', () => {
  it('names every set as All sets, and only the factors that narrow', () => {
    expect(poolSourcesText({ sets, activeSetIds: [11, 12] })).toBe('All sets')
    expect(poolSourcesText({ sets, activeSetIds: [11, 12], choice: ['artist', 'Michael Jackson', 'Bad'] })).toBe('All sets | Michael Jackson (Bad)')
  })
  it('lists sets, choice, tags and an applied filter in that order', () => {
    expect(poolSourcesText({
      sets, activeSetIds: [11], choice: ['folder', 'Music/electronic'], tags: ['DnB', 'Night'],
      filter: { enabled: true, query: ' night drive ' },
    })).toBe('Set A | /electronic | <DnB> <Night> | "night drive"')
  })
  it('leaves out a filter that is off or empty', () => {
    expect(poolSourcesText({ sets, activeSetIds: [12], filter: { enabled: false, query: 'x' } })).toBe('Set B')
    expect(poolSourcesText({ sets, activeSetIds: [12], filter: { enabled: true, query: '  ' } })).toBe('Set B')
  })
})

describe('library choices', () => {
  it('names an artist alone, with an album, and a folder by its last part', () => {
    expect(libraryChoiceText(['artist', 'A'])).toBe('A')
    expect(libraryChoiceText(['folder', 'Music/House/Deep'])).toBe('/Deep')
  })
  it('compares by value and counts tags as narrowing', () => {
    expect(sameLibraryChoice(['artist', 'A', 'x'], ['artist', 'A', 'x'])).toBe(true)
    expect(sameLibraryChoice(['artist', 'A'], ['artist', 'A', 'x'])).toBe(false)
    expect(sameLibraryChoice(null, undefined)).toBe(true)
    expect(poolIsNarrowed({ choice: null, tags: [] })).toBe(false)
    expect(poolIsNarrowed({ choice: null, tags: ['DnB'] })).toBe(true)
  })
})

describe('the shared cases (poolSourcesCases.json, also run by PoolSourcesTest.java)', () => {
  it('names every case as the file says', () => {
    for (const { facts, text } of cases.cases) {
      expect(poolSourcesText({ sets: cases.sets, ...(facts as Omit<PoolSourceFacts, 'sets'>) })).toBe(text)
    }
  })
})
