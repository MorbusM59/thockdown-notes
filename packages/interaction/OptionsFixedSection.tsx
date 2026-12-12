import type { ReactNode } from 'react'

/**
 * An options subsection that is always open: the same heading and body as an
 * `AccordionSection`, with no fold arrow and nothing to click. For the bars a
 * section leads with (the factory presets, the quick toggles), which are
 * reached for too often to sit behind a fold, and every section of the phone's
 * tabs that has nothing to fold against. Not part of the options search, so
 * it steps aside while one is in force (`hiddenWhileSearching`).
 *
 * HEADLESS when it has no `heading`: the body alone, as a block that leads
 * its section before any heading (About's version and links). It then names
 * itself to assistive technology through `ariaLabel`.
 */
export function OptionsFixedSection({
  heading,
  iconClass,
  ariaLabel,
  className,
  hiddenWhileSearching = false,
  children,
}: {
  className?: string
  hiddenWhileSearching?: boolean
  children: ReactNode
} & ({ heading: string; iconClass: string; ariaLabel?: undefined } | { heading?: undefined; iconClass?: undefined; ariaLabel: string })) {
  return (
    <section
      className={`options-section sidebar-options-section${className ? ` ${className}` : ''}`}
      aria-label={heading ?? ariaLabel}
      data-options-search-hidden={hiddenWhileSearching ? '' : undefined}
    >
      <div className={`sidebar-options-accordion${heading === undefined ? ' is-headerless' : ''}`}>
        {heading !== undefined ? (
          <div className="sidebar-options-section-heading is-fixed">
            <span className={`fa-solid ${iconClass}`} aria-hidden="true" />
            {heading}
          </div>
        ) : null}
        <div className="sidebar-options-accordion-body">{children}</div>
      </div>
    </section>
  )
}
