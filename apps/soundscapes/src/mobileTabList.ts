/** The phone's tabs (MobileTabs.tsx draws them) and the one shown, remembered across launches. */

import { SOUNDKEEPER_TABS, type SoundkeeperTab } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'

type SharedTab = Exclude<SoundkeeperTab, 'schedules' | 'soundstages'>
export type MobileTab = SharedTab | NoteTab

/** The two modes the open note is shown in, each a tab of its own. */
export type NoteTab = 'editor' | 'notes'

export const isNoteTab = (tab: MobileTab): tab is NoteTab => tab === 'editor' || tab === 'notes'

/**
 * Soundkeeper's, with the Editor and the Notes (NotesTab.tsx) where its
 * soundstages and schedule are: on the phone those two are pages of the
 * Dashboard (a hold on its dock's soundstage button, and its schedule
 * button), and on the desktop notes are what the rest of the app is.
 */
export const MOBILE_TABS = SOUNDKEEPER_TABS.flatMap((entry): { tab: MobileTab; label: string; icon: string }[] =>
  entry.tab === 'soundstages' ? [{ tab: 'editor', label: 'Editor', icon: 'fa-solid fa-pen-to-square' }]
  : entry.tab === 'schedules' ? [{ tab: 'notes', label: 'Notes', icon: 'fa-solid fa-file-lines' }]
  : [entry])

const TAB_KEY = 'thockdown:mobile-tab'

/** The tab last shown, or the Dashboard (where what plays is picked) on a first launch. */
export function loadTab(): MobileTab {
  try {
    const stored = localStorage.getItem(TAB_KEY)
    return MOBILE_TABS.find((entry) => entry.tab === stored)?.tab ?? 'dashboard'
  } catch {
    return 'dashboard'
  }
}

export function saveTab(tab: MobileTab): void {
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {
    // Storage refused: the tab is simply not remembered.
  }
}
