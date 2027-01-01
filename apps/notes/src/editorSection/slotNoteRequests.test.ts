import { describe, expect, it } from 'vitest'
import { createSlotNoteRequests } from './slotNoteRequests'

describe('which note a slot is to show', () => {
  it('is the latest asked for, and an earlier request changes nothing', () => {
    const slot = createSlotNoteRequests()
    const slow = slot.begin('slow')
    const fast = slot.begin('fast')
    fast.complete()
    expect(slow.isCurrent()).toBe(false)
    slow.complete()
    slow.abandon()
    expect(slot.wants('fast')).toBe(true)
    expect(slot.isPending()).toBe(false)
  })

  it('is still the note it had when the next one could not be shown', () => {
    const slot = createSlotNoteRequests()
    slot.begin('here').complete()
    const missing = slot.begin('missing')
    expect(slot.wants('here')).toBe(false)
    missing.abandon()
    expect(slot.wants('here')).toBe(true)
  })

  it('is none once the slot was emptied, whatever is still loading', () => {
    const slot = createSlotNoteRequests()
    const loading = slot.begin('loading')
    slot.begin(null).complete()
    expect(loading.isCurrent()).toBe(false)
    expect(slot.wants('loading')).toBe(false)
  })
})
