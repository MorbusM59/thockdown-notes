import { describe, expect, it, vi } from 'vitest'
import {
  SOUNDSCAPE_FACTORY_PRESETS,
  MAX_SOUNDSCAPE_CUSTOM_PRESETS,
  applySoundscapePreset,
  soundscapeSettingsSignature,
  sanitizeSoundscapePreferences,
  type SoundscapePreset,
} from './soundscape'
import {
  buildSoundscapeFile,
  mergeImportedSoundscapes,
  neutralSoundscape,
  parseSoundscapeFile,
} from './soundscapeFile'
import { importSoundscapes } from './soundscapeFileActions'
import { parsePresetLines } from './presetFile'

const asCustom = (preset: SoundscapePreset, index: number): SoundscapePreset => ({ ...preset, id: `custom-${index}`, name: `${preset.name} ${index}` })

describe('soundscape files', () => {
  it('bring every soundscape back exactly as it was exported, names included', () => {
    const presets = SOUNDSCAPE_FACTORY_PRESETS.map(asCustom)
    const read = parseSoundscapeFile(buildSoundscapeFile(presets))
    expect(read.map((soundscape) => soundscape.name)).toEqual(presets.map((preset) => preset.name))
    read.forEach((soundscape, index) => {
      expect(soundscapeSettingsSignature(soundscape.settings)).toBe(soundscapeSettingsSignature(presets[index].settings))
    })
  })

  it('carry a soundscape\'s own volume, and read one saved before it existed as unity', () => {
    const settings = { ...neutralSoundscape(), volume: 0.62 }
    const file = buildSoundscapeFile([{ id: 'quiet', name: 'Quiet', icon: null, settings }])
    expect(file).toContain('volume: 0.62')
    expect(parseSoundscapeFile(file)[0].settings.volume).toBe(0.62)
    // A preference saved before the field existed has no volume at all.
    const { volume: _volume, ...older } = neutralSoundscape()
    expect(sanitizeSoundscapePreferences({ settings: older }).settings.volume).toBe(1)
  })

  it('write only what differs from the neutral soundscape', () => {
    const file = buildSoundscapeFile([{ id: 'x', name: 'Silence', icon: null, settings: neutralSoundscape() }])
    const [line] = parsePresetLines(file, 'NEUTRAL_SOUNDSCAPE')
    expect(line.overrides).toEqual({ name: 'Silence' })
    // Its own fixture rather than a factory preset, so editing a preset cannot
    // quietly take away the case this asserts: one channel switched on, every
    // other one off and at its defaults.
    const settings = neutralSoundscape()
    const rainChannel = settings.channels.find((channel) => channel.id === 'rain-1')!
    rainChannel.enabled = true
    const rain = buildSoundscapeFile([{ id: 'rain', name: 'Rain', icon: null, settings }])
    // Disabled channels at their defaults are not written at all.
    expect(rain).not.toContain('"thunder-1"')
    expect(rain).toContain('"rain-1"')
  })

  it('leave solo out, keep names the format can carry, and read garbage as nothing', () => {
    const soloed = structuredClone(SOUNDSCAPE_FACTORY_PRESETS[1])
    soloed.settings.channels[6].solo = true
    const [read] = parseSoundscapeFile(buildSoundscapeFile([{ ...soloed, name: `It's "rain"` }]))
    expect(read.settings.channels.every((channel) => !channel.solo)).toBe(true)
    expect(read.name).toBe('Its rain')
    expect(parseSoundscapeFile('not a soundscape\n1: { ...NEUTRAL_BASE, filterInvert: 1 },')).toEqual([])
  })

  it('clamp what a file says to what the settings allow, and ignore what they do not know', () => {
    const [read] = parseSoundscapeFile(`1: { ...NEUTRAL_SOUNDSCAPE, name: 'Loud', channels: {"rain-1":{"enabled":true,"volume":9,"surface":-3},"ghost-1":{"enabled":true}}, space: {"size":7} },`)
    const rain = read.settings.channels.find((channel) => channel.id === 'rain-1')!
    expect(rain).toMatchObject({ enabled: true, volume: 1, surface: 0 })
    expect(read.settings.channels.some((channel) => channel.id === 'ghost-1')).toBe(false)
    expect(read.settings.space.size).toBe(1)
  })

  it('import as new custom soundscapes, skipping ones already held and stopping at the limit', () => {
    const preferences = sanitizeSoundscapePreferences({})
    const existing = { ...preferences, customPresets: [asCustom(SOUNDSCAPE_FACTORY_PRESETS[0], 0)] }
    const imported = parseSoundscapeFile(buildSoundscapeFile(SOUNDSCAPE_FACTORY_PRESETS.map(asCustom)))
      .map((soundscape, index) => ({ ...soundscape, id: `new-${index}` }))
    const merged = mergeImportedSoundscapes(existing, imported)
    // The first is already held (same sound, different name): skipped.
    expect(merged.customPresets.length).toBe(Math.min(MAX_SOUNDSCAPE_CUSTOM_PRESETS, SOUNDSCAPE_FACTORY_PRESETS.length))
    expect(merged.customPresets[1].id).toBe('new-1')
    expect(merged.activePresetId).toBe(existing.activePresetId)
    const again = mergeImportedSoundscapes(merged, imported)
    expect(again.customPresets.length).toBe(merged.customPresets.length)
  })

  it('import into the preferences as they are when the file is read, not as they were when the dialog opened', async () => {
    const file = buildSoundscapeFile([asCustom(SOUNDSCAPE_FACTORY_PRESETS[2], 0)])
    vi.stubGlobal('window', { thockdownSoundscapeFiles: { open: async () => file, save: async () => undefined } })
    try {
      const addImported = await importSoundscapes()
      // Switched and stopped meanwhile, as the phone's notification and a timer do.
      const now = applySoundscapePreset(sanitizeSoundscapePreferences({ enabled: true }), SOUNDSCAPE_FACTORY_PRESETS[4], false)
      const next = addImported!(now)
      expect(next.customPresets).toHaveLength(1)
      expect({ ...next, customPresets: [] }).toEqual(now)
      expect(addImported!(now)).toEqual(next)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
