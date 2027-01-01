import { expect, it, vi } from 'vitest'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { musicListening } from '@thockdown/visualizer/sound/musicListening'
import { setMusicChannel, setMusicStage, startMobileMusicPlayer } from './mobileMusicPlayer'
import type { NativeMusicPlugin } from './nativeMusic'

it('respects the channel switch and skips the preview on first Next with an empty rotation', async () => {
  const catalog = {
    songs: [1, 2].map(id => ({
      id, title: `Song ${id}`, filePath: `content://music/${id}.ogg`, setIds: [1],
      artist: '', album: '', durationSec: 0, likes: 0,
    })),
    sets: [{ slot: 1, name: 'One', icon: null }],
    activeSetIds: [1],
    playMode: 'mix',
  }
  const native = {
    getLibrary: async () => ({ catalog: JSON.stringify(catalog), rotation: '[]' }),
    getState: async () => ({ playing: false, channel: false }),
    addListener: async () => ({ remove: vi.fn() }),
    setVolume: vi.fn(), setStage: vi.fn(), setChannel: vi.fn(), choose: vi.fn(), play: vi.fn(), closeSongs: vi.fn(),
  }
  const stop = await startMobileMusicPlayer(native as unknown as NativeMusicPlugin)
  try {
    setMusicStage('{}')
    expect(readNowPlaying().song?.id).toBe(1)
    readNowPlaying().jumpSong(1)
    await Promise.resolve()
    expect(native.setChannel).not.toHaveBeenCalled()
    expect(native.choose).not.toHaveBeenCalled()
    expect(native.play).not.toHaveBeenCalled()

    setMusicChannel(true)
    readNowPlaying().jumpSong(1)
    await Promise.resolve()
    expect(readNowPlaying().song?.id).toBe(2)
    expect(native.choose).toHaveBeenCalledWith({ songId: 2, picked: false })
  } finally {
    stop()
  }
})

it('adds picked files a showing at a time, those already in the library joining the set', async () => {
  const uris = ['content://music/1.ogg', ...Array.from({ length: 40 }, (_, index) => `content://music/new${index}.ogg`)]
  const catalog = {
    songs: [{ id: 1, title: 'Song 1', filePath: uris[0], setIds: [1], artist: '', album: '', durationSec: 0, likes: 0, tagsVersion: 1000 }],
    sets: [{ slot: 1, name: 'One', icon: null }, { slot: 2, name: 'Two', icon: null }],
    folders: [{ uri: uris[0], setId: 1 }],
    activeSetIds: [1],
    playMode: 'mix',
  }
  const setCatalog = vi.fn()
  const changeCatalog = vi.fn(async (_options: { change: string }) => {})
  const native = {
    getLibrary: async () => ({ catalog: JSON.stringify(catalog), rotation: '[]' }),
    getState: async () => ({ playing: false, channel: false }),
    addListener: async () => ({ remove: vi.fn() }),
    setVolume: vi.fn(), closeSongs: vi.fn(), releaseFolder: vi.fn(), setCatalog, changeCatalog,
    keepSources: async () => ({ held: uris, leftOut: 0, limit: 512 }),
    pickFiles: async () => ({ files: uris.map((uri) => ({ uri, name: uri.split('/').pop()! })), held: uris }),
    readSongRanges: async ({ reads }: { reads: unknown[] }) => ({ results: reads.map(() => ({ size: -1 })) }),
  }
  const stop = await startMobileMusicPlayer(native as unknown as NativeMusicPlugin)
  try {
    await expect(readNowPlaying().addToMusicSet!(2, 'files')).resolves.toBe(true)
    const stored = JSON.parse(setCatalog.mock.lastCall![0].catalog) as { songs: { id: number; filePath: string; setIds: number[] }[]; folders: { uri: string; setId: number }[] }
    expect(stored.songs.map((song) => song.filePath).sort()).toEqual([...uris].sort())
    expect(stored.songs.find((song) => song.id === 1)!.setIds).toEqual([1, 2])
    expect(new Set(stored.songs.map((song) => song.id)).size).toBe(uris.length)
    expect(stored.folders.filter((folder) => folder.setId === 2)).toHaveLength(uris.length)
    expect(readNowPlaying().pool!.counts[2]).toBe(uris.length)

    // The library written, a like sends the one song.
    setCatalog.mockClear()
    readNowPlaying().likeSong!(1, 1)
    expect(setCatalog).not.toHaveBeenCalled()
    const change = JSON.parse(changeCatalog.mock.lastCall![0].change) as { songs: { id: number; likes: number }[]; fields: object }
    expect(change.songs.map((song) => [song.id, song.likes])).toEqual([[1, 1]])
    expect(change.fields).toEqual({})
    // A change the native side cannot take is written whole.
    changeCatalog.mockRejectedValueOnce(new Error('unreadable'))
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    readNowPlaying().likeSong!(1, 1)
    await vi.waitFor(() => expect(setCatalog).toHaveBeenCalledOnce())
    reported.mockRestore()
  } finally {
    stop()
  }
})

it('starts on the song the last process left, showing no other first', async () => {
  const catalog = {
    songs: [1, 2].map(id => ({ id, title: `Song ${id}`, filePath: `content://music/${id}.ogg`, setIds: [1], artist: '', album: '', durationSec: 60, likes: 0, tagsVersion: 1000 })),
    sets: [{ slot: 1, name: 'One', icon: null }], folders: [], activeSetIds: [1], playMode: 'folder',
  }
  const heard: Array<(data: object) => void> = []
  const native = {
    getLibrary: async () => ({ catalog: JSON.stringify(catalog), rotation: '[]' }),
    // The native side reports what is heard before it answers.
    getState: async () => {
      for (const listener of heard) listener({ songId: 2, seconds: 42, frame: 0, sampleRate: 48000, playing: false, audible: false, heardNanos: 0, sentNanos: 0 })
      return { playing: false, channel: true }
    },
    addListener: async (event: string, listener: (data: object) => void) => {
      if (event === 'heard') heard.push(listener)
      return { remove: vi.fn() }
    },
    setVolume: vi.fn(), closeSongs: vi.fn(), keepSources: async () => ({ held: [], leftOut: 0, limit: 512 }),
  }
  const shown: Array<number | undefined> = []
  const unsubscribe = subscribeNowPlaying(() => { shown.push(readNowPlaying().song?.id) })
  const stop = await startMobileMusicPlayer(native as unknown as NativeMusicPlugin)
  try {
    expect(new Set(shown)).toEqual(new Set([2]))
    expect(musicListening().currentTime).toBe(42)
    expect(musicListening().currentDurationSec).toBe(60)
  } finally {
    unsubscribe()
    stop()
  }
})
