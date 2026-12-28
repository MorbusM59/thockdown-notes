import { describe, expect, it } from 'vitest'
import { DEFAULT_READER_FONT, sanitizeReaderFont } from './readerFont'
import { offsetOfPlace, placeAt, placeOfOffset, sanitizeReaderPlace, topOfPlace } from './readerPlace'

describe('what is stored about reading', () => {
  it('comes back as it was', () => {
    expect(sanitizeReaderPlace(JSON.parse(JSON.stringify({ line: 12, into: 0.25 })))).toEqual({ line: 12, into: 0.25 })
    expect(sanitizeReaderFont(JSON.parse(JSON.stringify(DEFAULT_READER_FONT)))).toEqual(DEFAULT_READER_FONT)
  })

  it('is no place when it names no line', () => {
    for (const stored of [null, 'x', {}, { line: -1 }, { line: 1.5 }, { line: '3' }]) expect(sanitizeReaderPlace(stored)).toBeNull()
    expect(sanitizeReaderPlace({ line: 3, into: 'x' })).toEqual({ line: 3, into: 0 })
  })

  it('is the default font where it is not one', () => {
    expect(sanitizeReaderFont(null)).toEqual(DEFAULT_READER_FONT)
    expect(sanitizeReaderFont({ ...DEFAULT_READER_FONT, style: 'gone' }).style).toBe(DEFAULT_READER_FONT.style)
  })
})

describe('a place and its offset in the source', () => {
  const text = '# Title\nFirst line\nof a paragraph.\n\n- one\n          - deep\n- two\n\n\nLast.'

  it('names the source line an offset is in', () => {
    const line = (word: string) => placeOfOffset(text, text.indexOf(word)).line
    expect(['Title', 'First', 'paragraph', 'one', 'deep', 'two', 'Last'].map(line)).toEqual([0, 1, 2, 4, 5, 6, 9])
  })

  it('goes there and back', () => {
    for (const word of ['Title', 'First', 'paragraph', 'deep', 'two', 'Last']) {
      const offset = text.indexOf(word)
      expect(offsetOfPlace(text, placeOfOffset(text, offset))).toBe(offset)
    }
  })

  it('stays inside the note', () => {
    expect(offsetOfPlace(text, { line: 400, into: 0.5 })).toBe(text.length)
    expect(offsetOfPlace(text, { line: 0, into: -3 })).toBe(0)
    expect(placeOfOffset(text, 9999)).toEqual({ line: 9, into: 1 })
    expect(placeOfOffset('', 0)).toEqual({ line: 0, into: 0 })
  })
})

describe('a place on the page', () => {
  // A heading, a list item (line 2) with a list of two in it, and a paragraph written over three lines.
  const marks = [
    { line: 0, top: 0 }, { line: 1, top: 40, end: true },
    { line: 2, top: 60 },
    { line: 3, top: 80 }, { line: 4, top: 100, end: true },
    { line: 4, top: 100 }, { line: 5, top: 120, end: true },
    { line: 6, top: 140 }, { line: 9, top: 170, end: true },
  ]

  it('is the line that stands there', () => {
    expect(placeAt(marks, 60)).toEqual({ line: 2, into: 0 })
    expect(placeAt(marks, 90)).toEqual({ line: 3, into: 0.5 })
    expect(placeAt(marks, 100)).toEqual({ line: 4, into: 0 })
    expect(placeAt(marks, 155)).toEqual({ line: 7, into: 0.5 })
  })

  it('stands there again', () => {
    for (let px = 0; px <= 170; px += 5) expect(topOfPlace(marks, placeAt(marks, px)!)).toBeCloseTo(px)
  })

  it('is the text below, in the space between two elements', () => {
    expect(placeAt(marks, 55)).toEqual({ line: 2, into: -0.25 })
    expect(placeAt(marks, 139.6)?.line).toBe(6)
  })

  it('is none past what the page shows', () => {
    expect(topOfPlace(marks, { line: 40, into: 0 })).toBeNull()
    expect(placeAt([], 10)).toBeNull()
  })
})
