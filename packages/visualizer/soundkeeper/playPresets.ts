/**
 * THE PLAY PRESETS: the listening snapshots the car saves and recalls
 * (ListeningPresets.java), kept natively in PLAY_PRESET_SLOTS numbered slots
 * that the phone's dock (a hold of play, Dashboard.tsx) and the car number
 * alike; a slot is empty or holds a preset. Each app that has them
 * supplies the port; the desktop has none.
 *
 * A preset's dock face reads four of its settings: the soundstage, the play
 * order, whether the music is in the mix and the soundscape (in the mix or
 * not). Its pool, volumes and filter are applied with it but not drawn.
 */
import type { PlayMode } from '@thockdown/visualizer/shared/musicPool'

/** How many slots there are (ListeningPresets.SLOTS); an empty one shows as "+" on the dock. */
export const PLAY_PRESET_SLOTS = 6

export interface PlayPreset {
  id: string
  stage: string
  playMode: PlayMode
  musicOn: boolean
  scene: string
  sceneOn: boolean
}

export interface PlayPresetList {
  /** One per slot, PLAY_PRESET_SLOTS long; null for an empty slot. */
  presets: readonly (PlayPreset | null)[]
  /** The index of the preset whose settings are the current ones, or -1. */
  active: number
}

export interface PlayPresetsPort {
  read(): Promise<PlayPresetList>
  /** Selects the preset: what plays changes as it says, nothing starts. */
  recall(id: string): void
  /** Writes the current settings to slot `index`, filled or empty. */
  write(index: number): Promise<PlayPresetList>
}

const PLAY_MODES: readonly PlayMode[] = ['mix', 'folder', 'artist']

/** A preset as the native side sends it (`{ id, settings }`), or null when it is not one. */
export function playPresetOf(raw: unknown): PlayPreset | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { id, settings } = raw as { id?: unknown; settings?: unknown }
  if (typeof id !== 'string' || typeof settings !== 'object' || settings === null) return null
  const s = settings as Record<string, unknown>
  const playMode = PLAY_MODES.find((mode) => mode === s.playMode) ?? 'mix'
  return {
    id,
    stage: typeof s.stage === 'string' ? s.stage : '',
    playMode,
    musicOn: s.musicOn !== false,
    scene: typeof s.scene === 'string' ? s.scene : '',
    sceneOn: s.sceneOn !== false,
  }
}

/** The native answer (`{ presets, active }`) as one entry per slot, anything that is not a preset an empty slot. */
export function playPresetListOf(raw: { presets?: unknown; active?: unknown }): PlayPresetList {
  const stored = Array.isArray(raw.presets) ? raw.presets : []
  const presets = Array.from({ length: PLAY_PRESET_SLOTS }, (_, slot) => playPresetOf(stored[slot]))
  const active = typeof raw.active === 'number' && presets[raw.active] ? raw.active : -1
  return { presets, active }
}
