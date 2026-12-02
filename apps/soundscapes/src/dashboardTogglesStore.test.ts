import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadDashboardTogglesVisible, saveDashboardTogglesVisible } from './preferencesStore'

describe('dashboard quick-access row visibility', () => {
  const values = new Map<string, string>()

  beforeEach(() => {
    values.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts visible and restores the saved visibility', () => {
    expect(loadDashboardTogglesVisible()).toBe(true)
    saveDashboardTogglesVisible(false)
    expect(loadDashboardTogglesVisible()).toBe(false)
    saveDashboardTogglesVisible(true)
    expect(loadDashboardTogglesVisible()).toBe(true)
  })
})
