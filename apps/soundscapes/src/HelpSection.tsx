import type { ReactElement } from 'react'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { DividerEntry } from './DividerEntry'

export type HelpEntry = readonly [icon: string | ReactElement, title: string, body: string]

/** One section of a tab's help (DashboardHelp.tsx, NotesHelp.tsx): an entry for each thing it explains. */
export function HelpSection({ heading, entries }: { heading: string; entries: readonly HelpEntry[] }) {
  return (
    <OptionsFixedSection heading={heading} iconClass="fa-circle-question">
      {entries.map(([icon, title, body]) => (
        <DividerEntry key={title} icon={typeof icon === 'string' ? `fa-solid ${icon}` : icon} title={title}>
          <p>{helpBody(body)}</p>
        </DividerEntry>
      ))}
    </OptionsFixedSection>
  )
}

/**
 * A help paragraph's body: one line per interaction, split on newlines, a
 * line opening with "***Tap:***" (bold and italic, as in Markdown) naming the
 * interaction it describes.
 */
function helpBody(body: string) {
  return body.split('\n').map((line, index) => {
    const interaction = /^\*\*\*([^*]+):\*\*\*\s*([\s\S]*)$/.exec(line)
    return (
      <span key={index}>
        {index > 0 ? <br /> : null}
        {interaction ? <><strong><em>{interaction[1]}:</em></strong> {interaction[2]}</> : line}
      </span>
    )
  })
}
