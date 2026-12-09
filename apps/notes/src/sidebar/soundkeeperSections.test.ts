import { describe, expect, it } from 'vitest'
import { SOUNDKEEPER_TABS } from '@thockdown/visualizer/soundkeeper/soundkeeperTabs'
import { SOUNDKEEPER_SECTION_ENTRIES } from './soundkeeperSections'

describe('the Soundkeeper section selector', () => {
  it('has one entry per Soundkeeper tab, each with its own id (the buttons are keyed by it)', () => {
    const ids = SOUNDKEEPER_SECTION_ENTRIES.map((entry) => entry.id)
    expect(ids).toEqual(SOUNDKEEPER_TABS.map((tab) => tab.tab))
    expect(new Set(ids).size).toBe(ids.length)
  })
})
