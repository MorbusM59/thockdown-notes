import { describe, expect, it } from 'vitest'
import { readDashboardPage, readDockFolds, setDockFolds, showDashboardPage, toggleDashboardPage, toggleDockStages } from './dashboardPage'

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

  it('gives the bottom row to the soundstages, and back to the play button', () => {
    expect(readDockFolds().bottom).toBe('playback')
    toggleDockStages()
    expect(readDockFolds().bottom).toBe('soundstages')
    toggleDockStages()
    expect(readDockFolds().bottom).toBe('playback')
  })

  it('keeps the same folds object when nothing changes, so subscribers do not re-render', () => {
    const before = readDockFolds()
    setDockFolds({ bottom: 'playback' })
    expect(readDockFolds()).toBe(before)
  })
})
