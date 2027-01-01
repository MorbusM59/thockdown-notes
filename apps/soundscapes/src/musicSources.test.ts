/**
 * The permissions the library keeps, through the player: which folder or
 * file of the phone's it holds one for, and when each goes back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { readMusicAddNotice } from '@thockdown/visualizer/sound/musicIndexing'
import { withCatalogChange, type MusicCatalog } from './musicLibrary'
import type { NativeMusicPlugin } from './nativeMusic'
import { startMobileMusicPlayer } from './mobileMusicPlayer'

const AT = 'content://com.android.externalstorage.documents'
const MUSIC = `${AT}/tree/primary%3AMusic`
const JAZZ = `${AT}/tree/primary%3AMusic%2FJazz`
const file = (name: string) => `${AT}/document/primary%3AMusic%2FJazz%2F${name}`
const song = (id: number, filePath: string, setIds: number[]) =>
  ({ id, filePath, title: `Song ${id}`, artist: 'A', album: 'B', durationSec: 60, setIds, likes: 0, tagsVersion: 999 })
const sets = [100, 101].map((slot) => ({ slot, name: `Set ${slot}`, icon: null }))

/** The phone: the permissions it keeps, and what the pickers and folders answer. */
class Phone {
  held: string[] = []
  limit = 512
  pick: { uri?: string; files?: Array<{ uri: string; name: string }> } = {}
  stored: MusicCatalog | null = null
  /** Set, a folder is not listed until it is let go. */
  gate: Promise<void> | null = null

  constructor(private readonly library: object) {}

  start() {
    const calls: Record<string, (options: never) => Promise<unknown>> = {
      getLibrary: async () => ({ catalog: JSON.stringify(this.library), rotation: '[]' }),
      getState: async () => ({ channel: true, playing: false }),
      addListener: async () => ({ remove: async () => {} }),
      pickFolder: async () => ({ uri: this.pick.uri, held: [...this.held] }),
      pickFiles: async () => ({ files: this.pick.files ?? [], held: [...this.held] }),
      keepSources: async ({ uris }: { uris: string[] }) => {
        let leftOut = 0
        for (const uri of uris) {
          if (this.held.includes(uri)) continue
          if (this.held.length < this.limit) this.held.push(uri)
          else leftOut += 1
        }
        return { held: [...this.held], leftOut, limit: this.limit }
      },
      releaseFolder: async ({ uri }: { uri: string }) => { this.held = this.held.filter((kept) => kept !== uri) },
      listFolders: async () => {
        await this.gate
        return { folders: [], paths: [], names: [] }
      },
      readSongRanges: async ({ reads }: { reads: unknown[] }) => {
        await this.gate
        return { results: reads.map(() => ({ size: -1 })) }
      },
      setCatalog: async ({ catalog }: { catalog: string }) => { this.stored = JSON.parse(catalog) as MusicCatalog },
      changeCatalog: async ({ change }: { change: string }) => { this.stored = withCatalogChange(this.stored as MusicCatalog, JSON.parse(change)) },
    }
    const native = new Proxy({}, { get: (_, name: string) => (name === 'then' ? undefined : calls[name] ?? (async () => ({}))) }) as NativeMusicPlugin
    return startMobileMusicPlayer(native)
  }
}

