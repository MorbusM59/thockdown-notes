/**
 * A filter field is LEFT by a press anywhere outside it. The app keeps
 * focus where it is on a press (focusOwnership.ts: a press never moves the
 * keyboard), so without this a field stays focused after the reader has
 * moved on.
 * Leaving it unmounted ends its edit too (`endPoolFilterEdit`), so the song
 * list and playback never disagree once no field is being typed in.
 */

import { useEffect, type RefObject } from 'react'
import { isOnScreenKeysPress } from '@thockdown/interaction/onScreenKeys'
import { endPoolFilterEdit } from './poolFilterDraft'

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
    return () => {
      window.removeEventListener('pointerdown', onPress, true)
      endPoolFilterEdit()
    }
  }, [field])
}
