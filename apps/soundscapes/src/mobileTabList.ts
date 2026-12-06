/** The phone's tabs (MobileTabs.tsx draws them) and the one shown, remembered across launches. */

import { SOUNDKEEPER_TABS, type SoundkeeperTab } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'

export const MOBILE_TABS = SOUNDKEEPER_TABS

export type MobileTab = SoundkeeperTab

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
