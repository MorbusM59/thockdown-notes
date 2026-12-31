import { beforeEach, describe, expect, it, vi } from 'vitest'

const one = { uri: 'content://tree/one', name: 'One' }
const other = { uri: 'content://tree/other', name: 'Other' }

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, text: string) => { stored.set(key, text) },
})

vi.stubGlobal('__BUILD_MARK__', 'test')

/** The app started anew, its database answering as `answers` says. */
async function start(answers: Record<string, unknown> = {}, restore: () => Promise<number | null> = async () => null) {
  vi.resetModules()
  const notes = { list: async () => [{ id: 'n' }], ...answers }
  const { installNotesDatabase, notesDatabase } = await import('./notesDatabase')
  const backUps: Array<{ folder: string; done: (others: boolean) => void }> = []
  vi.stubGlobal('Worker', class {
    terminate() {}
    onmessage: ((event: { data: unknown }) => void) | null = null
    postMessage(message: { call: number; method: keyof typeof notes; values: unknown[] }) {
      if (!('call' in message)) return
      void Promise.resolve((notes[message.method] as (...values: unknown[]) => unknown)(...message.values)).then((result) => this.onmessage?.({ data: { call: message.call, result } }))
    }
  })
  installNotesDatabase({
    open: async () => new MessageChannel().port1,
    backUp: (folder) => new Promise((done) => { backUps.push({ folder, done }) }),
    restore,
  })
  return { ...await import('./libraryFolder'), notesDatabase, backUps }
}

const kept = () => JSON.parse(stored.get('thockdown:library-folder') ?? '{}') as { changed?: boolean }

describe('the library folder', () => {
  beforeEach(() => { stored.clear() })

  it('knows of a change the app was closed in the middle of', async () => {
    stored.set('thockdown:library-folder', JSON.stringify({ folder: one, backedUpAt: Date.now(), changed: false }))
    const { notesDatabase } = await start({ save: () => new Promise(() => {}) })
    void notesDatabase.save('n', 'text', null)
    expect(kept().changed).toBe(true)
  })

  it('has a backup of its own when it is chosen during one into another', async () => {
    const { takeLibraryFolder, readLibraryFolder, backUps } = await start()
    const first = takeLibraryFolder(one)
    await vi.waitFor(() => expect(backUps).toHaveLength(1))
    const second = takeLibraryFolder(other)
    await new Promise((resolve) => { setTimeout(resolve, 20) })
    backUps[0].done(false)
    await vi.waitFor(() => expect(backUps).toHaveLength(2))
    expect(backUps[1].folder).toBe(other.uri)
    expect(readLibraryFolder()).toMatchObject({ folder: other, backedUpAt: null })
    backUps[1].done(false)
    expect(await Promise.all([first, second])).toEqual([null, null])
    expect(readLibraryFolder()).toMatchObject({ folder: other, changed: false, working: null })
  })

  it('is the one chosen last, with a backup of its own, however fast', async () => {
    const { takeLibraryFolder, readLibraryFolder, backUps } = await start()
    const third = { uri: 'content://tree/third', name: 'Third' }
    const taken = [one, other, third].map((folder) => takeLibraryFolder(folder))
    for (let made = 0; made < 3; made += 1) {
      await vi.waitFor(() => expect(backUps).toHaveLength(made + 1))
      backUps[made].done(false)
    }
    expect(await Promise.all(taken)).toEqual([null, null, null])
    expect(backUps.map(({ folder }) => folder)).toEqual([one.uri, other.uri, third.uri])
    expect(readLibraryFolder().folder).toEqual(third)
  })

  it('has a note written right after its notes came back still to back up', async () => {
    stored.set('thockdown:library-folder', JSON.stringify({ folder: one, backedUpAt: null, changed: true }))
    const { takeLibraryFolder, readLibraryFolder, backUpNow, notesDatabase, backUps } = await start({ list: () => [], create: () => ['n'] }, async () => {
      // One into the folder before, still under way.
      void backUpNow()
      return new Date(2026, 11, 30, 14, 5).getTime()
    })
    const taken = takeLibraryFolder(other)
    await vi.waitFor(() => expect(backUps).toHaveLength(1))
    await new Promise((resolve) => { setTimeout(resolve, 20) })
    await notesDatabase.create(['new'])
    backUps[0].done(false)
    expect(await taken).toMatch(/are back.*30.*05/)
    expect(readLibraryFolder()).toMatchObject({ folder: other, changed: true })
  })

  it('says that a backup failed until one has not, over a restart too', async () => {
    stored.set('thockdown:library-folder', JSON.stringify({ folder: one, backedUpAt: Date.now(), changed: true, failed: true }))
    const { readLibraryFolder, retryBackup, backUps } = await start()
    expect(readLibraryFolder().failed).toBe(true)
    retryBackup()
    expect(backUps).toHaveLength(1)
    expect(readLibraryFolder().failed).toBe(true)
    backUps[0].done(false)
    await vi.waitFor(() => expect(readLibraryFolder().failed).toBe(false))
  })

  it('names a file by whole characters', async () => {
    const { fileNameOf } = await start()
    expect(fileNameOf(`${'a'.repeat(79)}🎉`)).toBe('a'.repeat(79))
    expect(fileNameOf('# a/b: c.')).toBe('a b c')
  })
})
