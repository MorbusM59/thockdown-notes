/** The phone's tabs (MobileTabs.tsx draws them) and the one shown, remembered across launches. */

import { SOUNDKEEPER_TABS, type SoundkeeperTab } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'

type SharedTab = Exclude<SoundkeeperTab, 'schedules'>
export type MobileTab = SharedTab | 'notes'

/**
 * Soundkeeper's, with the Notes (NotesTab.tsx) where its schedule is: on the
 * phone the schedule is a page of the Dashboard (its dock's schedule button),
 * and on the desktop notes are what the rest of the app is.
 */
export const MOBILE_TABS: readonly { tab: MobileTab; label: string; icon: string }[] = SOUNDKEEPER_TABS.map((entry) =>
  entry.tab === 'schedules' ? { tab: 'notes', label: 'Notes', icon: 'fa-solid fa-file-lines' } : entry)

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
