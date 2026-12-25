// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService } from './databaseService'
import { EMPTY_POOL_FILTER, FACTORY_MUSIC_SETS, type IndexedMusicFile, type PlaylistSlot } from '@thockdown/visualizer/shared/audioPlayer'
import type { PoolTag } from '@thockdown/visualizer/shared/songTags'

/** Adds `files` and returns the set's songs. */
function addSongs(db: DatabaseService, slot: PlaylistSlot, files: IndexedMusicFile[]) {
  db.addMusicSongs(slot, files)
  return db.getMusicPlaylist(slot)
}

const indexedFile = (filePath: string) => ({ filePath, title: '', artist: '', album: '', durationSec: 0 })

describe('DatabaseService music sets', () => {
  let dataRoot: string
  let db: DatabaseService


  beforeEach(() => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-music-test-'))
  })

  afterEach(() => {
    db?.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('keeps Thockdown Tags per song, across a restart, and narrows the pool by them', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = FACTORY_MUSIC_SETS[0].slot
    const [a, b, c] = addSongs(db, slot, ['/m/a.mp3', '/m/b.mp3', '/m/c.mp3'].map(indexedFile)).sort((x, y) => x.id - y.id)
    db.setMusicSongTags(a.id, ['Calm', 'calm', ' Night '])
    expect(db.setMusicSongTags(b.id, ['Calm'])).toEqual([[a.id, ['Calm', 'Night']], [b.id, ['Calm']]])
    const pool = (names: string[]) => db.getMusicPool({ slots: [slot], filter: EMPTY_POOL_FILTER, tags: names.map((name) => ({ kind: 'soundkeeper' as const, name })) }).map((song) => song.id).sort()
    expect(pool([])).toEqual([a.id, b.id, c.id])
    expect(pool(['calm'])).toEqual([a.id, b.id])
    expect(pool(['Calm', 'Night'])).toEqual([a.id])
    expect(db.getMusicSongById(a.id)?.customTags).toEqual(['Calm', 'Night'])
    expect(db.getMusicSongById(c.id)).not.toHaveProperty('customTags')
    db.close()
    db = new DatabaseService(dataRoot)
    await db.initialize()
    expect(db.getMusicSongTags()).toEqual([[a.id, ['Calm', 'Night']], [b.id, ['Calm']]])
    expect(db.setMusicSongTags(b.id, [])).toEqual([[a.id, ['Calm', 'Night']]])
  })

  it("keeps the file's own tags, re-reads them for older rows, and narrows the pool by kind", async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = FACTORY_MUSIC_SETS[0].slot
    const [a, b] = addSongs(db, slot, [
      { ...indexedFile('/m/a.mp3'), embeddedTags: { genre: ['Jazz', 'jazz'], mood: ['Calm'] } },
      indexedFile('/m/b.mp3'),
    ]).sort((x, y) => x.id - y.id)
    expect(db.getMusicSongById(a.id)?.embeddedTags).toEqual({ genre: ['Jazz'], mood: ['Calm'] })
    expect(db.getMusicSongById(b.id)).not.toHaveProperty('embeddedTags')
    db.storeReadTags([{ ...indexedFile('/m/b.mp3'), embeddedTags: { genre: ['Rock'] } }])
    expect(db.getMusicSongById(b.id)?.embeddedTags).toEqual({ genre: ['Rock'] })
    const pool = (tags: PoolTag[]) => db.getMusicPool({ slots: [slot], filter: EMPTY_POOL_FILTER, tags }).map((song) => song.id).sort()
    expect(pool([{ kind: 'genre', name: 'jazz' }])).toEqual([a.id])
    // A kind is its own: the mood Calm is not the genre Calm, nor a Thockdown Tag.
    expect(pool([{ kind: 'genre', name: 'Calm' }])).toEqual([])
    expect(pool([{ kind: 'soundkeeper', name: 'Calm' }])).toEqual([])
    expect(pool([{ kind: 'mood', name: 'Calm' }])).toEqual([a.id])
    db.close()
    db = new DatabaseService(dataRoot)
    await db.initialize()
    expect(db.getMusicSongById(a.id)?.embeddedTags).toEqual({ genre: ['Jazz'], mood: ['Calm'] })
  })

  it('purges a song only when its file is gone', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = FACTORY_MUSIC_SETS[0].slot
    const there = path.join(dataRoot, 'there.mp3')
    writeFileSync(there, '')
    const [kept, gone] = addSongs(db, slot, [there, path.join(dataRoot, 'gone.mp3')].map(indexedFile)).sort((x, y) => x.id - y.id)
    expect(await db.purgeMissingMusicSong(kept.id)).toBe(false)
    expect(await db.purgeMissingMusicSong(gone.id)).toBe(true)
    expect(db.getMusicSongById(kept.id)).not.toBeNull()
    expect(db.getMusicSongById(gone.id)).toBeNull()
  })

  it('keeps a song that is only out of reach: a drive that is unplugged, or its empty mount point', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = FACTORY_MUSIC_SETS[0].slot
    const mountPoint = path.join(dataRoot, 'mounted')
    mkdirSync(mountPoint)
    const songs = addSongs(db, slot, ['/no-such-drive-here/album/a.mp3', path.join(mountPoint, 'b.mp3')].map(indexedFile))
    expect(songs).toHaveLength(2)
    for (const song of songs) {
      expect(await db.purgeMissingMusicSong(song.id)).toBe(false)
      expect(db.getMusicSongById(song.id)).not.toBeNull()
    }
  })

  it('keeps the tags it has when a song file cannot be read, and reads it again next time', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = FACTORY_MUSIC_SETS[0].slot
    const [known, locked] = addSongs(db, slot, [
      { ...indexedFile('/m/known.mp3'), title: 'Known' },
      { ...indexedFile('/m/locked.mp3'), unread: true },
    ]).sort((x, y) => x.id - y.id)
    expect(db.songsWithUnreadTags()).toEqual(['/m/locked.mp3'])
    db.storeReadTags([{ ...indexedFile('/m/known.mp3'), unread: true }, { ...indexedFile('/m/locked.mp3'), title: 'Locked' }])
    expect(db.getMusicSongById(known.id)?.title).toBe('Known')
    expect(db.getMusicSongById(locked.id)?.title).toBe('Locked')
    expect(db.songsWithUnreadTags()).toEqual([])
  })

  it('puts a new set last after one before it was deleted', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const first = db.createMusicSet()[5]
    const second = db.createMusicSet()[6]
    db.deleteMusicSet(first.slot)
    expect(db.createMusicSet().slice(-2)[0].slot).toBe(second.slot)
    const position = (db as unknown as { requireDb(): import('better-sqlite3').Database }).requireDb()
      .prepare('SELECT COUNT(DISTINCT position) AS distinctPositions, COUNT(*) AS sets FROM music_sets').get() as { distinctPositions: number; sets: number }
    expect(position.distinctPositions).toBe(position.sets)
  })

  it('narrows the pool to a library choice that fits the play order', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = FACTORY_MUSIC_SETS[0].slot
    const file = (filePath: string, artist: string, album: string) => ({ filePath, title: filePath, artist, album, durationSec: 0 })
    const [a, b, c] = addSongs(db, slot, [
      file('/m/one/a.mp3', 'Ann', 'First'),
      file('/m/one/deep/b.mp3', 'Ann', 'Second'),
      file('/m/two/c.mp3', 'Bob', 'First'),
    ]).sort((x, y) => x.id - y.id)
    const pool = (choice: unknown, mode: 'artist' | 'folder' = 'artist') => db.getMusicPool({ slots: [slot], filter: EMPTY_POOL_FILTER, mode, choice: choice as never }).map((song) => song.id).sort()
    expect(pool(['artist', 'Ann'])).toEqual([a.id, b.id])
    expect(pool(['artist', 'Ann', 'Second'])).toEqual([b.id])
    expect(pool(['folder', 'm/one'], 'folder')).toEqual([a.id, b.id])
    expect(pool(['folder', 'm/on'], 'folder')).toEqual([])
    // A choice the play order cannot draw does not narrow, nor does a malformed one.
    expect(pool(['folder', 'm/one'], 'artist')).toEqual([a.id, b.id, c.id])
    expect(pool(['artist'])).toEqual([a.id, b.id, c.id])
  })

  it('creates the factory sets and appends user-created sets', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()

    expect(db.getMusicSets()).toEqual(FACTORY_MUSIC_SETS)
    const sets = db.createMusicSet()
    expect(sets).toHaveLength(6)
    expect(sets[5].name).toBe('Set A')
    expect(sets[5].slot).toBeGreaterThan(6)
  })

  it('moves a set onto another row and preserves the intervening order', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const initial = db.getMusicSets()
    const userSet = db.createMusicSet()[5]

    expect(db.moveMusicSet(userSet.slot, initial[1].slot).map((set) => set.slot))
      .toEqual([initial[0].slot, userSet.slot, ...initial.slice(1).map((set) => set.slot)])
    expect(db.moveMusicSet(initial[1].slot, userSet.slot).map((set) => set.slot))
      .toEqual([initial[0].slot, initial[1].slot, userSet.slot, ...initial.slice(2).map((set) => set.slot)])
  })

  it('requires unique set names', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const first = db.createMusicSet()[5]
    const second = db.createMusicSet()[6]

    expect(() => db.renameMusicSet(second.slot, first.name)).toThrow('A set with that name already exists.')

  })

  it('stores a picked icon per set, refuses a malformed one and restores the default', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const factory = db.getMusicSets()[0]
    expect(db.setMusicSetIcon(factory.slot, 'fa-guitar')[0].icon).toBe('fa-guitar')
    expect(db.setMusicSetIcon(factory.slot, 'fa-solid fa-x" onerror')[0].icon).toBe('fa-guitar')
    expect(db.setMusicSetIcon(factory.slot, null)[0].icon).toBeNull()
  })

  it('allows one song to belong to multiple sets without duplicate pool rows', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const factorySet = db.getMusicSets()[0]
    const userSet = db.createMusicSet()[5]

    db.addMusicSongs(factorySet.slot, [indexedFile('/music/shared.mp3'), indexedFile('/music/factory.mp3')])
    const sharedInFactory = db.getMusicPlaylist(factorySet.slot).find((song) => song.filePath.endsWith('shared.mp3'))!
    const userSongs = addSongs(db, userSet.slot, [
      indexedFile('/music/shared.mp3'),
      indexedFile('/music/user.mp3'),
    ])
    const sharedInUserSet = userSongs.find((song) => song.filePath.endsWith('shared.mp3'))!

    expect(sharedInUserSet.id).toBe(sharedInFactory.id)
    expect(db.getMusicSongById(sharedInUserSet.id)?.setIds).toEqual(expect.arrayContaining([factorySet.slot, userSet.slot]))
    expect(db.getMusicPlaylistCounts()).toMatchObject({
      [factorySet.slot]: 2,
      [userSet.slot]: 2,
    })

    const pool = db.getMusicPool({ slots: [factorySet.slot, userSet.slot], filter: EMPTY_POOL_FILTER })
    expect(pool.map((song) => song.filePath)).toHaveLength(3)
    expect(new Set(pool.map((song) => song.id)).size).toBe(3)
  })

  it('preserves shared songs when a set is cleared and purges them only after the last membership is removed', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const factorySet = db.getMusicSets()[0]
    const userSet = db.createMusicSet()[5]

    db.addMusicSongs(factorySet.slot, [indexedFile('/music/shared.mp3')])
    db.addMusicSongs(userSet.slot, [indexedFile('/music/shared.mp3'), indexedFile('/music/user-only.mp3')])
    const sharedSongId = db.getMusicPlaylist(factorySet.slot)[0].id
    const userOnlySongId = db.getMusicPlaylist(userSet.slot).find((song) => song.filePath.endsWith('user-only.mp3'))!.id

    db.clearMusicPlaylist(factorySet.slot)
    expect(db.getMusicSongById(sharedSongId)?.setIds).toEqual([userSet.slot])
    expect(db.getMusicPlaylistCounts()[factorySet.slot]).toBe(0)

    db.deleteMusicSet(userSet.slot)
    expect(db.getMusicSongById(sharedSongId)).toBeNull()
    expect(db.getMusicSongById(userOnlySongId)).toBeNull()
    expect(db.getMusicSets().some((set) => set.slot === userSet.slot)).toBe(false)
  })

  it('plays the pool as a queue that keeps its order, across a restart', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = db.getMusicSets()[0].slot
    db.addMusicSongs(slot, ['a', 'b', 'c', 'd'].map((name) => indexedFile(`/music/${name}.mp3`)))
    const query = { slots: [slot], filter: EMPTY_POOL_FILTER }
    const order = db.getMusicPool(query).map((song) => song.id)
    expect(new Set(order).size).toBe(4)

    // NEXT: the head plays, and the song left goes to the end; nothing else moves.
    expect(db.nextMusicSong(query, null)?.id).toBe(order[0])
    expect(db.nextMusicSong(query, order[0])?.id).toBe(order[1])
    expect(db.getMusicPool(query).map((song) => song.id)).toEqual([...order.slice(1), order[0]])

    // A song chosen from the list plays now; the songs jumped over keep their places.
    expect(db.chooseMusicSong(query, order[1], order[3])?.id).toBe(order[3])
    expect(db.getMusicPool(query).map((song) => song.id)).toEqual([order[3], order[2], order[0], order[1]])

    // PREVIOUS: the song gone back to plays, with the interrupted one next.
    db.stepBackMusicQueue(query, order[3], order[1])
    expect(db.getMusicPool(query).map((song) => song.id).slice(0, 2)).toEqual([order[1], order[3]])

    const kept = db.getMusicPool(query).map((song) => song.id)
    db.close()
    db = new DatabaseService(dataRoot)
    await db.initialize()
    expect(db.getMusicPool(query).map((song) => song.id)).toEqual(kept)
  })

  it('places a song added later somewhere in the queue', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = db.getMusicSets()[0].slot
    db.addMusicSongs(slot, [indexedFile('/music/a.mp3'), indexedFile('/music/b.mp3')])
    const songs = addSongs(db, slot, [indexedFile('/music/c.mp3')])
    expect(songs.every((song) => Number.isFinite(song.due) && song.likes === 0)).toBe(true)
  })

  it('lists one copy of a recording, or every copy for a reader with a filter of its own', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = db.getMusicSets()[0].slot
    const [first, second] = addSongs(db, slot, ['/a/x.mp3', '/b/x.mp3'].map((filePath) => ({ ...indexedFile(filePath), title: 'X', durationSec: 60 })))
      .sort((a, b) => a.id - b.id)
    const ids = (query: object) => db.getMusicPool({ slots: [slot], filter: EMPTY_POOL_FILTER, ...query }).map((song) => song.id).sort()
    expect(ids({})).toEqual([first.id])
    expect(ids({ everyCopy: true })).toEqual([first.id, second.id])
    expect(ids({ filter: { query: '/b/', enabled: true } })).toEqual([second.id])
    // The copy left out stands as the one that is in, so leaving it moves on.
    expect(db.nextMusicSong({ slots: [slot], filter: EMPTY_POOL_FILTER }, second.id)?.id).toBe(first.id)
  })

  it('says whether a pool is empty, and leaves the library free for the next call', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = db.getMusicSets()[0].slot
    const pool = (query: string) => ({ slots: [slot], filter: { query, enabled: true } })
    expect(db.isMusicPoolEmpty(pool(''))).toBe(true)
    db.addMusicSongs(slot, [indexedFile('/m/a.mp3'), indexedFile('/m/b.mp3')])
    expect(db.isMusicPoolEmpty(pool(''))).toBe(false)
    expect(db.isMusicPoolEmpty(pool('b.mp3'))).toBe(false)
    expect(db.isMusicPoolEmpty(pool('nothing'))).toBe(true)
    db.addMusicSongs(slot, [indexedFile('/m/c.mp3')])
    expect(db.getMusicPool(pool(''))).toHaveLength(3)
  })

  it('hands the next song over whole, with its sets, its tags and its new place', async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    const slot = db.getMusicSets()[0].slot
    db.addMusicSongs(slot, ['a', 'b', 'c'].map((name) => indexedFile(`/m/${name}.mp3`)))
    const query = { slots: [slot], filter: EMPTY_POOL_FILTER }
    const [head, second] = db.getMusicPool(query)
    db.setMusicSongTags(second.id, ['Calm'])
    const next = db.nextMusicSong(query, head.id)
    expect(next).toMatchObject({ id: second.id, setIds: [slot], customTags: ['Calm'] })
    expect(db.chooseMusicSong(query, second.id, head.id)).toEqual(db.getMusicSongById(head.id))
  })
})
