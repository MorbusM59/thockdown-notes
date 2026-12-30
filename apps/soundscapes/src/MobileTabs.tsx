/**
 * THE PHONE'S TABS, in the desktop sidebar's language: the view selector
 * above the sidebar frame (the desktop's `.view-toggle`, sidebarFrame.css),
 * one tab per view. Songs and Soundscapes are the desktop's views; the others
 * are the desktop's options subsections promoted to tabs.
 *
 * The tabs not built yet are placeholders that say so, so the shell's shape
 * can be judged on a device before their content is.
 */
import { MusicDiagnostics } from './MusicDiagnostics'
import { AboutPanel } from '@thockdown/interaction/AboutPanel'
import { AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { ABOUT_LINKS, APP_VERSION, CREDITS, openAboutLink } from './about'
import type { ReactNode } from 'react'
import { FontControls, type FontControlsProps } from '@thockdown/interaction/FontControls'
import { SectionRow, SectionSelector } from '@thockdown/interaction/SectionSelector'
import type { UiFontKey } from '@thockdown/look/uiTypography'
import { MOBILE_TABS, type MobileTab } from './mobileTabList'


export function MobileTabSelector({ tab, onChange }: { tab: MobileTab; onChange: (tab: MobileTab) => void }) {
  return (
    <div className="view-toggle mobile-tab-selector" role="tablist" aria-label="Views">
      {MOBILE_TABS.map((entry) => (
        <button
          key={entry.tab}
          type="button"
          role="tab"
          aria-selected={tab === entry.tab}
          aria-label={entry.label}
          className={`toggle-btn notes-mode-button icon-btn btn-glyph${tab === entry.tab ? ' is-active' : ''}`}
          onClick={() => onChange(entry.tab)}
        >
          <span className={`view-toggle-glyph ${entry.icon}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}

/** The row under the tabs, the desktop's section row. Its six cells are placeholders: no tab has sections yet. */
export function MobileSectionRow() {
  return <SectionRow><SectionSelector sections={[]} selected={null} onSelect={() => {}} ariaLabel="Sections" /></SectionRow>
}

/** The Dashboard's foot: Debugging and About, the desktop's Options > Advanced sections, folded. */
/**
 * The dashboard's OPTIONS page (dashboardPage.ts), opened by the dock's
 * cogwheel in place of the pool list.
 */
export function DashboardOptions({ uiFont, importExport }: { uiFont: FontControlsProps<UiFontKey>; importExport: ReactNode }) {
  return (
    <AccordionGroup>
      <AccordionSection ariaLabel="UI Font" heading="UI Font" iconClass="fa-table-list">
        <FontControls {...uiFont} />
      </AccordionSection>
      <AccordionSection ariaLabel="Import & Export" heading="Import & Export" iconClass="fa-right-left">
        <div className="options-loadout-grid" role="group" aria-label="Import & Export">{importExport}</div>
      </AccordionSection>
      <AccordionSection ariaLabel="Debugging" heading="Debugging" iconClass="fa-bug">
        <MusicDiagnostics />
      </AccordionSection>
      <AccordionSection ariaLabel="About" heading="About" iconClass="fa-circle-info">
        <AboutPanel appName="Thockdown Soundkeeper" version={APP_VERSION} links={ABOUT_LINKS} credits={CREDITS} openLink={openAboutLink} />
      </AccordionSection>
    </AccordionGroup>
  )
}
