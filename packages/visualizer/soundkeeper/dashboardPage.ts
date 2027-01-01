/**
 * Which page the dashboard shows: the POOL'S SONG LIST (PoolSongList.tsx) by
 * default, the song sets or the soundscapes to pick from, the TIMER's lengths
 * (TimerPicker.tsx), the AUDIO OUTPUTS (OutputPicker.tsx), or the TAGS the
 * pool can be narrowed by (SongTagsPage.tsx's PoolTagPicker, opened by the
 * pool line), each opened by its button in the dock (Dashboard.tsx).
 * One page at a time, so opening one closes the other. A store rather than
 * component state, because a launch (the home-screen widget's album art) can
 * ask for the song list before the dashboard has drawn. What closes it
 * (Back, another tab, help) is decided in MobileSoundscapeApp.tsx.
 *
 * Beside it, the dock's FOLDS, each a row of choices in place of what stands
 * there until one is made: the SOUNDSTAGES in the phone's top row, the PLAY
 * PRESETS in both bottom rows (playPresets.ts), and in the phone's bar the
 * fields narrowing the pool.
 */
import { closeSongTags } from '../library/songTagsEdit'

export type DashboardPage = 'songs' | 'sets' | 'soundscapes' | 'timer' | 'outputs' | 'tags'

export interface DockFolds {
  /** The soundstages replace the phone's top row; a pick, a press outside or the back gesture returns it. */
  stages: boolean
  /** The play presets replace the bottom rows, and go the same ways. */
  presets: boolean
  /** The phone's bar: the line saying how the pool was built, the two FIELDS narrowing it (filter and tags) in its place, or the filter being written. */
  pool: 'line' | 'fields' | 'filter'
}

const UNFOLDED: DockFolds = { stages: false, presets: false, pool: 'line' }

const listeners = new Set<() => void>()
let page: DashboardPage = 'songs'
let folds = UNFOLDED

const notify = () => { for (const listener of listeners) listener() }

export function showDashboardPage(next: DashboardPage): void {
  // Opening any page, the pool list included, leaves a song's tags (songTagsEdit.ts).
  closeSongTags()
  if (next === page) return
  page = next
  notify()
}

/** Shows `next`, or returns to the pool list when `next` is already up. */
export const toggleDashboardPage = (next: Exclude<DashboardPage, 'songs'>): void => showDashboardPage(page === next ? 'songs' : next)
export const readDashboardPage = (): DashboardPage => page

export const readDockFolds = (): DockFolds => folds

export function setDockFolds(change: Partial<DockFolds>): void {
  const next = { ...folds, ...change }
  if (next.stages === folds.stages && next.presets === folds.presets && next.pool === folds.pool) return
  folds = next
  notify()
}

export const closeDockFolds = (): void => setDockFolds(UNFOLDED)

export function subscribeDashboardPage(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
