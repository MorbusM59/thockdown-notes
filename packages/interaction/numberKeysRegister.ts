/**
 * THE NUMBER KEYS' one register: which number field (NumberField.tsx) is being
 * typed into, and whether anything on screen draws keys for it (NumberKeys.tsx).
 *
 * The app decides by what it mounts. While a place that shows the keys is
 * mounted (the phone's info bar), a number field is typed into with them, and
 * the system's own keyboard stays away; where there is none (the desktop), it
 * is an ordinary text field.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react'
import type { NumberKey } from './numberText'

export interface NumberKeysField {
  /** Whether the number may be negative, which gives it a sign key. */
  signed: boolean
  press: (key: NumberKey) => void
  /** Ends the typing and keeps what was typed. */
  leave: () => void
}

let field: NumberKeysField | null = null
let places = 0
const listeners = new Set<() => void>()

function changed(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The keys work on `next` until the returned function is called. */
export function openNumberKeys(next: NumberKeysField): () => void {
  field = next
  changed()
  return () => {
    if (field !== next) return
    field = null
    changed()
  }
}

/** The field being typed into with the number keys, or null. */
export function useNumberKeysField(): NumberKeysField | null {
  return useSyncExternalStore(subscribe, () => field)
}

/** For a place that draws the keys: says that it is there, and returns the field to draw them for. */
export function useNumberKeysPlace(): NumberKeysField | null {
  useLayoutEffect(() => {
    places += 1
    changed()
    return () => {
      places -= 1
      changed()
    }
  }, [])
  return useNumberKeysField()
}

/** Whether a number field is typed into with the number keys here. */
export function useHasNumberKeys(): boolean {
  return useSyncExternalStore(subscribe, () => places > 0)
}

/** Whether a press landed on the keys, which are part of the field they type into: such a press is not one outside it. */
export function isNumberKeysPress(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.number-keys') !== null
}
