import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type SectionSelectorEntry<Id extends string> = { id: Id; label: string; icon: string; disabled?: boolean }

/** A cell kept empty and invisible in the middle of a row, so the sections after it keep their place. */
export const SECTION_SELECTOR_GAP = null

/** How many cells a selector row has, whatever number of sections it holds. */
const SECTION_SELECTOR_CELLS = 6

/**
 * A SECTION ROW: the framed row of low buttons a section selector, or any
 * other one row of buttons, stands in (sidebarFrame.css). It holds one
 * `.options-loadout-grid`, six cells wide unless that sets
 * `--section-row-cells`.
 */
export function SectionRow({ children }: { children: ReactNode }) {
  return <div className="sidebar-section-row">{children}</div>
}

/**
 * A SECTION SELECTOR: one row of six cells at the top of a sidebar view (in a `SectionRow`),
 * exactly one section of it active, choosing what the view shows below. Icons
 * only, the section's name in the tooltip. A view with fewer than six
 * sections leaves its remaining cells blank (drawn, and not pressable), so
 * every view's selector is the same row. A `SECTION_SELECTOR_GAP` in
 * `sections` is a cell drawn with `visibility: hidden`, holding its place in
 * the row. A `disabled` section is drawn greyed out and cannot be pressed.
 *
 * `buttonProps` adds to one section's button what only that section has (the
 * Notes view's Trash section is also emptied from its button).
 */
export function SectionSelector<Id extends string>({
  sections,
  selected,
  onSelect,
  ariaLabel,
  buttonProps,
}: {
  sections: ReadonlyArray<SectionSelectorEntry<Id> | typeof SECTION_SELECTOR_GAP>
  selected: Id | null
  onSelect: (section: Id) => void
  ariaLabel: string
  buttonProps?: (section: Id) => ButtonHTMLAttributes<HTMLButtonElement> & { 'data-secondary-press'?: 'action' | 'none' } | undefined
}) {
  return (
    <div className="options-loadout-grid options-section-selector-grid" role="radiogroup" aria-label={ariaLabel}>
      {sections.map((entry, index) => {
        if (entry === SECTION_SELECTOR_GAP) return <SectionRowGap key={`gap-${index}`} />
        const { id, label, icon, disabled } = entry
        const { className: extraClassName, ...extra } = buttonProps?.(id) ?? {}
        return (
          <button
            key={id}
            type="button"
            role="radio"
            className={`btn-icon options-chip options-loadout-btn${selected === id ? ' is-active' : ''}${extraClassName ? ` ${extraClassName}` : ''}`}
            data-tooltip={label}
            aria-label={label}
            aria-checked={selected === id}
            disabled={disabled}
            onClick={() => onSelect(id)}
            {...extra}
          >
            <span className={icon} aria-hidden="true" />
          </button>
        )
      })}
      <SectionRowBlanks filled={sections.length} />
    </div>
  )
}

/** The blank cells that fill a section row up to its last (drawn, not pressable), after the `filled` ones. */
export function SectionRowBlanks({ filled, cells = SECTION_SELECTOR_CELLS }: { filled: number; cells?: number }) {
  return (
    <>
      {Array.from({ length: Math.max(0, cells - filled) }, (_, index) => (
        <SectionRowBlank key={`blank-${index}`} />
      ))}
    </>
  )
}

/** One blank cell of a section row: drawn, not pressable (the fill after a row's last section). */
function SectionRowBlank() {
  return (
    <button
      type="button"
      className="btn-icon options-chip options-loadout-btn is-blank"
      disabled
      aria-hidden="true"
      tabIndex={-1}
    />
  )
}

/**
 * One hidden cell of a section row: drawn with `visibility: hidden`, so it
 * keeps its place and the cells after it keep theirs (the Images view's
 * selector, Find's empty cells).
 */
export function SectionRowGap() {
  return (
    <button
      type="button"
      className="btn-icon options-chip options-loadout-btn"
      style={{ visibility: 'hidden' }}
      disabled
      aria-hidden="true"
      tabIndex={-1}
    />
  )
}
