// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { freeFilePath } from './freeFilePath'

let directory: string
beforeEach(() => { directory = mkdtempSync(path.join(tmpdir(), 'thockdown-free-path-')) })
afterEach(() => { rmSync(directory, { recursive: true, force: true }) })

it('never names a file that is already there', async () => {
  const now = new Date(2026, 0, 2, 14, 5)
  const names: string[] = []
  for (let i = 0; i < 4; i += 1) {
    const free = await freeFilePath(directory, 'My note.md', now)
    names.push(path.basename(free))
    writeFileSync(free, String(i))
  }
  expect(names).toEqual(['My note.md', 'My note (14-05).md', 'My note (14-05) v2.md', 'My note (14-05) v3.md'])
})
