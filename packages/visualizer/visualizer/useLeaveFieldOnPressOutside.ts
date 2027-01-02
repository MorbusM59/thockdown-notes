/**
 * The song filter's field is left by a press anywhere outside it, and leaving
 * it unmounted ends its edit too (`endPoolFilterEdit`), so the song
 * list and playback never disagree once no field is being typed in.
 */

import { useEffect, type RefObject } from 'react'
import { useLeaveFieldOnPressOutside as useLeaveField } from '@thockdown/interaction/useLeaveFieldOnPressOutside'
import { endPoolFilterEdit } from './poolFilterDraft'

export function useLeaveFieldOnPressOutside(field: RefObject<HTMLInputElement | null>): void {
  useLeaveField(field)
  useEffect(() => endPoolFilterEdit, [])
}
