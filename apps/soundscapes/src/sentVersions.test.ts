import { describe, expect, it } from 'vitest'
import { EMPTY_LIBRARY, hasVersion, noteGroups, scanNotes, shownFolderOf, withFolder, type NoteLibrary } from './noteLibrary'
import type { NoteToWrite } from './notesDatabase'
import { fileNameOf, sendNote, type SendingOutcome } from './sentVersions'
import { folderStandIn } from './testing/folderStandIn'

const picture = (hash: string) => ({ hash, mime: 'image/png', width: 1, height: 1 })
const written = (text: string, pictures: Record<string, string> = {}): NoteToWrite =>
  ({ text, hash: `hash of ${text}`, pictures: new Map(Object.entries(pictures).map(([id, hash]) => [id, picture(hash)])) })

/** The library folder, and the Library's list over it. */
function start() {
  const folder = folderStandIn()
  let library: NoteLibrary = EMPTY_LIBRARY
  const scan = async () => {
    const known = library.folders[0]?.sent
    const found = await scanNotes((folders) => folder.files.list(folder.source, folders), async (document) => (await folder.files.read(folder.source, document)).bytes, known)
    library = withFolder(library, { uri: folder.source, name: 'Library', ...found })
    return library.folders[0]
  }
  return {
    folder,
    scan,
    send: async (id: string, note: NoteToWrite, now = new Date(2026, 11, 31, 14, 5)): Promise<SendingOutcome> => {
      const found = await scan()
      return sendNote({ files: folder.files, source: folder.source, records: found.sent, isThere: hasVersion(found), id, note, now, readPicture: async (hash) => new TextEncoder().encode(hash) })
    },
    listed: async () => {
      await scan()
      return noteGroups(library)[0].notes
    },
  }
}

