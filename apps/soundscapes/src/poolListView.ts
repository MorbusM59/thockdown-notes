/**
 * Whether the dashboard shows the POOL'S SONG LIST in place of its own
 * content (PoolSongList.tsx). A store rather than component state, because it
 * is opened from more than one place: the dock's song field toggles it, and a
 * launch (the home-screen widget's album art) can ask for it before the
 * dashboard has drawn. What closes it (Back, another tab, help) is decided in
 * MobileSoundscapeApp.tsx.
 */
const listeners = new Set<() => void>()
let open = false

function set(next: boolean): void {
  if (next === open) return
  open = next
  for (const listener of listeners) listener()
}

export const openPoolList = (): void => set(true)
export const closePoolList = (): void => set(false)
export const togglePoolList = (): void => set(!open)
export const readPoolListOpen = (): boolean => open

export function subscribePoolListOpen(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
