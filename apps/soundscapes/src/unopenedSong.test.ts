import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import type { NativeMusicPlugin } from './nativeMusic'
import { setMusicStage, startMobileMusicPlayer, startMusic } from './mobileMusicPlayer'

const song = (id: number) => ({ id, filePath: `content://a/tree/m/document/m%2F${id}.mp3`, title: `Song ${id}`, artist: 'A', album: 'B', durationSec: 60, setIds: [100], likes: 0, tagsVersion: 999 })
const catalog = JSON.stringify({ songs: [song(1), song(2), song(3)], sets: [{ slot: 100, name: 'Set', icon: null }], folders: [], activeSetIds: [100], playMode: 'folder' })

describe('a picked song that could not be opened', () => {
  const events = new Map<string, (data: never) => void>()
  const choose = vi.fn(async () => {})
  const send = (event: string, data: unknown) => events.get(event)!(data as never)
  const heard = (songId: number | undefined, playing: boolean) => send('heard', { songId, playing, seconds: 0, frame: 0, sampleRate: 48000 })

  beforeEach(async () => {
    events.clear()
    choose.mockClear()
    const answers: Record<string, unknown> = {
      getLibrary: { catalog, rotation: '[]' }, getState: { channel: true, playing: false },
    }
    const native = new Proxy({}, {
      get: (_, name: string) => {
        if (name === 'then') return undefined
        if (name === 'choose') return choose
        if (name === 'addListener') return async (event: string, listener: (data: never) => void) => {
          if (!events.has(event)) events.set(event, listener)
          else { const first = events.get(event)!; events.set(event, (data) => { first(data); listener(data) }) }
          return { remove: async () => {} }
        }
        return async () => answers[name] ?? {}
      },
    }) as NativeMusicPlugin
    await startMobileMusicPlayer(native)
    setMusicStage('{}')
  })

  it('stays shown, said to be unopened, and nothing plays, until music is asked for', async () => {
    heard(1, true)
    readNowPlaying().playFromPool(3)
    await vi.waitFor(() => expect(choose).toHaveBeenCalledWith({ songId: 3, picked: true }))
    // The session's order: what is heard now (nothing), then why.
    heard(undefined, false)
    send('failure', { message: 'Song 3 was picked and could not be opened', unopenedSong: 3 })
    expect(readNowPlaying()).toMatchObject({ songUnopened: true, musicPlaying: false, song: { id: 3 } })
    await startMusic()
    expect(readNowPlaying().songUnopened).toBe(false)
    heard(1, true)
    expect(readNowPlaying()).toMatchObject({ songUnopened: false, song: { id: 1 } })
  })

  it('leaves any other failure as it was', () => {
    heard(1, true)
    heard(1, false)
    send('failure', { message: 'Nothing to play: 8 songs in a row could not be opened' })
    expect(readNowPlaying()).toMatchObject({ songUnopened: false, song: { id: 1 } })
  })
})