describe('a note sent to the library', () => {
  it('is one document, whatever it is called later, and opens as last sent', async () => {
    const { send, listed, folder } = start()
    expect(await send('a', written('# Trip plan\none'))).toEqual({ version: 1 })
    const [first] = await listed()
    expect(first).toMatchObject({ title: 'Trip plan', name: 'Trip plan 2026-12-31 14.05.md', folder: 'Trip plan' })
    expect(shownFolderOf(first)).toBe('')
    expect(await send('a', written('# Norway\ntwo'), new Date(2027, 0, 8, 9, 30))).toEqual({ version: 2 })
    const both = await listed()
    expect(both).toHaveLength(1)
    // The same entry, so the reader's place in it is kept.
    expect(both[0]).toMatchObject({ id: first.id, title: 'Norway', document: 'Trip plan/Norway 2027-01-08 09.30.md' })
    expect(folder.textOf('Trip plan/Trip plan 2026-12-31 14.05.md')).toBe('# Trip plan\none')
  })

  it('adds nothing while it is as it was sent, and is sent again once it is not', async () => {
    const { send, folder } = start()
    await send('a', written('one'))
    const before = folder.paths()
    expect(await send('a', written('one'))).toBe('unchanged')
    expect(folder.paths()).toEqual(before)
    await send('a', written('two'))
    expect(await send('a', written('one'))).toEqual({ version: 3 })
  })

  it('has its latest version by count, also after the clock was set back', async () => {
    const { send, listed } = start()
    await send('a', written('one'), new Date(2027, 5, 1))
    await send('a', written('two'), new Date(2026, 5, 1))
    expect((await listed())[0].sent?.text).toBe('hash of two')
  })

  it('has a file for each version sent within a minute, and a folder apart from another note of its name', async () => {
    const { send, listed, folder } = start()
    await send('a', written('Plan\n1'))
    await send('a', written('Plan\n2'))
    await send('b', written('Plan\n3'))
    expect(folder.paths().filter((path) => path.endsWith('.md'))).toEqual(['Plan (1)/Plan 2026-12-31 14.05.md', 'Plan/Plan 2026-12-31 14.05 (2).md', 'Plan/Plan 2026-12-31 14.05.md'])
    expect((await listed()).map(({ sent }) => sent?.text)).toEqual(expect.arrayContaining(['hash of Plan\n2', 'hash of Plan\n3']))
  })

  it('takes its pictures along, each once', async () => {
    const { send, folder } = start()
    await send('a', written('![p](&1) ![q](&LOGO)', { '&1': 'red', '&LOGO': 'blue' }))
    const text = () => folder.paths().filter((path) => path.endsWith('.md')).map(folder.textOf)
    expect(text()).toEqual(['![p](pictures/%261.png) ![q](pictures/%26LOGO.png)'])
    const pictures = () => folder.paths().filter((path) => path.includes('/pictures/')).map((path) => [path.split('/').pop(), folder.textOf(path)])
    expect(pictures()).toEqual([['&1.png', 'red'], ['&LOGO.png', 'blue']])
    // Another picture by that name now, and one that is there already.
    await send('a', written('![p](&1) ![q](&LOGO)!', { '&1': 'green', '&LOGO': 'blue' }))
    expect(pictures()).toEqual([['&1 (2).png', 'green'], ['&1.png', 'red'], ['&LOGO.png', 'blue']])
  })

  it('is there whole or not at all, wherever sending it was cut off, and nothing sent before is touched', async () => {
    for (let cut = 0; cut < 8; cut += 1) {
      for (const earlier of [false, true]) {
        const { send, listed, folder } = start()
        if (earlier) await send('a', written('Plan\none', { '&1': 'red' }))
        const before = new Map(folder.entries)
        folder.allow = cut
        const next = written('Plan\ntwo ![](&1) ![](&2)', { '&1': 'red', '&2': 'blue' })
        const sent = await send('a', next).catch(() => null)
        folder.allow = Infinity
        for (const [path, content] of before) expect(folder.entries.get(path)).toBe(content)
        const now = await listed()
        expect(now.map((entry) => entry.sent?.text), `cut after ${cut}`).toEqual(sent ? [next.hash] : earlier ? ['hash of Plan\none'] : [])
        // Sent again, it is the same document, under one name.
        await send('a', next)
        const again = await listed()
        expect(again).toHaveLength(1)
        expect(again[0].sent?.text).toBe(next.hash)
        // What was cut off is not counted.
        expect(again[0].sent?.number).toBe(earlier ? 2 : 1)
        expect(folder.entries.has(`${again[0].folder}/pictures/&2.png`) || folder.entries.has(`${again[0].folder}/pictures/&2 (2).png`)).toBe(true)
        for (const { file } of again[0].sent?.pictures ?? []) expect(folder.entries.has(`${again[0].folder}/pictures/${file}`)).toBe(true)
      }
    }
  })

  it('leaves the list as plain files when its records are gone, and a file put beside it is a text of its own', async () => {
    const { send, listed, folder } = start()
    await send('a', written('Plan'))
    folder.entries.set('Plan/mine.md', new Uint8Array())
    expect((await listed()).map(({ title }) => title)).toEqual(['Plan', 'mine'])
    for (const path of folder.paths()) if (path.includes('.thockdown')) folder.entries.delete(path)
    expect((await listed()).map(({ title, sent }) => [title, sent])).toEqual([['mine', null], ['Plan 2026-12-31 14.05', null]])
  })
})

describe('the name of a file', () => {
  it('is of whole characters, and one every storage takes', () => {
    expect(fileNameOf(`${'a'.repeat(49)}🎉`)).toBe('a'.repeat(49))
    expect(fileNameOf(`${'a'.repeat(48)} 🎉`)).toBe('a'.repeat(48))
    expect(fileNameOf('# a/b: c.')).toBe('a b c')
    expect(fileNameOf('con')).toBe('_con')
    expect(new TextEncoder().encode(fileNameOf('€'.repeat(80))).length).toBeLessThanOrEqual(200)
  })
})
