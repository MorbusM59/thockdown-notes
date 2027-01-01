/**
 * THE PHONE'S TABS, in the desktop sidebar's language: the view selector
 * above the sidebar frame (the desktop's `.view-toggle`, sidebarFrame.css)
 * is the tab bar, the section bar below it has the sections of the one
 * chosen. Which there are is mobileTabList.ts's.
 */
import { LibraryFolderOptions } from './LibraryFolderOptions'
import { MusicDiagnostics } from './MusicDiagnostics'
import { AboutPanel } from '@thockdown/interaction/AboutPanel'
import { AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { ABOUT_LINKS, APP_VERSION, CREDITS, openAboutLink } from './about'
import type { ReactNode } from 'react'
import { ButtonGroup } from '@thockdown/interaction/ButtonGroup'
import { FontControls, type FontControlsProps } from '@thockdown/interaction/FontControls'
import { SectionRow, SectionRowBlanks, SectionSelector } from '@thockdown/interaction/SectionSelector'
import type { UiFontKey } from '@thockdown/look/uiTypography'
import { ChoiceChip, type DockChoice } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { homeOf, primaryTabOf, sectionsOf, type MobileTab, type PrimaryTab, type TabEntry } from './mobileTabList'

const PRIMARY_TABS: readonly TabEntry<PrimaryTab | 'visualizer'>[] = [
  { tab: 'soundkeeper', label: 'Soundkeeper', icon: 'td-glyph td-glyph-soundkeeper' },
  { tab: 'visualizer', label: 'Visualizer', icon: 'fa-solid fa-eye' },
  { tab: 'notes', label: 'Notes', icon: 'fa-solid fa-file-lines' },
  { tab: 'library', label: 'Library', icon: 'fa-solid fa-book' },
]
/** The bar's right end is the desktop's block of three: a split cell, then a whole one (sidebarFrame.css). */
const SPLIT_TABS: readonly TabEntry<PrimaryTab>[] = [
  { tab: 'layouts', label: 'Layouts', icon: 'fa-solid fa-rectangle-list' },
  { tab: 'keyboard', label: 'Keyboard', icon: 'fa-solid fa-keyboard' },
]
const LAST_TAB: TabEntry<PrimaryTab> = { tab: 'options', label: 'Options', icon: 'fa-solid fa-gear' }

/** The tab bar. The visualizer has no page here: its button starts it, over everything. */
export function MobileTabSelector({ tab, onChange, onVisualizer }: { tab: MobileTab; onChange: (tab: MobileTab) => void; onVisualizer: () => void }) {
  const shown = primaryTabOf(tab)
  const cell = (entry: TabEntry<PrimaryTab | 'visualizer'>, className = '') => {
    const active = entry.tab === shown
    return (
      <button
        key={entry.tab}
        type="button"
        role="tab"
        aria-selected={active}
        aria-label={entry.label}
        className={`toggle-btn notes-mode-button icon-btn btn-glyph${className}${active ? ' is-active' : ''}`}
        onClick={() => { if (entry.tab === 'visualizer') onVisualizer(); else onChange(homeOf(entry.tab)) }}
      >
        <span className={`view-toggle-glyph ${entry.icon}`} aria-hidden="true" />
      </button>
    )
  }
  return (
    <div className="view-toggle mobile-tab-selector" role="tablist" aria-label="Views">
      {PRIMARY_TABS.map((entry) => cell(entry))}
      <div className="view-toggle-trio">
        <div className="view-toggle-split">{SPLIT_TABS.map((entry) => cell(entry, ' view-toggle-half'))}</div>
        {cell(LAST_TAB, ' view-toggle-whole')}
      </div>
    </div>
  )
}

/** The section bar, the desktop's SectionRow: the sections of the tab chosen, blank where it has none, `trailing` in its last cell, or `children`, what a tab has there instead. */
export function MobileSectionRow({ tab, onChange, trailing, children }: { tab: MobileTab; onChange: (tab: MobileTab) => void; trailing: ReactNode; children: ReactNode }) {
  const sections = sectionsOf(primaryTabOf(tab)).map(({ tab: id, label, icon }) => ({ id, label, icon }))
  return <SectionRow>{children ?? <SectionSelector sections={sections} selected={tab} onSelect={onChange} ariaLabel="Sections" trailing={trailing} />}</SectionRow>
}

interface NoteModesProps {
  editing: boolean
  onEditing: () => void
  landscape: boolean
  /** null while there is no note to turn. */
  onLandscape: (() => void) | null
  keyboard: boolean
  /** null while nothing could be typed on it. */
  onKeyboard: (() => void) | null
  trailing: ReactNode
}

/** Notes' section bar: what turns the screen on its side for the open note, what switches the Editor on, the Reader being what shows without it, and what puts the thumb keyboard in the Editor's dock. */
export function NoteModes({ editing, onEditing, landscape, onLandscape, keyboard, onKeyboard, trailing }: NoteModesProps) {
  const button = 'btn-icon options-chip options-loadout-btn'
  return (
    <div className="options-loadout-grid" role="group" aria-label="Note">
      <button type="button" className={`${button}${landscape ? ' is-active' : ''}${onLandscape ? '' : ' is-dimmed'}`} aria-label="Landscape" aria-pressed={landscape} aria-disabled={!onLandscape} onClick={() => onLandscape?.()}>
        <span className="fa-solid fa-mobile-screen mobile-landscape-glyph" aria-hidden="true" />
      </button>
      <button type="button" className={`${button}${editing ? ' is-active' : ''}`} aria-label="Editor" aria-pressed={editing} onClick={onEditing}>
        <span className="fa-solid fa-pen-to-square" aria-hidden="true" />
      </button>
      <button type="button" className={`${button}${keyboard ? ' is-active' : ''}${onKeyboard ? '' : ' is-dimmed'}`} aria-label="Keyboard" aria-pressed={keyboard} aria-disabled={!onKeyboard} onClick={() => onKeyboard?.()}>
        <span className="fa-solid fa-keyboard" aria-hidden="true" />
      </button>
      <SectionRowBlanks filled={4} />
      {trailing}
    </div>
  )
}

/** The Layouts tab's section row, as on the desktop: the layouts of the mode in force, then the switch to the other. */
export function FactoryLayouts({ looks, modeSwitch }: { looks: readonly DockChoice[]; modeSwitch: DockChoice }) {
  return (
    <div className="options-loadout-grid" role="group" aria-label="Layouts">
      <ButtonGroup span={looks.length}>{looks.map((look) => <ChoiceChip key={look.id} choice={look} />)}</ButtonGroup>
      <ChoiceChip choice={modeSwitch} />
    </div>
  )
}

/**
 * The bar under the Layouts tab: the layout in force, where a preset is managed
 * (the Keyboard tab's KeyboardPresetBar). The phone's layouts are all as
 * shipped, so there is nothing to do to one yet.
 */
export function LayoutBar({ look }: { look: DockChoice }) {
  return (
    <SectionRow>
      <div className="options-curve-rows options-dock-rows">
        <div className="options-curve-row preset-dock-row is-only-named">
          <span className="options-curve-cell options-curve-display options-dock-entry-icon">{look.face}</span>
          <span className="options-curve-cell options-curve-display options-dock-entry-name">{look.label}</span>
        </div>
      </div>
    </SectionRow>
  )
}

/** The Options tab. */
export function OptionsPage({ uiFont, importExport }: { uiFont: FontControlsProps<UiFontKey>; importExport: ReactNode }) {
  return (
    <AccordionGroup>
      <AccordionSection ariaLabel="UI Font" heading="UI Font" iconClass="fa-table-list">
        <FontControls {...uiFont} />
      </AccordionSection>
      <AccordionSection ariaLabel="Library Folder" heading="Library Folder" iconClass="fa-book">
        <LibraryFolderOptions />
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
