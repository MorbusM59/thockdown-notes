import { describe, expect, it } from 'vitest'
import { DEFAULT_READER_FONT, sanitizeReaderFont } from './readerFont'
import { offsetOfPlace, placeOfOffset, sanitizeReaderPlace } from './readerPlace'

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

  it('names the element an offset is in by its first line', () => {
    const line = (word: string) => placeOfOffset(text, text.indexOf(word)).line
    expect(['Title', 'First', 'paragraph', 'one', 'deep', 'two', 'Last'].map(line)).toEqual([0, 1, 1, 4, 4, 4, 9])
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
