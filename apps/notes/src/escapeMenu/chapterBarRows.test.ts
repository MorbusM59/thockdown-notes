import { describe, expect, it } from 'vitest'
import { chapterBarRowsFor, nextChapterBarFit, type ChapterBarFit } from './chapterBarRows'

describe('the chapter bar in a narrow slot', () => {
  it('keeps one row while the narration is at least as wide as either vitals box', () => {
    expect(chapterBarRowsFor(608, 200, 4)).toBe(1)
    expect(chapterBarRowsFor(607, 200, 4)).toBe(2)
  })

  it('stacks the vitals once both no longer fit side by side', () => {
    expect(chapterBarRowsFor(404, 200, 4)).toBe(2)
    expect(chapterBarRowsFor(403, 200, 4)).toBe(3)
  })

  it('never moves back and forth while only the figures change', () => {
    let fit: ChapterBarFit | null = null
    const seen = [199, 201, 199, 201, 199].map((vitals) => {
      fit = nextChapterBarFit(fit, '608', chapterBarRowsFor(608, vitals, 4))
      return fit.rows
    })
    expect(seen).toEqual([1, 2, 2, 2, 2])
  })

  it('decides afresh when the slot is resized', () => {
    expect(nextChapterBarFit({ slotKey: '400', rows: 3 }, '900', 1).rows).toBe(1)
  })
})
