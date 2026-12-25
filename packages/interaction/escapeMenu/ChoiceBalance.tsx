import type { CSSProperties } from 'react'
import type { EscapeMenuCellDetail } from './escapeMenuContract'
import { narrationText, parseNarration } from './narrationMarkup'
import { NarrationSpans } from './NarrationSpans'

/**
 * What a choice brings more of and less of, either side of the choice's own
 * icon: five pills in the host's pill style, the two that hold glyphs as wide
 * as the fuller one needs. The arrows are drawn, so each side says in words
 * which it is.
 */
export function ChoiceBalance({ balance, pillClass }: {
  balance: NonNullable<EscapeMenuCellDetail['balance']>
  pillClass: string
}) {
  const columns = Math.max(1, Math.ceil(Math.max(balance.up.length, balance.down.length) / 2))
  const mark = (icon: string) => (
    <div className={`${pillClass} escape-menu-balance-mark`} aria-hidden="true"><span className={icon} /></div>
  )
  const side = (name: string, glyphs: string[]) => (
    <div className={pillClass} role="img" aria-label={`${name}: ${glyphs.map((glyph) => narrationText(parseNarration(glyph))).join(', ') || 'nothing'}`}>
      <div className="escape-menu-balance-glyphs">
        {glyphs.map((glyph) => <NarrationSpans key={glyph} line={glyph} />)}
      </div>
    </div>
  )
  return (
    <div className="escape-menu-balance" role="status" style={{ '--balance-columns': columns } as CSSProperties}>
      {mark('fa-solid fa-up-long')}
      {side('More', balance.up)}
      {mark(balance.icon)}
      {side('Less', balance.down)}
      {mark('fa-solid fa-down-long')}
    </div>
  )
}
