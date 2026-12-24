// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { zipSync } from 'fflate'
import { loadModule } from 'hunspell-asm/dist/cjs/index.js'
import { describe, expect, it } from 'vitest'
import { dictionaryStem, installedDictionaryId, SpellCheckDictionaries } from './spellCheckDictionaries'

describe('SpellCheckDictionaries', () => {
  it('serves the user dictionary and the four bundled ones', async () => {
    const service = new SpellCheckDictionaries(mkdtempSync(path.join(tmpdir(), 'dicts-')))
    expect((await service.list()).map((entry) => entry.label)).toEqual(['User Dictionary', 'English (US)', 'Spanish', 'French', 'German'])
    expect(await service.read('user')).toEqual({ aff: null, dic: null, added: [], removed: [] })
    for (const id of ['en', 'es', 'fr', 'de']) {
      const files = await service.read(id)
      expect(files?.aff?.length).toBeGreaterThan(0)
      expect(files?.dic?.length).toBeGreaterThan(0)
    }
  })

  it('installs a .dic/.aff pair under a name from its file, renames it, reads it back and removes it', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dicts-'))
    const source = mkdtempSync(path.join(tmpdir(), 'dict-src-'))
    writeFileSync(path.join(source, 'it_IT.aff'), 'SET UTF-8\n')
    writeFileSync(path.join(source, 'it_IT.dic'), '1\nciao\n')
    const service = new SpellCheckDictionaries(root)
    expect(await service.install([path.join(source, 'it_IT.dic')])).toEqual([{ id: 'it_it', label: 'IT IT', icon: null, kind: 'custom' }])
    expect(new TextDecoder().decode((await service.read('it_it'))?.dic ?? undefined)).toBe('1\nciao\n')
    expect(await service.rename('it_it', 'Italiano')).toBe(true)
    expect(await service.rename('it_it', '  ')).toBe(false)
    expect(await service.rename('en', 'English')).toBe(true)
    const fresh = new SpellCheckDictionaries(root)
    expect((await fresh.list()).find((entry) => entry.id === 'it_it')?.label).toBe('Italiano')
    expect((await fresh.list()).find((entry) => entry.id === 'en')?.label).toBe('English')
    expect(await service.reset('it_it')).toBe(true)
    expect((await service.list()).map((entry) => entry.id)).not.toContain('it_it')
  })

  it('serves a pair in another encoding so that Hunspell knows its words', async () => {
    const source = mkdtempSync(path.join(tmpdir(), 'dict-src-'))
    // Two flags outside ASCII, whose first byte is the same in UTF-8.
    writeFileSync(path.join(source, 'fr.aff'), Buffer.from('SET ISO8859-1\nTRY e\u00e9\nSFX \u00e9 Y 1\nSFX \u00e9 0 s .\nSFX \u00e8 Y 1\nSFX \u00e8 0 x .\n', 'latin1'))
    writeFileSync(path.join(source, 'fr.dic'), Buffer.from('2\ncaf\u00e9/\u00e9\nna\u00efve/\u00e8\n', 'latin1'))
    const service = new SpellCheckDictionaries(mkdtempSync(path.join(tmpdir(), 'dicts-')))
    const [{ id }] = await service.install([path.join(source, 'fr.dic')])
    expect(await service.listWords(id)).toEqual(['caf\u00e9', 'na\u00efve'])

    const files = (await service.read(id))!
    const factory = await loadModule()
    const hunspell = factory.create(factory.mountBuffer(files.aff!, 'fr.aff'), factory.mountBuffer(files.dic!, 'fr.dic'))
    const known = ['caf\u00e9', 'caf\u00e9s', 'na\u00efvex', 'caf\u00e9x', 'na\u00efves'].filter((word) => hunspell.spell(word))
    expect(known).toEqual(['caf\u00e9', 'caf\u00e9s', 'na\u00efvex'])
    expect(hunspell.suggest('cafe')).toEqual(['caf\u00e9'])
  })

  it.each([
    ['with a byte order mark before its SET line', '\ufeffSET UTF-8\n', '\ufeff'],
    ['without a SET line', '', ''],
  ])('knows the words of a UTF-8 pair %s', async (_, start, mark) => {
    const source = mkdtempSync(path.join(tmpdir(), 'dict-src-'))
    writeFileSync(path.join(source, 'fr.aff'), `${start}TRY e\u00e9\nSFX A Y 1\nSFX A 0 s .\n`)
    writeFileSync(path.join(source, 'fr.dic'), `${mark}2\ncaf\u00e9/A\nna\u00efve\n`)
    const service = new SpellCheckDictionaries(mkdtempSync(path.join(tmpdir(), 'dicts-')))
    const [{ id }] = await service.install([path.join(source, 'fr.dic')])
    expect(await service.listWords(id)).toEqual(['caf\u00e9', 'na\u00efve'])
    const files = (await service.read(id))!
    const factory = await loadModule()
    const hunspell = factory.create(factory.mountBuffer(files.aff!, 'fr.aff'), factory.mountBuffer(files.dic!, 'fr.dic'))
    expect(['caf\u00e9s', 'na\u00efve', 'CAF\u00c9', 'na\u00efves'].filter((word) => hunspell.spell(word))).toEqual(['caf\u00e9s', 'na\u00efve', 'CAF\u00c9'])
    expect(hunspell.suggest('cafe')).toEqual(['caf\u00e9'])
  })

  it('takes a pair picked together whatever its folder, and names index files after their folder', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dicts-'))
    const downloads = mkdtempSync(path.join(tmpdir(), 'dict-src-'))
    const folder = path.join(downloads, 'pl')
    mkdirSync(folder)
    writeFileSync(path.join(folder, 'index.aff'), '')
    writeFileSync(path.join(folder, 'index.dic'), '1\nkot\n')
    const service = new SpellCheckDictionaries(root)
    const installed = await service.install([path.join(folder, 'index.aff'), path.join(folder, 'index.dic')])
    expect(installed).toEqual([{ id: 'pl', label: 'PL', icon: null, kind: 'custom' }])
    // The same again does not overwrite the first.
    expect((await service.install([path.join(folder, 'index.dic')]))[0].id).toBe('pl-2')
  })

  it('installs the pairs inside an .oxt, naming a lone pair after the archive', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dicts-'))
    const source = mkdtempSync(path.join(tmpdir(), 'dict-src-'))
    const encode = (text: string) => new TextEncoder().encode(text)
    writeFileSync(path.join(source, 'dict-pl.oxt'), zipSync({
      'META-INF/manifest.xml': encode('<x/>'),
      'pl_PL.aff': encode('SET UTF-8\n'),
      'pl_PL.dic': encode('1\nkot\n'),
    }))
    writeFileSync(path.join(source, 'many.zip'), zipSync({
      'dictionaries/pt-BR/index.aff': encode(''), 'dictionaries/pt-BR/index.dic': encode('1\na\n'),
      'dictionaries/nl/index.aff': encode(''), 'dictionaries/nl/index.dic': encode('1\nb\n'),
      'dictionaries/half/index.dic': encode('1\nc\n'),
    }))
    const service = new SpellCheckDictionaries(root)
    expect(await service.install([path.join(source, 'dict-pl.oxt')])).toEqual([{ id: 'dict-pl', label: 'DICT-PL', icon: null, kind: 'custom' }])
    expect((await service.install([path.join(source, 'many.zip')])).map((entry) => entry.label).sort()).toEqual(['NL', 'PT-BR'])
  })

  it('refuses a .dic without its .aff, removing a bundled one, and any id that is a path', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dicts-'))
    const source = mkdtempSync(path.join(tmpdir(), 'dict-src-'))
    writeFileSync(path.join(source, 'lonely.dic'), '1\nx\n')
    const service = new SpellCheckDictionaries(root)
    expect(await service.install([path.join(source, 'lonely.dic')])).toEqual([])
    expect(await service.read('../escape')).toBeNull()
    expect(await service.reset('../escape')).toBe(false)
    expect(await service.addWords('../escape', ['x'])).toBe(false)
    expect(await service.rename('../escape', 'x')).toBe(false)
    expect(installedDictionaryId('a/b')).toBe('a_b')
    expect(dictionaryStem('/x/dictionaries/en-GB/index.dic')).toBe('en-GB')
  })

  it('adds and removes words, and resets each kind its own way', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'dicts-'))
    const service = new SpellCheckDictionaries(root)
    expect(await service.addWords('user', ['Thockdown', 'two words', 'Thockdown', ''])).toBe(true)
    expect(await new SpellCheckDictionaries(root).listWords('user')).toEqual(['Thockdown'])
    expect(await service.removeWords('user', ['Thockdown'])).toBe(true)
    expect(await service.read('user')).toEqual({ aff: null, dic: null, added: [], removed: [] })

    // A bundled dictionary's removals are remembered, and a reset brings them back.
    const english = await service.listWords('en')
    expect(english).toContain('walk')
    await service.removeWords('en', ['walk'])
    await service.addWords('en', ['Thockdown'])
    await service.rename('en', 'Mine')
    await service.setIcon('en', 'fa-star')
    const edited = await service.listWords('en')
    expect(edited).not.toContain('walk')
    expect(edited).toContain('Thockdown')
    expect((await service.read('en'))?.removed).toEqual(['walk'])
    await service.reset('en')
    expect((await service.list())[1]).toEqual({ id: 'en', label: 'English (US)', icon: null, kind: 'bundled' })
    expect((await service.listWords('en')).length).toBe(english.length)

    // A created one starts empty, is named like a preset copy, and is deleted by a reset.
    const created = await service.create()
    expect(created).toEqual({ id: 'dictionary', label: 'Dictionary A', icon: null, kind: 'custom' })
    expect((await service.create())?.label).toBe('Dictionary B')
    await service.addWords('dictionary', ['kot'])
    expect(await service.listWords('dictionary')).toEqual(['kot'])
    expect(await service.reset('dictionary')).toBe(true)
    expect((await service.list()).map((entry) => entry.id)).not.toContain('dictionary')
    expect(await service.read('dictionary')).toBeNull()

    // Emptying the user dictionary keeps it.
    await service.addWords('user', ['a'])
    expect(await service.reset('user')).toBe(true)
    expect(await service.listWords('user')).toEqual([])
    expect((await service.list())[0].id).toBe('user')
  })
})

it('lists the words of a dictionary in the encoding its .aff names', async () => {
  const picked = mkdtempSync(path.join(tmpdir(), 'dicts-picked-'))
  writeFileSync(path.join(picked, 'latin.aff'), '# \u00e9\r\nSET ISO8859-1\r\n', 'latin1')
  writeFileSync(path.join(picked, 'latin.dic'), '2\ncaf\u00e9/S\nna\u00efve\n', 'latin1')
  const service = new SpellCheckDictionaries(mkdtempSync(path.join(tmpdir(), 'dicts-')))
  const [{ id }] = await service.install([path.join(picked, 'latin.dic')])
  expect(await service.listWords(id)).toEqual(['café', 'naïve'])
})
