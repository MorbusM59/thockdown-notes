/**
 * One value of `nowPlaying.ts` for a component, which renders again only when
 * that value changes. `select` returns something held there (a field, or a
 * primitive worked out from one), never a new object. The actions are read
 * when they are used (`readNowPlaying().selectSlot(...)`), so they need none
 * of this.
 */
import { useSyncExternalStore } from 'react'
import { readNowPlaying, subscribeNowPlaying, type NowPlaying } from './nowPlaying'

export function useNowPlaying<T>(select: (now: NowPlaying) => T): T {
  return useSyncExternalStore(subscribeNowPlaying, () => select(readNowPlaying()))
}
