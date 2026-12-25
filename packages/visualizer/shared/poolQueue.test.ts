import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_POOL_FILTER, type ListedSong, type MusicPoolFilter, type MusicPoolQuery } from './audioPlayer'
import type { PlayMode } from './musicPool'
import { setMusicLibraryReads } from './musicLibraryReads'
import { readPoolQueue, subscribePoolQueue } from './poolQueue'
import { publishNowPlaying, readNowPlaying, type NowPlaying } from '../sound/nowPlaying'
import { clearPoolFilter, setPoolFilterQuery } from '../visualizer/poolFilterDraft'

const song = (id: number, title: string, filePath = `/m/${id}.mp3`): ListedSong => ({ id, filePath, due: id, likes: 0, title, artist: '', album: '', durationSec: 60 })
// 1 and 2 are copies of one recording.
const LIBRARY = [song(1, 'X', '/a/x.mp3'), song(2, 'X', '/b/x.mp3'), song(3, 'Blue'), song(4, 'Red')]

let reads: MusicPoolQuery[] = []
let answers: Array<() => void> = []
const answer = async () => {
  for (const each of answers.splice(0)) each()
  await new Promise((resolve) => setTimeout(resolve, 0))
}
const shown = () => readPoolQueue().songs?.map((each) => each.id)
const start = readNowPlaying()

function publishPool(change: { filter?: MusicPoolFilter; playMode?: PlayMode } = {}, rest: Partial<NowPlaying> = {}): void {
  const now = readNowPlaying()
  const pool = now.pool ?? { active: [1], counts: {}, filter: EMPTY_POOL_FILTER, playMode: 'mix' as const, playOrder: 'folder' as const, tags: [] }
  publishNowPlaying({ ...now, ...rest, pool: { ...pool, ...change }, setPoolFilter: (filter) => publishPool({ filter }) })
}

describe('the pool list', () => {
  let stop = () => {}
  beforeEach(async () => {
    reads = []
    answers = []
    setMusicLibraryReads({
      getPlaylist: async () => [],
      getPool: (query) => new Promise((resolve) => {
        reads.push(query)
        answers.push(() => resolve(query.everyCopy ? LIBRARY : LIBRARY.filter((each) => each.title.toLowerCase().includes(query.filter.query))))
      }),
    })
    publishPool({}, { song: { ...LIBRARY[2], setIds: [1] } })
    stop = subscribePoolQueue(() => {})
    await answer()
  })
  afterEach(() => {
    stop()
    clearPoolFilter()
    publishNowPlaying(start)
    setMusicLibraryReads(null)
  })

  it('shows one copy of a recording, and filters it with every letter without reading again', async () => {
    expect(reads).toHaveLength(1)
    expect(shown()).toEqual([1, 3, 4])
    setPoolFilterQuery('b')
    // Only the second copy of X lies in /b, and it stands for the recording.
    setPoolFilterQuery('/b')
    expect(shown()).toEqual([2])
    setPoolFilterQuery('blue')
    expect(shown()).toEqual([3])
    clearPoolFilter()
    expect(shown()).toEqual([1, 3, 4])
    expect(reads).toHaveLength(1)
  })

  it('reads an applied filter from the library, and the whole pool once it is edited', async () => {
    stop()
    publishPool({ filter: { query: 'blue', enabled: true } })
    stop = subscribePoolQueue(() => {})
    await answer()
    expect(reads.at(-1)).toMatchObject({ filter: { query: 'blue' } })
    expect(reads.at(-1)?.everyCopy).toBeUndefined()
    expect(shown()).toEqual([3])
    const before = reads.length
    setPoolFilterQuery('r')
    setPoolFilterQuery('re')
    await answer()
    setPoolFilterQuery('red')
    expect(shown()).toEqual([4])
    expect(reads).toHaveLength(before + 1)
  })

  it('reads once more after a read, however much changed during it', async () => {
    const before = reads.length
    for (let id = 1; id <= 3; id += 1) publishPool({}, { song: { ...LIBRARY[id - 1], setIds: [1] } })
    expect(reads).toHaveLength(before + 1)
    await answer()
    await answer()
    expect(reads).toHaveLength(before + 2)
    expect(shown()).toEqual([1, 3, 4])
  })

  it('reads nothing when the song changes in an order that a song does not move', async () => {
    publishPool({ playMode: 'folder' })
    await answer()
    const before = reads.length
    let told = 0
    const unsubscribe = subscribePoolQueue(() => { told += 1 })
    publishPool({}, { song: { ...LIBRARY[0], setIds: [1] } })
    expect(told).toBe(1)
    expect(reads).toHaveLength(before)
    unsubscribe()
  })
})
