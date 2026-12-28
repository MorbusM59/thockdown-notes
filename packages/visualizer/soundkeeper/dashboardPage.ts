/**
 * Which page the dashboard shows: the POOL'S SONG LIST (PoolSongList.tsx) by
 * default, the song sets or the soundscapes to pick from, its OPTIONS
 * (DashboardOptions in MobileTabs.tsx), the TIMER's lengths
 * (TimerPicker.tsx), the SCHEDULE's entries (ScheduleRows.tsx) or the SOUNDSTAGES
 * to edit (SoundstagesTab.tsx; both the phone's alone, the desktop has a
 * section for each), the AUDIO OUTPUTS (OutputPicker.tsx), or the TAGS the
 * pool can be narrowed by (SongTagsPage.tsx's PoolTagPicker, opened by the
 * pool line), each opened by its button in the dock (Dashboard.tsx).
 * One page at a time, so opening one closes the other. A store rather than
 * component state, because a launch (the home-screen widget's album art) can
 * ask for the song list before the dashboard has drawn. What closes it
 * (Back, another tab, help) is decided in MobileSoundscapeApp.tsx.
 *
 * Beside it, the dock's FOLDS, which change what the dock's bottom rows hold
 * and outlive a visit to another tab: the row given to the layouts or the
 * soundstages in place of the full-height play button, and the PLAY PRESETS
 * that a hold of play puts in place of both bottom rows (playPresets.ts).
 */
import { closeSongTags } from '../library/songTagsEdit'

export type DashboardPage = 'songs' | 'sets' | 'soundscapes' | 'options' | 'timer' | 'schedule' | 'soundstages' | 'outputs' | 'tags'

/** What the half row under the play button holds: nothing (the play button is two rows tall), or a preset row. */
export type DockBottom = 'playback' | 'layouts' | 'soundstages'

export interface DockFolds {
  bottom: DockBottom
  /** The play presets replace the bottom rows; a pick, or the back gesture, returns them. */
  presets: boolean
}

const listeners = new Set<() => void>()
let page: DashboardPage = 'songs'
let folds: DockFolds = { bottom: 'playback', presets: false }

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
  if (next.bottom === folds.bottom && next.presets === folds.presets) return
  folds = next
  notify()
}

/** Gives the bottom row to `bottom`, or back to the play button when it already holds it. */
export const toggleDockBottom = (bottom: Exclude<DockBottom, 'playback'>): void => setDockFolds({ bottom: folds.bottom === bottom ? 'playback' : bottom })

export function subscribeDashboardPage(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
