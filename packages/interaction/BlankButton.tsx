import type { CSSProperties } from 'react'

/** A BLANK: a button's place with nothing in it yet, drawn (`.is-blank`, sidebarFrame.css) and not pressable. */
export function BlankButton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <button
      type="button"
      className={`btn-icon options-chip options-loadout-btn is-blank${className ? ` ${className}` : ''}`}
      style={style}
      disabled
      aria-hidden="true"
      tabIndex={-1}
    />
  )
}
