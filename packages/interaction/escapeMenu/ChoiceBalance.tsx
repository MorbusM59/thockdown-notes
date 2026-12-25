import type { EscapeMenuCellDetail } from './escapeMenuContract'
import { NarrationSpans } from './NarrationSpans'

/**
 * What a choice brings more of and less of, either side of the two carets:
 * the exchange preview's layout. The carets are drawn, so each side says in
 * words which it is.
 */
export function ChoiceBalance({ balance }: { balance: NonNullable<EscapeMenuCellDetail['balance']> }) {
  return (
    <div className="escape-menu-balance">
      <div role="group" aria-label="More"><NarrationSpans line={balance.up} /></div>
      <div className="escape-menu-swap-icons" aria-hidden="true">
        <span className="fa-solid fa-caret-up" />
        <span className="fa-solid fa-caret-down" />
      </div>
      <div role="group" aria-label="Less"><NarrationSpans line={balance.down} /></div>
    </div>
  )
}
