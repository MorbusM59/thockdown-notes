/**
 * WHERE A NAME IN A DOCK IS TYPED when the dock has a bar that can hold the
 * field (the phone's context bar, InfoBar.tsx): in that bar, so that the keys
 * below it may cover the rest of the dock. Where no such bar is mounted (the
 * desktop), a name is typed in its own place (DockEntryRow.tsx).
 */
import { useSyncExternalStore } from 'react'

let place: HTMLElement | null = null
const listeners = new Set<() => void>()

/** The bar's `ref` for the element that takes the field in. */
export function setBarFieldPlace(next: HTMLElement | null): void {
  place = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useBarFieldPlace = (): HTMLElement | null => useSyncExternalStore(subscribe, () => place)
