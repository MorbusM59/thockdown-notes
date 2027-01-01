// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { writeFileDurably } from './durableWrite'

describe('writeFileDurably', () => {
  let directory: string
  beforeEach(() => { directory = mkdtempSync(path.join(tmpdir(), 'thockdown-durable-')) })
  afterEach(() => { rmSync(directory, { recursive: true, force: true }) })

  it('creates a file, replaces it, and leaves nothing else behind', async () => {
    const file = path.join(directory, 'a.md')
    await writeFileDurably(file, 'one')
    await writeFileDurably(file, 'two')
    expect(readFileSync(file, 'utf8')).toBe('two')
    expect(readdirSync(directory)).toEqual(['a.md'])
  })

  it.skipIf(process.platform === 'win32')('keeps the replaced file\'s permissions', async () => {
    const file = path.join(directory, 'a.md')
    writeFileSync(file, 'one')
    // 0o666 is wider than the usual umask lets a new file be.
    for (const mode of [0o600, 0o666]) {
      chmodSync(file, mode)
      await writeFileDurably(file, 'two')
      expect(statSync(file).mode & 0o777).toBe(mode)
    }
  })

  it.skipIf(process.platform === 'win32')('replaces the file a symbolic link names, not the link', async () => {
    mkdirSync(path.join(directory, 'real'))
    const file = path.join(directory, 'real', 'a.md')
    const link = path.join(directory, 'link.md')
    writeFileSync(file, 'one')
    symlinkSync(file, link)
    await writeFileDurably(link, 'two')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('two')
  })

  it('writes in place where the name leaves no room for a sibling', async () => {
    const file = path.join(directory, `${'a'.repeat(247)}.md`)
    writeFileSync(file, 'one')
    await writeFileDurably(file, 'two')
    expect(readFileSync(file, 'utf8')).toBe('two')
  })

  it('runs overlapping writes to one file in the order they were asked for', async () => {
    const file = path.join(directory, 'a.md')
    const texts = Array.from({ length: 12 }, (_, index) => String(index).repeat(50_000))
    await Promise.all(texts.map((text) => writeFileDurably(file, text)))
    expect(readFileSync(file, 'utf8')).toBe(texts[11])
    expect(readdirSync(directory)).toEqual(['a.md'])
  })
})
