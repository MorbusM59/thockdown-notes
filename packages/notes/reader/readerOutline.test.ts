import { describe, expect, it } from 'vitest'
import { listChapters } from '../text/chapters'
import { outlineOf, shownSpan } from './readerOutline'
import { placeOfRow, type PageRow } from './readerPages'

const outline = (text: string) => outlineOf(text, listChapters(text))
/** What a bar's marks stand at, the minor ones in brackets. */
const marks = (text: string, span: { marks: readonly { at: number; minor: boolean }[] } | null | undefined) =>
  span?.marks.map(({ at, minor }) => { const line = text.slice(at).split('\n')[0]; return minor ? `(${line})` : line })

describe('the outline of a text', () => {
  const book = '# Book\n\nBy nobody.\n\n## One\n\n### A\n\nText.\n\n#### a\n\n##### deeper\n\n## Two\n\nThe end.\n\n'
  it('marks the chapters in the book, and the sections in their chapter', () => {
    const { book: whole, chapters } = outline(book)
    expect(marks(book, whole)).toEqual(['## One', '## Two'])
    expect(chapters.map((chapter) => marks(book, chapter))).toEqual([[], ['### A', '(#### a)'], []])
  })
  it('has the chapters cover the text without a gap, from its first words to its last', () => {
    for (const text of [book, '\n\nA foreword.\n## One\n## Two\nEnd.', '# One\na\n# Two\nb', 'Plain.\n', '### A\n### B\n']) {
      const { book: whole, chapters } = outline(text)
      expect(text.slice(whole!.from, whole!.to)).toBe(text.trim())
      expect(chapters[0].from).toBe(whole!.from)
      expect(chapters.at(-1)!.to).toBe(whole!.to)
      chapters.slice(1).forEach(({ from }, index) => expect(from).toBe(chapters[index].to))
    }
  })
  it('is one chapter without any ##, marked with the lesser headings', () => {
    const text = '# Title\n\n### A\n\nText.\n\n#### a\n\n### B\n'
    const { book: whole, chapters } = outline(text)
    expect(marks(text, whole)).toEqual([])
    expect(chapters.map((chapter) => marks(text, chapter))).toEqual([['### A', '(#### a)', '### B']])
  })
  it('takes a # for every chapter, and the levels below it for the sections', () => {
    const text = '# One\n\n## A\nText.\n\n### a\n\n# Two\n'
    const { book: whole, chapters } = outline(text)
    expect(marks(text, whole)).toEqual(['# One', '# Two'])
    expect(marks(text, chapters[0])).toEqual(['## A', '(### a)'])
  })
  it('marks a subsection right under its section\'s heading with the section alone', () => {
    const text = '## One\n\n### A\n\n#### a\n\n#### b\n'
    expect(marks(text, outline(text).chapters[0])).toEqual(['### A', '(#### b)'])
  })
  it('has nothing to show of an empty text', () => {
    expect(outline(' \n').book).toBeNull()
    expect(shownSpan(outline(''), 'chapter', 0)).toBeNull()
  })
  it('finds the place of a character, and the character of that place', () => {
    const { book: whole, placeOf, spanOf } = outline(book)
    for (let at = whole!.from; at < whole!.to; at += 1) expect(spanOf(placeOf(at), null).from).toBe(at)
  })
})

describe('placeOfRow', () => {
  const rows: PageRow[] = [{ top: 100, bottom: 130 }, { top: 125, bottom: 155 }, { top: 170, bottom: 200 }]
  // A paragraph of two lines, whose own box is lower than its letters', and a heading.
  const marked = [{ line: 4, top: 3 }, { line: 5, top: 53, end: true }, { line: 6, top: 74 }, { line: 7, top: 98, end: true }]
  it('is at the line of what starts in the row, though that starts below the row\'s top', () => {
    expect(placeOfRow(rows, 0, marked, 100)).toEqual({ line: 4, into: 0 })
    expect(placeOfRow(rows, 2, marked, 100)).toEqual({ line: 6, into: 0 })
  })
  it('is part way into a paragraph that started before', () => {
    const place = placeOfRow(rows, 1, marked, 100)
    expect(place?.line).toBe(4)
    expect(place?.into).toBeCloseTo(0.44)
  })
})
