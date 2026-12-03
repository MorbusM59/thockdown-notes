import { describe, expect, it } from 'vitest'
import { readDashboardPage, showDashboardPage, toggleDashboardPage } from './dashboardPage'

describe('dashboardPage', () => {
  it('opens on the pool list and returns there when a dashboard page is toggled closed', () => {
    expect(readDashboardPage()).toBe('songs')
    showDashboardPage('options')
    expect(readDashboardPage()).toBe('options')
    toggleDashboardPage('options')
    expect(readDashboardPage()).toBe('songs')
  })

  it('toggles the song set and soundscape pane from the dashboard', () => {
    showDashboardPage('choices')
    expect(readDashboardPage()).toBe('choices')
    toggleDashboardPage('choices')
    expect(readDashboardPage()).toBe('songs')
  })
})
