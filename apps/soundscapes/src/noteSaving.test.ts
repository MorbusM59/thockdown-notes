import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoteFiles, StoredDraft } from './noteFiles'
import { DRAFT_AFTER_MS, draftedFile, openDraft, openFile, SAVE_AFTER_MS, type KeeperOptions, type NoteAddress } from './noteSaving'

const address: NoteAddress = { id: 'n1', source: 'tree', document: 'a.md', name: 'a.md', folder: '' }
const encode = (text: string) => new TextEncoder().encode(text)
const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)

/** One file and the app's storage, as Android keeps them. */
function phone(content: string) {
  const disk = { file: encode(content) as Uint8Array, drafts: new Map<string, StoredDraft>(), others: [] as string[], writes: 0, failWrites: false, failures: 0, cutAfter: null as number | null, killed: false }
  const version = () => decode(disk.file)
  const files: Pick<NoteFiles, 'read' | 'write' | 'keepDraft' | 'drafts' | 'dropDraft'> = {
    read: async () => ({ bytes: disk.file, version: version() }),
    write: async (_source, _document, bytes, expected, { key, record }) => {
      if (disk.failWrites) throw new Error('refused')
      if (expected !== version()) return { found: { bytes: disk.file, version: version() } }
      disk.writes += 1
      if (disk.cutAfter !== null) {
        disk.file = bytes.slice(0, disk.cutAfter)
        disk.cutAfter = null
        throw new Error('the disk is full')
      }
      disk.file = bytes
      const draft = disk.drafts.get(key)
      if (draft) disk.drafts.set(key, { ...draft, record })
      if (disk.killed) return new Promise(() => {})
      return { version: version() }
    },
    keepDraft: async (key, record, base) => {
      const known = base ?? disk.drafts.get(key)?.base
      if (!known) throw new Error('a draft without a base')
      disk.drafts.set(key, { key, record, base: known })
    },
    drafts: async () => [...disk.drafts.values()],
    dropDraft: async (key) => { disk.drafts.delete(key) },
  }
  const options: KeeperOptions = {
    files: files as NoteFiles,
    keepOther: async (_address, bytes) => { disk.others.push(decode(bytes)) },
    onFailure: () => { disk.failures += 1 },
  }
  return { disk, files, options, holds: () => decode(disk.file) }
}

