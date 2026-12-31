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
async function start(answers: Record<string, unknown> = {}) {
  vi.resetModules()
  const notes = { list: async () => [{ id: 'n' }], ...answers }
  const { installNotesDatabase, notesDatabase } = await import('./notesDatabase')
  const backUps: Array<{ folder: string; done: (others: boolean) => void }> = []
  vi.stubGlobal('Worker', class {
    onmessage: ((event: { data: unknown }) => void) | null = null
    postMessage(message: { call: number; method: keyof typeof notes; values: unknown[] }) {
      if (!('call' in message)) return
      void Promise.resolve((notes[message.method] as (...values: unknown[]) => unknown)(...message.values)).then((result) => this.onmessage?.({ data: { call: message.call, result } }))
    }
  })
  installNotesDatabase({
    open: async () => new MessageChannel().port1,
    backUp: (folder) => new Promise((done) => { backUps.push({ folder, done }) }),
    restore: async () => false,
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

  it('names a file by whole characters', async () => {
    const { fileNameOf } = await start()
    expect(fileNameOf(`${'a'.repeat(79)}🎉`)).toBe('a'.repeat(79))
    expect(fileNameOf('# a/b: c.')).toBe('a b c')
  })
})
