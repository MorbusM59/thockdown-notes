/**
 * Which page the dashboard shows in place of its own content (the song sets
 * and soundscapes): the POOL'S SONG LIST (PoolSongList.tsx), toggled by the
 * dock's song field, or the OPTIONS (DashboardOptions in MobileTabs.tsx),
 * toggled by the toggle row's cogwheel, or a toggle's PICKER
 * (`picker:<id>`, DashboardToggleRow.tsx), opened by a swipe up. One page at a time, so opening one
 * closes the other. A store rather than component state, because it is
 * opened from more than one place: a launch (the home-screen widget's album
 * art) can ask for the song list before the dashboard has drawn. What closes
 * it (Back, another tab, help) is decided in MobileSoundscapeApp.tsx.
 */
export type DashboardPage = 'main' | 'songs' | 'options' | `picker:${string}`

const listeners = new Set<() => void>()
let page: DashboardPage = 'main'

export function showDashboardPage(next: DashboardPage): void {
  if (next === page) return
  page = next
  for (const listener of listeners) listener()
}

/** Shows `next`, or the dashboard's own content when `next` is already up. */
export const toggleDashboardPage = (next: Exclude<DashboardPage, 'main'>): void => showDashboardPage(page === next ? 'main' : next)
export const readDashboardPage = (): DashboardPage => page

export function subscribeDashboardPage(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
