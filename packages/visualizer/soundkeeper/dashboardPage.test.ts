import { describe, expect, it } from 'vitest'
import { readDashboardPage, readDockFolds, setDockFolds, showDashboardPage, toggleDashboardPage, closeDockFolds } from './dashboardPage'

describe('dashboardPage', () => {
  it('opens on the pool list and returns there when a dashboard page is toggled closed', () => {
    expect(readDashboardPage()).toBe('songs')
    showDashboardPage('timer')
    expect(readDashboardPage()).toBe('timer')
    toggleDashboardPage('timer')
    expect(readDashboardPage()).toBe('songs')
  })

  it('opens one selection pane at a time', () => {
    toggleDashboardPage('sets')
    toggleDashboardPage('soundscapes')
    expect(readDashboardPage()).toBe('soundscapes')
    toggleDashboardPage('soundscapes')
    expect(readDashboardPage()).toBe('songs')
  })

  it('opens the dock\'s rows of choices one by one and closes them together', () => {
    setDockFolds({ stages: true })
    expect(readDockFolds()).toEqual({ stages: true, presets: false, pool: 'line' })
    setDockFolds({ presets: true, pool: 'fields' })
    closeDockFolds()
    expect(readDockFolds()).toEqual({ stages: false, presets: false, pool: 'line' })
  })

  it('keeps the same folds object when nothing changes, so subscribers do not re-render', () => {
    const before = readDockFolds()
    closeDockFolds()
    expect(readDockFolds()).toBe(before)
  })
})
