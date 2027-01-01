/**
 * THE PLAY PRESET SLOTS, as rules: the TypeScript twin of the phone's
 * ListeningPresets.java, for an app that keeps its slots in its own state
 * (the desktop). Both are held to `playPresetCases.json`, which this
 * module's test and ListeningPresetsTest.java both read, so the two
 * implementations cannot drift apart: a slot list read, a snapshot taken, a
 * match and a write come out the same in either.
 *
 * A stored list is PLAY_PRESET_SLOTS entries, each `{ id, settings }` or
 * null for an empty slot. No active pointer is stored: the preset in force
 * is the slot whose settings equal the current snapshot (`matchSlot`).
 *
 * A SNAPSHOT is what a preset holds: which songs play and in what order
 * (`selectionOf`: the active sets sorted, the filter's query and switch, the
 * tags, the library choice, the play order; a field that narrows nothing is
 * left out, so two selections of the same songs read the same), the
 * soundstage and soundscape ids, the music and soundscape volumes as whole
 * percents, and both channel switches. No song, position, timer, rotation or
 * schedule belongs to it.
 */
import { sanitizeLibraryChoice, type LibraryChoice } from '@thockdown/visualizer/shared/poolSources'
import { sanitizePoolTags } from '@thockdown/visualizer/shared/songTags'
import { PLAY_PRESET_SLOTS } from './playPresets'

/** What the current settings are, as an app holds them; `snapshotOf` makes a preset's settings of it. */
export interface PlayPresetFacts {
  activeSetIds: readonly number[]
  filter: { query: string; enabled: boolean }
  /** The tags narrowing the pool, in the order picked. */
  tagFilters?: readonly { kind: string; name: string }[] | null
  libraryChoice?: LibraryChoice | null
  playMode?: string | null
  stage: string
  scene: string
  /** Volumes 0..1, as the sliders hold them; stored as whole percents. */
  musicVolume: number
  soundscapeVolume: number
  musicOn: boolean
  sceneOn: boolean
}

/** A preset's settings in their canonical form (ListeningPresets.snapshot). */
export interface PlayPresetSettings {
  activeSetIds: number[]
  filter: { query: string; enabled: boolean }
  tagFilters?: { kind: string; name: string }[]
  libraryChoice?: LibraryChoice
  playMode: string
  stage: string
  scene: string
  music: number
  ambience: number
  musicOn: boolean
  sceneOn: boolean
}

export interface PlayPresetSlot {
  id: string
  settings: PlayPresetSettings
}

export type PlayPresetSlots = readonly (PlayPresetSlot | null)[]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A stored preset's settings in the canonical form `snapshotOf` writes, whatever was stored: what is not a valid value takes its default. */
export function settingsOf(stored: Record<string, unknown>): PlayPresetSettings {
  const filter = isRecord(stored.filter) ? stored.filter : {}
  const percent = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : fallback)
  return snapshotOf({
    activeSetIds: Array.isArray(stored.activeSetIds) ? stored.activeSetIds.filter((id): id is number => Number.isInteger(id)) : [],
    filter: { query: typeof filter.query === 'string' ? filter.query : '', enabled: filter.enabled === true },
    tagFilters: sanitizePoolTags(stored.tagFilters ?? []),
    libraryChoice: sanitizeLibraryChoice(stored.libraryChoice),
    playMode: typeof stored.playMode === 'string' ? stored.playMode : 'mix',
    stage: typeof stored.stage === 'string' ? stored.stage : '',
    scene: typeof stored.scene === 'string' ? stored.scene : '',
    musicVolume: percent(stored.music, 100) / 100,
    soundscapeVolume: percent(stored.ambience, 100) / 100,
    musicOn: stored.musicOn !== false,
    sceneOn: stored.sceneOn !== false,
  })
}

/**
 * A stored list as PLAY_PRESET_SLOTS slots: an entry with a string `id` and
 * an object `settings` is a preset, anything else an empty slot. A list from
 * before the slots (no holes, any length) reads as its first entries in slots
 * 1..N. The settings are read into their canonical form (`settingsOf`), so
 * what is kept is only what a preset holds.
 */
export function slotsOf(stored: unknown): (PlayPresetSlot | null)[] {
  const list = Array.isArray(stored) ? stored : []
  return Array.from({ length: PLAY_PRESET_SLOTS }, (_, slot) => {
    const entry: unknown = list[slot]
    if (!isRecord(entry) || typeof entry.id !== 'string' || !isRecord(entry.settings)) return null
    return { id: entry.id, settings: settingsOf(entry.settings) }
  })
}

/** Which songs play and in what order, in one form whoever wrote it (ListeningPresets.selection). */
export function selectionOf(facts: Pick<PlayPresetFacts, 'activeSetIds' | 'filter' | 'tagFilters' | 'libraryChoice' | 'playMode'>): Pick<PlayPresetSettings, 'activeSetIds' | 'filter' | 'tagFilters' | 'libraryChoice' | 'playMode'> {
  const selection: Pick<PlayPresetSettings, 'activeSetIds' | 'filter' | 'tagFilters' | 'libraryChoice' | 'playMode'> = {
    activeSetIds: [...new Set(facts.activeSetIds)].sort((a, b) => a - b),
    filter: { query: typeof facts.filter.query === 'string' ? facts.filter.query : '', enabled: facts.filter.enabled === true },
    playMode: facts.playMode || 'mix',
  }
  if (facts.tagFilters?.length) selection.tagFilters = facts.tagFilters.map((tag) => ({ kind: tag.kind, name: tag.name }))
  if (facts.libraryChoice?.length) selection.libraryChoice = [...facts.libraryChoice] as LibraryChoice
  return selection
}

/** A volume 0..1 as the whole percent a preset stores. */
export function volumePercent(volume: number): number {
  return Math.round(Math.min(1, Math.max(0, volume)) * 100)
}

/** The current settings as a preset holds them (ListeningPresets.snapshot). */
export function snapshotOf(facts: PlayPresetFacts): PlayPresetSettings {
  return {
    ...selectionOf(facts),
    stage: facts.stage,
    scene: facts.scene,
    music: volumePercent(facts.musicVolume),
    ambience: volumePercent(facts.soundscapeVolume),
    musicOn: facts.musicOn,
    sceneOn: facts.sceneOn,
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => sameValue(value, b[index]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValue(a[key], b[key]))
}

/** The first slot whose settings are `current`, or -1 (ListeningPresets.match). */
export function matchSlot(slots: PlayPresetSlots, current: PlayPresetSettings): number {
  return slots.findIndex((slot) => slot !== null && sameValue(slot.settings, current))
}

/**
 * `slots` with `current` saved to slot `index` (ListeningPresets.write): a
 * filled slot keeps its id, an empty one takes `newId`. It writes even when
 * another slot holds the same settings; an index outside the slots changes
 * nothing.
 */
export function writeSlot(slots: PlayPresetSlots, index: number, current: PlayPresetSettings, newId: string): (PlayPresetSlot | null)[] {
  const next = [...slots]
  if (!Number.isInteger(index) || index < 0 || index >= PLAY_PRESET_SLOTS) return next
  next[index] = { id: slots[index]?.id ?? newId, settings: current }
  return next
}
