import { SOUNDKEEPER_TABS, type SoundkeeperTab } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'
import type { SectionSelectorEntry } from '@thockdown/interaction/SectionSelector'

/**
 * The Soundkeeper view's section selector: the Soundkeeper app's tabs, in its
 * order. Every entry keeps its OWN id: the selector keys its buttons by id,
 * and entries once shared one, which React could not reconcile, so every
 * section change added buttons.
 */
export const SOUNDKEEPER_SECTION_ENTRIES: ReadonlyArray<SectionSelectorEntry<SoundkeeperTab>> = SOUNDKEEPER_TABS.map(({ tab, label, icon }) => ({ id: tab, label, icon }))
