import { describe, expect, it } from 'vitest'
import { applySoundscapePreset, DEFAULT_SOUNDSCAPE_PREFERENCES, moveSoundscapePreset, nextSoundscapePreset, orderedSoundscapePresets, SOUNDSCAPE_FACTORY_PRESETS } from './soundscape'

const ids = (preferences: typeof DEFAULT_SOUNDSCAPE_PREFERENCES) => orderedSoundscapePresets(preferences).map((preset) => preset.id)
const natural = SOUNDSCAPE_FACTORY_PRESETS.map((preset) => preset.id)

describe('the soundscapes order', () => {
  it('is the natural order while nothing has been moved', () => {
    expect(ids(DEFAULT_SOUNDSCAPE_PREFERENCES)).toEqual(natural)
  })

  it('moves a soundscape onto its target, the others making room on the side it came from', () => {
    const [a, b, c, d] = natural
    const later = moveSoundscapePreset(DEFAULT_SOUNDSCAPE_PREFERENCES, a, c)
    expect(ids(later).slice(0, 4)).toEqual([b, c, a, d])
    const earlier = moveSoundscapePreset(DEFAULT_SOUNDSCAPE_PREFERENCES, d, b)
    expect(ids(earlier).slice(0, 4)).toEqual([a, d, b, c])
  })

  it('is what stepping to the next soundscape follows, wrapping at the end', () => {
    let preferences = moveSoundscapePreset(DEFAULT_SOUNDSCAPE_PREFERENCES, natural[0], natural[3])
    const order = ids(preferences)
    preferences = applySoundscapePreset(preferences, orderedSoundscapePresets(preferences)[0])
    const heard = order.map(() => {
      const id = preferences.activePresetId
      preferences = applySoundscapePreset(preferences, nextSoundscapePreset(preferences))
      return id
    })
    expect(heard).toEqual(order)
    expect(preferences.activePresetId).toBe(order[0])
  })

  it('places a soundscape the order does not name after the ones it does', () => {
    const moved = moveSoundscapePreset(DEFAULT_SOUNDSCAPE_PREFERENCES, natural[0], natural[1])
    const custom = { id: 'mine', name: 'Mine', icon: null, settings: DEFAULT_SOUNDSCAPE_PREFERENCES.settings }
    expect(ids({ ...moved, customPresets: [custom] }).at(-1)).toBe('mine')
  })
})
