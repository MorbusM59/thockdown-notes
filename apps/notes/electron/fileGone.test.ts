// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, promises as fsPromises, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isFileGone, isMountParent } from './fileGone'

describe('isFileGone', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'thockdown-file-gone-'))
    writeFileSync(path.join(root, 'other.txt'), '')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(root, { recursive: true, force: true })
  })

  it('is true for a file missing from a folder that is there, and for one whose folders were moved away', async () => {
    expect(await isFileGone(path.join(root, 'song.mp3'))).toBe(true)
    expect(await isFileGone(path.join(root, 'artist', 'album', 'song.mp3'))).toBe(true)
  })

  it('is false for a file that is there', async () => {
    expect(await isFileGone(path.join(root, 'other.txt'))).toBe(false)
  })

  it('is false under an empty folder, where a drive may be mounted', async () => {
    mkdirSync(path.join(root, 'nas'))
    expect(await isFileGone(path.join(root, 'nas', 'song.mp3'))).toBe(false)
    expect(await isFileGone(path.join(root, 'nas', 'album', 'song.mp3'))).toBe(false)
  })

  it('is false when a drive is missing from the folder drives are mounted in, or the whole path is', async () => {
    expect(await isFileGone('/no-such-drive-here/album/song.mp3')).toBe(false)
    for (const folder of ['/Volumes', '/media', '/media/joe', '/run/media/joe', '/mnt', '/run/user/1000/gvfs', '/']) expect(isMountParent(folder)).toBe(true)
    for (const folder of ['/Volumes/Music', '/media/joe/usb', '/home/joe', '/mnt/music']) expect(isMountParent(folder)).toBe(false)
  })

  it('is false for a song reached through a link whose drive is not there', async () => {
    symlinkSync('/no-such-drive-here/music', path.join(root, 'ext'))
    symlinkSync('/no-such-drive-here/song.mp3', path.join(root, 'song.mp3'))
    expect(await isFileGone(path.join(root, 'ext', 'song.mp3'))).toBe(false)
    expect(await isFileGone(path.join(root, 'ext', 'album', 'song.mp3'))).toBe(false)
    expect(await isFileGone(path.join(root, 'song.mp3'))).toBe(false)
  })

  it('is false when the answer is anything but "no such file"', async () => {
    vi.spyOn(fsPromises, 'stat').mockRejectedValue(Object.assign(new Error('EIO'), { code: 'EIO' }))
    expect(await isFileGone(path.join(root, 'song.mp3'))).toBe(false)
  })
})