async function open(on: ReturnType<typeof phone>) {
  let text = ''
  const read = () => text
  const file = await on.files.read('tree', 'a.md')
  const draft = on.disk.drafts.get('n1')
  const opened = (draft ? await openDraft(address, draft, file, read, on.options) : null) ?? openFile(address, file, read, on.options)
  text = opened.text
  return { keeper: opened.keeper, text: read, type: (next: string) => { text = next; opened.keeper.changed() } }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('saving a note', () => {
  it('keeps a draft first and writes the file once typing rests', async () => {
    const on = phone('one\n🎉 two\r\n')
    const note = await open(on)
    note.type('one!\n two\n')
    await vi.advanceTimersByTimeAsync(DRAFT_AFTER_MS)
    expect(on.disk.drafts.size).toBe(1)
    expect(on.disk.writes).toBe(0)
    note.type('one!!\n two\n')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS - 1)
    expect(on.disk.writes).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(on.holds()).toBe('one!!\n🎉 two\r\n')
    expect(note.keeper.isUnsaved()).toBe(false)
  })

  it('asks for the draft and the write before it returns', async () => {
    const on = phone('a')
    const note = await open(on)
    note.type('ab')
    void note.keeper.save()
    expect([on.disk.drafts.size, on.disk.writes]).toEqual([1, 1])
  })

  it('goes back to the very bytes of the file when the edits are taken back', async () => {
    const on = phone('\t日本\r\nb\n')
    const note = await open(on)
    const before = note.text()
    note.type(`${before}x`)
    await note.keeper.save()
    note.type(before)
    await note.keeper.save()
    expect(on.holds()).toBe('\t日本\r\nb\n')
  })

  it('writes what was typed during a write', async () => {
    const on = phone('a')
    const note = await open(on)
    note.type('ab')
    const first = note.keeper.save()
    note.type('abc')
    await first
    expect(note.keeper.isUnsaved()).toBe(true)
    await note.keeper.finish(note.text())
    expect(on.holds()).toBe('abc')
    expect(on.disk.drafts.size).toBe(0)
  })

  it('keeps another program\'s version, once, and the note its text', async () => {
    const on = phone('a\nb')
    const note = await open(on)
    note.type('a!\nb')
    on.disk.file = encode('a\nb by another')
    await note.keeper.save()
    expect(on.holds()).toBe('a!\nb')
    expect(on.disk.others).toEqual(['a\nb by another'])
    note.type('a!!\nb')
    await note.keeper.save()
    expect(on.disk.others).toHaveLength(1)
  })

  it('says once that it cannot save, keeps the draft, and saves when it can', async () => {
    const on = phone('a')
    const note = await open(on)
    on.disk.failWrites = true
    note.type('ab')
    await note.keeper.save()
    note.type('abc')
    await note.keeper.save()
    expect(on.disk.failures).toBe(1)
    await note.keeper.finish('abc')
    expect(on.disk.drafts.size).toBe(1)
    on.disk.failWrites = false
    const again = await open(on)
    expect(again.text()).toBe('abc')
    await again.keeper.finish(again.text())
    expect(on.holds()).toBe('abc')
    expect(on.disk.others).toEqual([])
    expect(on.disk.drafts.size).toBe(0)
  })

  it('finishes a write that was cut off, however far it got', async () => {
    for (const cutAfter of [0, 2, 5]) {
      const on = phone('🎉 one\ntwo')
      const note = await open(on)
      note.type(' one more\ntwo')
      on.disk.cutAfter = cutAfter
      await note.keeper.save()
      const after = await open(on)
      expect(after.text()).toBe(' one more\ntwo')
      await after.keeper.finish(after.text())
      expect(on.holds()).toBe('🎉 one more\ntwo')
      expect(on.disk.others).toEqual([])
    }
  })

  it('tells a cut write from the next one too', async () => {
    const on = phone('one\ntwo')
    const note = await open(on)
    note.type('one more\ntwo')
    on.disk.cutAfter = 5
    await note.keeper.save()
    note.type('one more!\ntwo')
    await note.keeper.save()
    expect(on.holds()).toBe('one more!\ntwo')
    expect(on.disk.others).toEqual([])
  })

  it('takes up a draft, and keeps what another program wrote meanwhile once', async () => {
    const on = phone('a')
    const note = await open(on)
    note.type('ab')
    await vi.advanceTimersByTimeAsync(DRAFT_AFTER_MS)
    on.disk.file = encode('another')
    on.disk.failWrites = true
    for (let start = 0; start < 2; start += 1) expect((await open(on)).text()).toBe('ab')
    expect(on.disk.others).toEqual(['another'])
    on.disk.failWrites = false
    const last = await open(on)
    await last.keeper.finish(last.text())
    expect(on.holds()).toBe('ab')
    expect(on.disk.others).toEqual(['another'])
  })

  it('is done with a write the app did not live to hear of', async () => {
    const on = phone('a')
    const note = await open(on)
    note.type('ab')
    on.disk.killed = true
    void note.keeper.save()
    await vi.advanceTimersByTimeAsync(0)
    on.disk.killed = false
    on.disk.file = encode('ab, and more by another')
    expect((await open(on)).text()).toBe('ab, and more by another')
    expect(on.disk.others).toEqual([])
  })

  it('has the edited file ready for when the file is gone', async () => {
    const on = phone('🎉\na')
    const note = await open(on)
    note.type(note.text().replace('a', 'ab'))
    on.disk.failWrites = true
    await note.keeper.finish(note.text())
    const [draft] = await on.files.drafts()
    expect(decode(draftedFile(draft)?.bytes ?? new Uint8Array())).toBe('🎉\nab')
  })

  it('has nothing to take up from a draft whose text is in the file', async () => {
    const on = phone('a')
    const note = await open(on)
    note.type('ab')
    await note.keeper.save()
    expect(on.disk.drafts.size).toBe(1)
    on.disk.file = encode('later, by another')
    expect((await open(on)).text()).toBe('later, by another')
    expect(on.disk.drafts.size).toBe(0)
    expect(on.disk.others).toEqual([])
  })
})

describe('a note whose file is renamed', () => {
  it('is saved first, holds its writes meanwhile, and goes on under the new address', async () => {
    const on = phone('one')
    const written: Array<string | null> = []
    const write = on.files.write
    on.files.write = (source, document, ...rest) => {
      written.push(document)
      return write(source, document, ...rest)
    }
    const note = await open(on)
    note.type('two')
    let renamed = () => {}
    const move = note.keeper.move(async () => {
      expect(on.holds()).toBe('two')
      await new Promise<void>((resolve) => { renamed = resolve })
      return { ...address, document: 'b.md', name: 'b.md' }
    })
    await vi.advanceTimersByTimeAsync(0)
    note.type('three')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(written).toEqual(['a.md'])
    renamed()
    await move
    await vi.advanceTimersByTimeAsync(0)
    expect(written).toEqual(['a.md', 'b.md'])
    expect(on.holds()).toBe('three')
    expect(JSON.parse(on.disk.drafts.get('n1')!.record).address.document).toBe('b.md')
  })

  it('is over only after the rename when it is left meanwhile, with no draft and no failure', async () => {
    const on = phone('one')
    const drop = on.files.dropDraft
    const dropped: string[] = []
    on.files.dropDraft = async (key) => {
      dropped.push(JSON.parse(on.disk.drafts.get(key)!.record).address.document)
      return drop(key)
    }
    const note = await open(on)
    note.type('two')
    const move = note.keeper.move(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      return { ...address, document: 'b.md', name: 'b.md' }
    })
    const left = note.keeper.finish('two')
    await vi.advanceTimersByTimeAsync(200)
    await Promise.all([move, left])
    expect(dropped).toEqual(['b.md'])
    expect(on.disk.drafts.size).toBe(0)
    expect(on.disk.failures).toBe(0)
  })

  it('keeps its address when the rename is refused', async () => {
    const on = phone('one')
    const note = await open(on)
    await expect(note.keeper.move(() => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
    note.type('two')
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS)
    expect(on.holds()).toBe('two')
    expect(note.keeper.address.document).toBe('a.md')
  })
})
