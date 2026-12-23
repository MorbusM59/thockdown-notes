// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SpellCheckDictionaries } from './spellCheckDictionaries'
import { StateService } from './stateService'

describe('an app file that cannot be read is kept', () => {
  let directory: string
  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'thockdown-json-'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(directory, { recursive: true, force: true })
  })
  const kept = (folder: string) => readdirSync(folder).filter((name) => name.includes('.unreadable-'))

  it.each(['{"menu": {"isDarkMo', '', 'null', '[]'])('the app state: %j', async (damaged) => {
    writeFileSync(path.join(directory, 'app-state.json'), damaged)
    const state = new StateService(directory)
    expect((await state.loadAppState()).selectedNoteId).toBeNull()
    await state.saveAppState({ selectedNoteId: 'a' })
    const [aside, ...more] = kept(directory)
    expect(more).toEqual([])
    expect(readFileSync(path.join(directory, aside), 'utf8')).toBe(damaged)
    expect((await new StateService(directory).loadAppState()).selectedNoteId).toBe('a')
    expect(kept(directory)).toHaveLength(1)
  })

  it('the words added to a dictionary', async () => {
    const words = path.join(directory, 'words')
    mkdirSync(words)
    writeFileSync(path.join(words, 'user.json'), '{"added": ["thock"')
    const dictionaries = new SpellCheckDictionaries(directory)
    expect(await dictionaries.addWords('user', ['clack'])).toBe(true)
    expect(await dictionaries.listWords('user')).toEqual(['clack'])
    expect(readFileSync(path.join(words, kept(words)[0]), 'utf8')).toBe('{"added": ["thock"')
  })

  it('says nothing about a file that is not there', async () => {
    await new StateService(directory).loadAppState()
    expect(console.error).not.toHaveBeenCalled()
  })
})
