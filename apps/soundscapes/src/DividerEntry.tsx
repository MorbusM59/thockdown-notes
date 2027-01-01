import type { ReactNode } from 'react'

/** One entry of a section: its icon and name on the divider that opens it, what there is to say below. Styles: mobile.css. */
export function DividerEntry({ icon, title, children }: {
  /** A Font Awesome class string, or a face of its own; none where the name is icons itself. */
  icon?: ReactNode
  title: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="divider-entry">
      <h3 className="options-subsection-label options-divider-label">
        {icon === undefined ? null : (
          <span className="divider-entry-icon" aria-hidden="true">
            {typeof icon === 'string' ? <span className={icon} /> : icon}
          </span>
        )}
        {title}
      </h3>
      {children}
    </div>
  )
}
