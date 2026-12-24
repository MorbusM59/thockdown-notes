import { describe, expect, it } from 'vitest'
import { neutralSoundscape } from '@thockdown/soundscape/soundscapeFile'
import {
  activeSoundscape, applySoundscapePreset, createSoundscape, DEFAULT_SOUNDSCAPE_PREFERENCES,
  deleteSoundscape, editSoundscape, soundscapePresets,
} from '@thockdown/soundscape/soundscape'
import { previewSoundscape, saveSoundscapeEdits } from './soundscapePreview'

describe('desktop soundscape editor', () => {
  it.each([false, true])('previews and saves another preset while playback enabled is %s', (enabled) => {
    const playback = { ...DEFAULT_SOUNDSCAPE_PREFERENCES, enabled }
    const other = soundscapePresets(playback).find(preset => preset.id !== playback.activePresetId)!
    const editor = previewSoundscape(playback, null)
    expect(editor.enabled).toBe(true)
    const picked = applySoundscapePreset(editor, other)
    expect(saveSoundscapeEdits(playback, picked)).toBe(playback)
    const edited = editSoundscape(picked, neutralSoundscape())
    const saved = saveSoundscapeEdits(playback, edited)
    expect(saved).toMatchObject({ enabled, activePresetId: playback.activePresetId, settings: playback.settings })
    expect(saved.factoryEdits).toContainEqual(activeSoundscape(edited))
    expect(previewSoundscape(saved, { activePresetId: other.id, settings: edited.settings }).activePresetId).toBe(other.id)
  })

  it('updates the selected preset without starting playback and handles its deletion', () => {
    const playback = createSoundscape({ ...DEFAULT_SOUNDSCAPE_PREFERENCES, enabled: false }, 'custom')!
    const edited = editSoundscape(previewSoundscape(playback, null), neutralSoundscape())
    const saved = saveSoundscapeEdits(playback, edited)
    expect(saved.settings).toEqual(activeSoundscape(edited).settings)
    expect(saved.enabled).toBe(false)
    const deleted = deleteSoundscape(edited, 'custom')
    expect(saveSoundscapeEdits(saved, deleted)).toMatchObject({ enabled: false, activePresetId: deleted.activePresetId })
  })
})
