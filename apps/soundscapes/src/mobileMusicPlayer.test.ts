import { expect, it, vi } from 'vitest'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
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
