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
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { ButtonGroup } from '@thockdown/interaction/ButtonGroup'
import { FontControls, type FontControlsProps } from '@thockdown/interaction/FontControls'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { SectionRow, SectionSelector } from '@thockdown/interaction/SectionSelector'
import type { UiFontKey } from '@thockdown/look/uiTypography'
import { ChoiceChip, type DockChoice } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { homeOf, primaryTabOf, sectionsOf, type MobileTab, type PrimaryTab, type TabEntry } from './mobileTabList'
import { LIBRARY_SECTIONS, type LibrarySection } from './librarySections'
import { NOTE_SECTIONS, type NoteSection } from './noteSections'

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

const NEW_NOTE: TabEntry<PrimaryTab> = { tab: 'notes', label: 'New note', icon: 'fa-solid fa-plus' }

/** The tab bar. The visualizer has no page here: its button starts it, over everything. While Notes is shown its button makes a new note. */
export function MobileTabSelector({ tab, onChange, onVisualizer, onNewNote }: { tab: MobileTab; onChange: (tab: MobileTab) => void; onVisualizer: () => void; onNewNote: () => void }) {
  const shown = primaryTabOf(tab)
  const cell = (given: TabEntry<PrimaryTab | 'visualizer'>, className = '') => {
    const active = given.tab === shown
    const entry = active && given.tab === 'notes' ? NEW_NOTE : given
    return (
      <button
        key={entry.tab}
        type="button"
        role="tab"
        aria-selected={active}
        aria-label={entry.label}
        className={`toggle-btn notes-mode-button icon-btn btn-glyph${className}${active ? ' is-active' : ''}`}
        onClick={() => { if (entry.tab === 'visualizer') onVisualizer(); else if (entry === NEW_NOTE) onNewNote(); else onChange(homeOf(entry.tab)) }}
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

interface NoteSectionsProps {
  /** What is shown, the one button lit: a list, the open note, or neither while the guide is. */
  shown: NoteSection | 'note' | null
  onSection: (section: NoteSection) => void
  /** To the open note, or else the one last open. */
  onNote: () => void
  /** Whether notes are shown in the Editor or the Reader, which its icon says, a note being open or not. */
  editing: boolean
  onModeSwitch: () => void
  trailing: ReactNode
}

/** Notes' section bar: its lists, then the note: a tap goes to it, a hold switches between the Editor and the Reader. */
export function NoteSections({ shown, onSection, onNote, editing, onModeSwitch, trailing }: NoteSectionsProps) {
  return (
    <SectionSelector
      sections={NOTE_SECTIONS}
      selected={shown === 'note' ? null : shown}
      onSelect={onSection}
      ariaLabel="Notes"
      trailing={[
        <TapHoldButton key="note" hold="confirm" className="mobile-note-mode" label={editing ? 'Open note, in the Editor. Hold for the Reader' : 'Open note, in the Reader. Hold for the Editor'} active={shown === 'note'} onTap={onNote} onHold={onModeSwitch}>
          <span className={`fa-solid ${editing ? 'fa-pen-to-square' : 'fa-tablet-screen-button'}`} aria-hidden="true" />
        </TapHoldButton>,
        <Fragment key="trailing">{trailing}</Fragment>,
      ]}
    />
  )
}

interface LibrarySectionsProps {
  /** What is shown, the one button lit: a list, the open book, or neither while the guide is. */
  shown: LibrarySection | 'book' | null
  onSection: (section: LibrarySection) => void
  /** To the open book, or else the one last open. */
  onBook: () => void
  trailing: ReactNode
}

/** The Library's section bar: its lists, then the book. */
export function LibrarySections({ shown, onSection, onBook, trailing }: LibrarySectionsProps) {
  const isUp = shown === 'book'
  return (
    <SectionSelector
      sections={LIBRARY_SECTIONS}
      selected={shown === 'book' ? null : shown}
      onSelect={onSection}
      ariaLabel="Library"
      trailing={[
        <button key="book" type="button" className={`btn-icon options-chip options-loadout-btn mobile-book-button${isUp ? ' is-active' : ''}`} aria-label="Open book" aria-pressed={isUp} onClick={onBook}>
          <span className="fa-solid fa-tablet-screen-button" aria-hidden="true" />
        </button>,
        <Fragment key="trailing">{trailing}</Fragment>,
      ]}
    />
  )
}

/**
 * The section bar over an open text: its title. A tap puts the buttons there
 * (`children`, given what puts the title back), until a press anywhere else,
 * which still does what it does.
 */
export function OpenTitle({ title, children }: { title: string; children: (showTitle: () => void) => ReactNode }) {
  const [buttonsShown, setButtonsShown] = useState(false)
  useEffect(() => {
    if (!buttonsShown) return undefined
    const onPress = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.notes-sidebar > .sidebar-section-row')) setButtonsShown(false)
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [buttonsShown])
  if (buttonsShown) return children(() => setButtonsShown(false))
  return (
    <div role="button" className="mobile-open-title ui-btn" aria-label={`${title}: show the sections`} onClick={() => setButtonsShown(true)}>
      <span>{title || '\u00a0'}</span>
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
