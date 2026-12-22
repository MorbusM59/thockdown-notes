import { describe, expect, it } from 'vitest'
import cases from './playPresetCases.json'
import { matchSlot, settingsOf, slotsOf, snapshotOf, writeSlot, type PlayPresetFacts } from './playPresetSlots'

/** A case's facts (volumes as whole percents, as Java takes them) as an app's current settings. */
function factsOf(raw: Record<string, unknown>): PlayPresetFacts {
  const { music, ambience, ...rest } = raw as Record<string, unknown> & { music: number; ambience: number }
  return { ...(rest as unknown as Omit<PlayPresetFacts, 'musicVolume' | 'soundscapeVolume'>), musicVolume: music / 100, soundscapeVolume: ambience / 100 }
}

describe('the shared cases (playPresetCases.json, also run by ListeningPresetsTest.java)', () => {
  it('reads a stored list as six slots', () => {
    for (const c of cases.read) expect(slotsOf(c.stored).map((slot) => slot?.id ?? null)).toEqual(c.ids)
  })

  it('takes a snapshot in the canonical form', () => {
    for (const c of cases.snapshot) expect(snapshotOf(factsOf(c.facts))).toStrictEqual(c.settings)
  })

  it('finds the slot whose settings are the current ones', () => {
    for (const c of cases.match) {
      let slots = slotsOf([])
      c.slots.forEach((facts, index) => {
        if (facts) slots = writeSlot(slots, index, snapshotOf(factsOf(facts)), `id-${index}`)
      })
      expect(matchSlot(slots, snapshotOf(factsOf(c.current))), c.about).toBe(c.active)
    }
  })

  it('writes into a slot, keeping a filled slot\'s id and giving an empty one a new id', () => {
    for (const c of cases.write) {
      const written = { music: 9 } as never
      const slots = writeSlot(slotsOf(c.stored), c.index, written, 'new')
      expect(slots.map((slot) => slot?.id ?? null)).toEqual(c.ids)
      if (c.index >= 0 && c.index < 6) expect(slots[c.index]!.settings).toEqual(written)
    }
  })
})

describe('settingsOf', () => {
  it('reads a stored preset as exactly what a snapshot holds, and a snapshot as itself', () => {
    for (const c of cases.snapshot) {
      const settings = snapshotOf(factsOf(c.facts))
      expect(settingsOf(settings as never)).toStrictEqual(settings)
    }
    expect(settingsOf({ activeSetIds: ['x', 2, 1.5], filter: 'no', tagFilters: [{ kind: 'nope', name: 'a' }], libraryChoice: ['folder'], music: 250, ambience: -3, musicOn: 0, junk: {} } as never)).toStrictEqual({
      activeSetIds: [2],
      filter: { query: '', enabled: false },
      playMode: 'mix',
      stage: '',
      scene: '',
      music: 100,
      ambience: 0,
      musicOn: true,
      sceneOn: true,
    })
  })
})
