import { describe, expect, it } from 'vitest'
import { chapterBarRowsFor, nextChapterBarFit, type ChapterBarFit } from './chapterBarRows'

describe('the vitals under the chapter bar', () => {
  it('stack once both no longer fit side by side', () => {
    expect(chapterBarRowsFor(404, 200, 4)).toBe(2)
    expect(chapterBarRowsFor(403, 200, 4)).toBe(3)
  })

  it('never move back and forth while only the figures change', () => {
    let fit: ChapterBarFit | null = null
    const seen = [199, 201, 199, 201, 199].map((vitals) => {
      fit = nextChapterBarFit(fit, '404', chapterBarRowsFor(404, vitals, 4))
      return fit.rows
    })
    expect(seen).toEqual([2, 3, 3, 3, 3])
  })

  it('are placed afresh when the slot is resized', () => {
    expect(nextChapterBarFit({ slotKey: '400', rows: 3 }, '900', 2).rows).toBe(2)
  })
})
