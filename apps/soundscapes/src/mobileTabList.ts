/**
 * WHAT THE PHONE'S TABS SHOW, and the one shown, remembered across launches.
 * The bar on top holds the PRIMARY tabs, the row under it the sections of the
 * one chosen (MobileTabs.tsx draws both). A primary tab without sections is
 * one page, and its row is blank. What is shown is always a page, a
 * `MobileTab`; its primary tab follows from it.
 */

import { SOUNDKEEPER_TABS, type SoundkeeperTab } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'

/** The two modes the open note is shown in, the sections of Notes. */
export type NoteTab = 'editor' | 'notes'

/** The primary tabs of one page each. */
type SinglePage = 'library' | 'layouts' | 'keyboard' | 'options'

export type MobileTab = SoundkeeperTab | NoteTab | SinglePage
export type PrimaryTab = 'soundkeeper' | 'notes' | SinglePage

export const isNoteTab = (tab: MobileTab): tab is NoteTab => tab === 'editor' || tab === 'notes'

export interface TabEntry<Tab> { tab: Tab; label: string; icon: string }

/** Soundkeeper's sections are the desktop's but for the schedules, a page the dashboard's schedule button opens. */
const SECTIONS: Partial<Record<PrimaryTab, readonly TabEntry<MobileTab>[]>> = {
  soundkeeper: SOUNDKEEPER_TABS.filter(({ tab }) => tab !== 'schedules'),
  notes: [
    { tab: 'editor', label: 'Editor', icon: 'fa-solid fa-pen-to-square' },
    { tab: 'notes', label: 'Reader', icon: 'fa-solid fa-glasses' },
  ],
}

export const primaryTabOf = (tab: MobileTab): PrimaryTab =>
  isNoteTab(tab) ? 'notes'
  : SOUNDKEEPER_TABS.some((entry) => entry.tab === tab) ? 'soundkeeper'
  : tab as SinglePage

export const sectionsOf = (primary: PrimaryTab): readonly TabEntry<MobileTab>[] => SECTIONS[primary] ?? []

const TAB_KEY = 'thockdown:mobile-tab'
const NOTE_TAB_KEY = 'thockdown:mobile-note-tab'
const PAGES: readonly MobileTab[] = [...SOUNDKEEPER_TABS.map(({ tab }) => tab), 'editor', 'notes', 'library', 'layouts', 'keyboard', 'options']

function stored(key: string): MobileTab | undefined {
  try {
    const value = localStorage.getItem(key)
    return PAGES.find((tab) => tab === value)
  } catch {
    return undefined
  }
}

/** The page last shown, or the Dashboard (where what plays is picked) on a first launch. */
export const loadTab = (): MobileTab => stored(TAB_KEY) ?? 'dashboard'

/** The mode notes were last shown in. */
export function loadNoteTab(): NoteTab {
  const tab = stored(NOTE_TAB_KEY)
  return tab && isNoteTab(tab) ? tab : 'editor'
}

/** The page a primary tab opens on: Soundkeeper's Dashboard, as on the desktop, and the open note as it was last shown. */
export const homeOf = (primary: PrimaryTab): MobileTab =>
  primary === 'soundkeeper' ? 'dashboard' : primary === 'notes' ? loadNoteTab() : primary

export function saveTab(tab: MobileTab): void {
  try {
    localStorage.setItem(TAB_KEY, tab)
    if (isNoteTab(tab)) localStorage.setItem(NOTE_TAB_KEY, tab)
  } catch {
    // Storage refused: the tab is simply not remembered.
  }
}
