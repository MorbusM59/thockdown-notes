/**
 * A press anywhere but on `field` or the keys that type into it takes the
 * keyboard from it, whatever else the press does. Presses do not move the
 * focus by themselves (focusOwnership.ts).
 */
import { useEffect, type RefObject } from 'react'
import { isOnScreenKeysPress } from './onScreenKeys'

export function useLeaveFieldOnPressOutside(field: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const input = field.current
      if (!input || document.activeElement !== input) return
      if (event.target instanceof Node && input.contains(event.target)) return
      if (isOnScreenKeysPress(event.target)) return
      input.blur()
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [field])
}
