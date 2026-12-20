import { armPressHold, holdOnSecondaryPress } from '@thockdown/interaction/pressHold'

/**
 * WHICH SONG'S TAGS ARE BEING EDITED (SongTagsPage.tsx's SongTagEditor), or
 * none: set by a hold on a song's card in any list (the pool list, the Songs
 * tab, the desktop's Songs view), and shown in place of the content pane's
 * own content while set. A store rather than component state, because the
 * cards that open it and the app that shows it are far apart. What closes it
 * (the back gesture, another tab or view, another dashboard page) is each
 * app's: `closeSongTags`. A hold on a card while its own song's tags are
 * shown closes them too.
 */
const listeners = new Set<() => void>()
let songId: number | null = null

function set(next: number | null): void {
  if (next === songId) return
  songId = next
  for (const listener of listeners) listener()
}

/** A card's hold: shows `id`'s tags, or closes them when they are already shown. */
export const toggleSongTags = (id: number): void => set(songId === id ? null : id)
export const closeSongTags = (): void => set(null)
export const readSongTagsEdit = (): number | null => songId

export function subscribeSongTagsEdit(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * What a song's CARD carries so a hold on it (a right press on the desktop)
 * shows the song's tags (`toggleSongTags`), whatever its tap does. A press on
 * one of the card's own actions (its hover actions: remove, ...) is that
 * action's, not the card's.
 */
export function songCardHoldProps(songId: number) {
  return {
    'data-secondary-press': 'action' as const,
    onPointerDown: (event: { nativeEvent: PointerEvent; target: EventTarget }) => {
      if (event.target instanceof Element && event.target.closest('.hover-swap-actions')) return
      armPressHold(event.nativeEvent, () => toggleSongTags(songId))
    },
    onContextMenu: (event: { preventDefault: () => void; stopPropagation: () => void; target: EventTarget }) => {
      if (event.target instanceof Element && event.target.closest('.hover-swap-actions')) {
        event.preventDefault()
        return
      }
      holdOnSecondaryPress(event, () => toggleSongTags(songId))
    },
  }
}
