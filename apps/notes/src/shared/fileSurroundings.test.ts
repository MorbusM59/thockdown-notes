import { describe, expect, it } from 'vitest'
import { fileUrl, pathBeside } from './fileSurroundings'

describe('a path beside a note\'s file', () => {
  it('is worked out as the file\'s own system writes paths', () => {
    expect(pathBeside('/home/a/notes/one.md', 'images/plan.png')).toBe('/home/a/notes/images/plan.png')
    expect(pathBeside('C:\\notes\\one.md', '../b/two.md')).toBe('C:\\b\\two.md')
    expect(pathBeside('\\\\server\\share\\notes\\one.md', '../two.md')).toBe('\\\\server\\share\\two.md')
  })

  it('never leaves the drive or the share', () => {
    expect(pathBeside('/one.md', '../two.md')).toBeNull()
    expect(pathBeside('C:\\one.md', '../two.md')).toBeNull()
    expect(pathBeside('\\\\server\\share\\one.md', '../../other/two.md')).toBeNull()
  })

  it('is an address the system opens', () => {
    expect(fileUrl('/home/a/my plan#1.pdf')).toBe('file:///home/a/my%20plan%231.pdf')
    expect(fileUrl('C:\\a b\\c.pdf')).toBe('file:///C:/a%20b/c.pdf')
    expect(fileUrl('\\\\server\\share\\c.pdf')).toBe('file://server/share/c.pdf')
  })
})
