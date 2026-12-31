import { describe, expect, it } from 'vitest'
import { GUIDE_SECTIONS, guideSectionOf } from './guideText'

describe('the user guide', () => {
  it('has each section once, and each entry once in its section', () => {
    // The titles name the entries in the guide's contents, and are their keys.
    const ids = GUIDE_SECTIONS.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const { id, entries } of GUIDE_SECTIONS) {
      const titles = entries.map(({ title }) => title)
      expect(titles.length, id).toBeGreaterThan(0)
      expect(new Set(titles).size, id).toBe(titles.length)
    }
  })

  it('names a gesture only at the start of a line', () => {
    for (const { entries } of GUIDE_SECTIONS) for (const { title, body } of entries) {
      for (const line of body.split('\n')) expect(line.replace(/^\*\*\*[^*]+:\*\*\* /, ''), title).not.toContain('*')
    }
  })

  it('opens Notes and the Library at their list, or at the mode their text is in', () => {
    expect(guideSectionOf('editor', false)).toBe('notes')
    expect(guideSectionOf('notes', false)).toBe('notes')
    expect(guideSectionOf('editor', true)).toBe('editor')
    expect(guideSectionOf('notes', true)).toBe('reader')
    expect(guideSectionOf('library', false)).toBe('library')
    expect(guideSectionOf('library', true)).toBe('reader')
  })
})
