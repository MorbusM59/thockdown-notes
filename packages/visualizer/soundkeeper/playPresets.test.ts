import { describe, expect, it } from 'vitest'
import { playPresetListOf } from './playPresets'

describe('playPresetListOf', () => {
  it('reads the four settings a dock face shows and drops what is not a preset', () => {
    const list = playPresetListOf({
      presets: [
        { id: 'a', settings: { stage: 'thocky', playMode: 'artist', musicOn: true, scene: 'sea', sceneOn: false, music: 70 } },
        { id: 3, settings: {} },
        { id: 'b', settings: { playMode: 'odd' } },
      ],
      active: 1,
    })
    expect(list.presets).toEqual([
      { id: 'a', stage: 'thocky', playMode: 'artist', musicOn: true, scene: 'sea', sceneOn: false },
      { id: 'b', stage: '', playMode: 'mix', musicOn: true, scene: '', sceneOn: true },
    ])
    expect(list.active).toBe(1)
  })

  it('reads an active index past the list as none', () => {
    expect(playPresetListOf({ presets: [], active: 0 }).active).toBe(-1)
    expect(playPresetListOf({}).active).toBe(-1)
  })
})
