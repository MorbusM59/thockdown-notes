/**
 * WHICH PAGE THE THUMB KEYBOARD'S LETTER KEYS ARE AT: the letters, or the
 * numbers and symbols. Apart from the keyboard, since what turns it is the
 * "123" of the bar above the keys (KeyPageButton.tsx), or a section of the key
 * bar given to it. There is one keyboard at a time, and each begins at the
 * letters.
 */
import { useSyncExternalStore } from 'react'
import { barKey, PAGE_KEY } from './keyBar'
import type { PageName } from './keyboardKeys'

let page: PageName = 'letters'
const listeners = new Set<() => void>()

function show(next: PageName): void {
  if (next === page) return
  page = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** As it is now: two presses can come before one render, and each types by what the one before it left. */
export const readKeyPage = (): PageName => page
export const useKeyPage = (): PageName => useSyncExternalStore(subscribe, readKeyPage)
export const turnKeyPage = (): void => show(page === 'letters' ? 'symbols' : 'letters')
export const showLetters = (): void => show('letters')

/** The button in a row of KeyboardButtonRow.tsx. */
export function useKeyPageButton() {
  const { name, face } = barKey(PAGE_KEY)
  return { label: name, face, active: useKeyPage() !== 'letters', onTap: turnKeyPage }
}
