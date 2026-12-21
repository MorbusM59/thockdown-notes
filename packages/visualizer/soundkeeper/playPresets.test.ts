import { describe, expect, it } from 'vitest'
import { playPresetListOf } from './playPresets'

describe('playPresetListOf', () => {
  it('reads the four settings a dock face shows, one entry per slot, anything else an empty slot', () => {
    const list = playPresetListOf({
      presets: [
        { id: 'a', settings: { stage: 'thocky', playMode: 'artist', musicOn: true, scene: 'sea', sceneOn: false, music: 70 } },
        null,
        { id: 3, settings: {} },
        { id: 'b', settings: { playMode: 'odd' } },
      ],
      active: 3,
    })
    expect(list.presets).toEqual([
      { id: 'a', stage: 'thocky', playMode: 'artist', musicOn: true, scene: 'sea', sceneOn: false },
      null,
      null,
      { id: 'b', stage: '', playMode: 'mix', musicOn: true, scene: '', sceneOn: true },
      null,
      null,
    ])
    expect(list.active).toBe(3)
  })

  it('reads an active index on an empty slot as none', () => {
    expect(playPresetListOf({ presets: [], active: 0 }).active).toBe(-1)
    expect(playPresetListOf({}).presets).toHaveLength(6)
    expect(playPresetListOf({}).active).toBe(-1)
  })
})
