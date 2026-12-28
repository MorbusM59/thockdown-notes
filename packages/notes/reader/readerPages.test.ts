import { describe, expect, it } from 'vitest'
import { mergeRows, pageEnd, pageStart, type PageRow } from './readerPages'

/** Lines of 20 px on a pitch of 25. */
const lines = (count: number, marks: Record<number, Partial<PageRow>> = {}): PageRow[] =>
  Array.from({ length: count }, (_, i) => ({ top: i * 25, bottom: (i * 25) + 20, ...marks[i] }))

describe('pageEnd', () => {
  it('takes the lines that fit whole', () => {
    expect(pageEnd(lines(20), 0, 100)).toBe(4)
    expect(pageEnd(lines(20), 0, 95)).toBe(4)
    expect(pageEnd(lines(20), 0, 93)).toBe(3)
  })
  it('ends before a chapter, but not before the one it starts with', () => {
    expect(pageEnd(lines(20, { 0: { startsChapter: true }, 2: { startsChapter: true } }), 0, 100)).toBe(2)
  })
  it('leaves a heading to the page its text is on', () => {
    expect(pageEnd(lines(20, { 3: { heading: true } }), 0, 100)).toBe(3)
    expect(pageEnd(lines(4, { 3: { heading: true } }), 0, 100)).toBe(4)
    expect(pageEnd(lines(20, { 0: { heading: true }, 1: { heading: true }, 2: { heading: true }, 3: { heading: true } }), 0, 100)).toBe(4)
  })
  it('always turns to something new', () => {
    expect(pageEnd(lines(20), 3, 5)).toBe(4)
  })
})

describe('pageStart', () => {
  it('fills the page upwards, and stops at a chapter', () => {
    expect(pageStart(lines(20), 10, 100)).toBe(6)
    expect(pageStart(lines(20, { 8: { startsChapter: true } }), 10, 100)).toBe(8)
    expect(pageStart(lines(20), 2, 100)).toBe(0)
  })
})

describe('mergeRows', () => {
  const words = (top: number, bottom: number) => ({ top, bottom, heading: false, whole: false })
  it('puts the pieces of a line together, and keeps lines set tight apart', () => {
    expect(mergeRows([words(0, 24), words(2, 22), words(18, 42), words(36, 60)], 500).map(({ top, bottom }) => [top, bottom])).toEqual([[0, 24], [18, 42], [36, 60]])
  })
  it('shows what is taller than a page a page at a time', () => {
    expect(mergeRows([{ top: 0, bottom: 250, heading: false, whole: true }], 100).map(({ top, bottom }) => [top, bottom])).toEqual([[0, 100], [100, 200], [200, 250]])
  })
})
