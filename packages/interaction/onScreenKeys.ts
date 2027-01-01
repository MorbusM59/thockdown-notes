/**
 * KEYS DRAWN ON THE PAGE THAT TYPE INTO A FIELD (the number keys, the phone's
 * thumb keyboard) are part of the field: a press on them is not one outside
 * it, which would leave it (entryFieldOutsidePress.ts). They say so in their
 * markup, so whatever watches for such a press need not know them.
 */

/** On the element that holds the keys. */
export const ON_SCREEN_KEYS = { 'data-on-screen-keys': '' } as const

/** Whether a press landed on such keys. */
export function isOnScreenKeysPress(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-on-screen-keys]') !== null
}

/** On a field that brings up keys of its own (NumberField.tsx), so that no other keyboard comes up for it. */
export const HAS_OWN_KEYS_ATTRIBUTE = 'data-has-own-keys'
