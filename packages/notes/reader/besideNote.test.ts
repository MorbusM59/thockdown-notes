import { describe, expect, it } from 'vitest'
import { besideAddress, namesBeside } from './besideNote'

describe('an address beside a note', () => {
  it('is a relative one, decoded, its place in the file apart', () => {
    expect(besideAddress('images/my%20plan.png')).toEqual({ path: 'images/my plan.png', anchorId: null })
    expect(besideAddress('../b.md#the%20start')).toEqual({ path: '../b.md', anchorId: 'the start' })
    expect(besideAddress('images%5Cplan.png')).toEqual({ path: 'images/plan.png', anchorId: null })
    expect(besideAddress('100%.md')).toEqual({ path: '100%.md', anchorId: null })
  })

  it('is none of the other addresses a note can hold', () => {
    for (const url of ['', undefined, 'https://a.b/c.png', 'mailto:a@b.c', 'C:\\a.png', '/a.png', '\\\\server\\a.png', '//host/a.png', '%2F%2Fhost/a.png', '%5C%5Chost/a.png', '#here', '$NOTE', '&picture', '@note']) {
      expect(besideAddress(url), String(url)).toBeNull()
    }
  })

  it('leads from the note to its names, never out above the top', () => {
    expect(namesBeside(['trips', 'norway'], '../maps/./a.png')).toEqual(['trips', 'maps', 'a.png'])
    expect(namesBeside([], 'a.png')).toEqual(['a.png'])
    expect(namesBeside(['trips'], '../../a.png')).toBeNull()
  })
})
