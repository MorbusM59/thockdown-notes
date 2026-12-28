import { describe, expect, it } from 'vitest'
import { localImagePath, localImageSrc } from './localImages'
import { externalImageSrc, isRemoteImageSrc } from './remoteImages'

describe('local image paths', () => {
  it('reads Windows, UNC, POSIX and file: forms', () => {
    expect(localImagePath('C:\\Users\\a b\\x.jpeg')).toBe('C:\\Users\\a b\\x.jpeg')
    expect(localImagePath('\\\\nas\\photos\\x.png')).toBe('\\\\nas\\photos\\x.png')
    expect(localImagePath('/home/a/x.png')).toBe('/home/a/x.png')
    expect(localImagePath('file:///C:/a%20b/x.png')).toBe('C:/a b/x.png')
    expect(localImagePath('file:///home/a/x.png')).toBe('/home/a/x.png')
  })

  it('leaves web addresses, ids and relative paths alone', () => {
    expect(localImagePath('https://example.com/x.png')).toBeNull()
    expect(localImagePath('&LOGO')).toBeNull()
    expect(localImagePath('pics/x.png')).toBeNull()
  })

  it('addresses the file on the image scheme, the whole path as one segment', () => {
    expect(localImageSrc('C:\\a\\x.png')).toBe('thockdown-image://file/C%3A%5Ca%5Cx.png')
  })
})

describe('an image file on another computer', () => {
  it('is a remote image, however its path is written', () => {
    for (const src of ['\\\\nas\\x.png', '//nas/share/x.png', '/\\nas/x.png', '\\\\?\\UNC\\nas\\x.png', 'file://nas/share/x.png', 'file:////nas/share/x.png']) {
      expect(isRemoteImageSrc(src), src).toBe(true)
      expect(externalImageSrc(src, false), src).toBeNull()
      expect(externalImageSrc(src, true), src).toMatch(/^thockdown-image:/)
    }
  })

  it('one on this computer is always shown, and a web image by its own address', () => {
    for (const src of ['C:\\a\\x.png', '/home/a/x.png', 'file:///C:/x.png']) expect(externalImageSrc(src, false)).toBe(localImageSrc(src))
    expect(externalImageSrc('https://example.com/x.png', false)).toBeNull()
    expect(externalImageSrc('https://example.com/x.png', true)).toBe('https://example.com/x.png')
    expect(externalImageSrc('pics/x.png', true)).toBeNull()
  })
})
