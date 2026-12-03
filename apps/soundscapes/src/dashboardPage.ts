/**
 * Which page the dashboard shows: the POOL'S SONG LIST (PoolSongList.tsx) by
 * default, its song-set and soundscape choices, its OPTIONS
 * (DashboardOptions in MobileTabs.tsx), or toggle PICKERS
 * (`picker:<id>`, DashboardToggleRow.tsx). One page at a time, so
 * opening one closes the other. A store rather than component state, because
 * a launch (the home-screen widget's album art) can ask for the song list
 * before the dashboard has drawn. What closes it (Back, another tab, help) is
 * decided in MobileSoundscapeApp.tsx.
 */
export type DashboardPage = 'choices' | 'songs' | 'options' | `picker:${string}`

const listeners = new Set<() => void>()
let page: DashboardPage = 'songs'

export function showDashboardPage(next: DashboardPage): void {
  if (next === page) return
  page = next
  for (const listener of listeners) listener()
}

/** Shows `next`, or returns to the pool list when `next` is already up. */
export const toggleDashboardPage = (next: Exclude<DashboardPage, 'songs'>): void => showDashboardPage(page === next ? 'songs' : next)
export const readDashboardPage = (): DashboardPage => page

export function subscribeDashboardPage(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
