import { SOUNDKEEPER_TABS, type SoundkeeperTab } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'
import { isSoundkeeperSection } from '../shared/sidebarSections'
import type { SectionSelectorEntry } from './SectionSelector'

/**
 * The Soundkeeper view's section selector: the Soundkeeper app's tabs, in its
 * order. The tabs the desktop does not draw yet are shown and greyed out, so
 * the view has its final shape. Every entry keeps its OWN id: the selector
 * keys its buttons by id, and greyed entries once shared one, which React
 * could not reconcile, so every section change added buttons.
 */
export const SOUNDKEEPER_SECTION_ENTRIES: ReadonlyArray<SectionSelectorEntry<SoundkeeperTab>> = SOUNDKEEPER_TABS.map(({ tab, label, icon }) => (
  isSoundkeeperSection(tab) ? { id: tab, label, icon } : { id: tab, label, icon, disabled: true }
))
