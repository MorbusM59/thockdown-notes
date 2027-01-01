/** THE "123", the first button of whatever bar is above the keys: the Editor's context bar, a text field's, the Keyboard tab's presets. */
import { useRef } from 'react'
import { ON_SCREEN_KEYS } from '@thockdown/interaction/onScreenKeys'
import { RowButton } from './KeyboardButtonRow'
import { useKeyPageButton } from './keyPage'
import { useTakesTouch } from './takeTouch'

/** For a row that is none of KeyboardButtonRow.tsx's, which have it by `useKeyPageButton`. */
export function KeyPageButton() {
  const ref = useRef<HTMLDivElement | null>(null)
  useTakesTouch(ref)
  return <div ref={ref} className="mobile-key-page" {...ON_SCREEN_KEYS}><RowButton {...useKeyPageButton()} /></div>
}
