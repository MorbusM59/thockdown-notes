import { activeSoundscape, applySoundscapePreset, type SoundscapePreferences } from '@thockdown/soundscape/soundscape'

export type SoundscapePreview = Pick<SoundscapePreferences, 'activePresetId' | 'settings'>

/** Only the engine and editor see this temporary selection, never the session or saved transport. */
export function previewSoundscape(playback: SoundscapePreferences, preview: SoundscapePreview | null): SoundscapePreferences {
  return { ...playback, ...preview, enabled: true }
}

/** Save edits without adopting the preview's selection, solo or play state. */
export function saveSoundscapeEdits(playback: SoundscapePreferences, edited: SoundscapePreferences): SoundscapePreferences {
  const { customPresets, factoryEdits, presetOrder } = edited
  if (customPresets === playback.customPresets && factoryEdits === playback.factoryEdits && presetOrder === playback.presetOrder) return playback
  const saved = { ...playback, customPresets, factoryEdits, presetOrder }
  const active = activeSoundscape(saved)
  // Follow the editor's successor if the playing preset itself was deleted.
  if (active.id !== playback.activePresetId) return applySoundscapePreset(saved, activeSoundscape(edited), playback.enabled)
  return active.settings === activeSoundscape(playback).settings ? saved : applySoundscapePreset(saved, active, playback.enabled)
}
