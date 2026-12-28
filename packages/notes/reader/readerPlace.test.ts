import { describe, expect, it } from 'vitest'
import { DEFAULT_READER_FONT, sanitizeReaderFont } from './readerFont'
import { sanitizeReaderPlace } from './readerPlace'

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