/** The page's work so far, all of it promises that wait for no clock. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
const player = () => readNowPlaying()

describe('the permissions of the library', () => {
  let phone: Phone
  const begin = async (library: object, held: string[], limit = 512) => {
    phone = new Phone(library)
    phone.held = held
    phone.limit = limit
    await phone.start()
    await settled()
  }
  beforeEach(() => vi.restoreAllMocks())

  it('go back at start where no set has a use for them', async () => {
    await begin({ sets, songs: [song(1, file('a.mp3'), [100])], folders: [{ uri: MUSIC, setId: 100 }, { uri: file('a.mp3'), setId: 101 }] }, [MUSIC, file('a.mp3'), file('left.mp3')])
    expect(phone.held).toEqual([MUSIC])
    expect(phone.stored?.folders).toEqual([{ uri: MUSIC, setId: 100 }, { uri: MUSIC, setId: 101 }])
  })

  it('stay as they are at start with an empty library, which may be one that could not be read', async () => {
    await begin({}, [MUSIC])
    expect(phone.held).toEqual([MUSIC])
  })

  it('stay with a song whose folder around it is lost, at start and when its other set is deleted', async () => {
    const own = `${JAZZ}/document/primary%3AMusic%2FJazz%2Fa.mp3`
    await begin({ sets, songs: [song(1, file('a.mp3'), [101])], folders: [{ uri: MUSIC, setId: 100 }, { uri: JAZZ, setId: 100 }, { uri: file('a.mp3'), setId: 101 }] }, [JAZZ, file('a.mp3')])
    expect(phone.held).toEqual([JAZZ])
    expect(phone.stored?.songs.map((entry) => entry.filePath)).toEqual([own])
    await begin({ sets, songs: [song(1, own, [100, 101])], folders: [{ uri: MUSIC, setId: 100 }, { uri: JAZZ, setId: 101 }] }, [JAZZ])
    await player().deleteMusicSet(101)
    await settled()
    expect(phone.held).toEqual([JAZZ])
    expect(phone.stored?.songs.map((entry) => entry.filePath)).toEqual([own])
  })

  it('stay at start for a song read through one that was never recorded', async () => {
    const download = `${AT}/tree/primary%3ADownload`
    await begin({ sets, songs: [song(1, `${JAZZ}/document/primary%3AMusic%2FJazz%2Fa.mp3`, [101])], folders: [{ uri: download, setId: 100 }] }, [JAZZ, download])
    expect(phone.held).toEqual([JAZZ, download])
    expect(phone.stored?.folders).toContainEqual({ uri: JAZZ, setId: 101 })
  })

  it('bring back at start a song left on a folder that is gone', async () => {
    await begin({ sets, songs: [song(1, `${MUSIC}/document/primary%3AMusic%2FJazz%2Fa.mp3`, [101])], folders: [{ uri: JAZZ, setId: 101 }] }, [JAZZ])
    expect(phone.stored?.songs.map((entry) => entry.filePath)).toEqual([`${JAZZ}/document/primary%3AMusic%2FJazz%2Fa.mp3`])
  })

  it('make room for a folder around files held, and tell of the limit where there is none', async () => {
    await begin({ sets, songs: [song(1, file('a.mp3'), [100])], folders: [{ uri: file('a.mp3'), setId: 100 }] }, [file('a.mp3')], 1)
    phone.pick = { uri: MUSIC }
    await player().addToMusicSet(101, 'folder')
    expect(phone.held).toEqual([MUSIC])
    expect(readMusicAddNotice()).toBeNull()
    phone.pick = { uri: `${AT}/tree/primary%3ADownload` }
    expect(await player().addToMusicSet(101, 'folder')).toBe(false)
    expect(phone.held).toEqual([MUSIC])
    expect(readMusicAddNotice()).toContain('Folder not added')
  })

  it('are not taken from songs being added when the set they were read through is deleted', async () => {
    await begin({ sets, songs: [song(1, `${MUSIC}/document/primary%3AMusic%2Fx.mp3`, [100])], folders: [{ uri: MUSIC, setId: 100 }] }, [MUSIC])
    let open = () => {}
    phone.gate = new Promise((resolve) => { open = resolve })
    phone.pick = { files: [{ uri: file('a.mp3'), name: 'a.mp3' }] }
    const adding = player().addToMusicSet(101, 'files')
    const folder = player().addToMusicSet(101, 'folder')
    await settled()
    await player().deleteMusicSet(100)
    expect(phone.held).toEqual([MUSIC])
    open()
    await Promise.all([adding, folder])
    await settled()
    expect(phone.held).toEqual([MUSIC])
    expect(phone.stored?.songs.map((entry) => entry.filePath)).toEqual([`${MUSIC}/document/primary%3AMusic%2FJazz%2Fa.mp3`])
  })

  it('are not taken from a folder being read when a folder around it is added, only at its end', async () => {
    await begin({ sets, songs: [], folders: [] }, [])
    let open = () => {}
    phone.gate = new Promise((resolve) => { open = resolve })
    phone.pick = { uri: JAZZ }
    const inner = player().addToMusicSet(100, 'folder')
    await settled()
    phone.pick = { uri: MUSIC }
    const outer = player().addToMusicSet(101, 'folder')
    await settled()
    expect(phone.held).toEqual([JAZZ, MUSIC])
    open()
    await Promise.all([inner, outer])
    await settled()
    expect(phone.held).toEqual([MUSIC])
    expect(phone.stored?.folders.map((folder) => folder.uri)).toEqual([MUSIC, MUSIC])
  })

  it('go back at the end of an add whose set was deleted, and a new set of its number stays empty', async () => {
    await begin({ sets, songs: [song(1, file('z.mp3'), [100])], folders: [{ uri: file('z.mp3'), setId: 100 }] }, [file('z.mp3')])
    let open = () => {}
    phone.gate = new Promise((resolve) => { open = resolve })
    phone.pick = { files: [{ uri: file('a.mp3'), name: 'a.mp3' }] }
    const adding = player().addToMusicSet(101, 'files')
    phone.pick = { uri: JAZZ }
    await settled()
    await player().deleteMusicSet(101)
    expect(await player().createMusicSet()).toBe(101)
    open()
    await adding
    await settled()
    expect(phone.held).toEqual([file('z.mp3')])
    expect(phone.stored?.songs.map((entry) => entry.setIds)).toEqual([[100]])
  })
})
