import { describe, expect, it } from 'vitest'

import { choose, currentScreen, enterInterlude } from './core/director'
import { activeGame, type GameSave } from './model/gameState'
import { ENCOUNTER_TRACKS } from './model/encounterOffers'
import { currentEncounter } from './stages/levelProgress'
import { FAME_STAGE_ID } from './stages/ids'
import { levelTrack } from './levelTrack'
import { createdRun, DEPS, freshSave, NOW, stageOf } from './testing/run'

/** Where a stage must stand on the track, stated apart from the code under test. */
function expectedStop(save: GameSave): number | null {
  const stage = stageOf(save)
  if (stage === 'regionSelect') return 0
  if (stage === 'outpost' || stage === 'market') return 1
  if (['encounterSelect', 'hunt', 'combat', 'loot'].includes(stage)) return 1 + Math.min(10, currentEncounter(activeGame(save)))
  return null
}

describe('the level as a line of stops', () => {
  it('has the road, the outpost and ten encounters, and nobody on it before a run sets out', () => {
    const track = levelTrack(freshSave())
    expect(track.stops).toHaveLength(12)
    expect(track.current).toBeNull()
    expect(track.stops.some((stop) => stop.passed)).toBe(false)
  })

  it('follows the run through every screen, never backwards within a level', () => {
    let deepest = 0
    for (const seed of [1, 7, 99, 4242, 31337]) {
      let save = createdRun({ seed })
      const id = activeGame(save)!.id
      let last = -1
      let level = 1
      for (let step = 0; step < 400; step += 1) {
        const game = activeGame(save)
        if (!game || game.id !== id || game.status !== 'active') break
        const track = levelTrack(save)
        const expected = expectedStop(save)
        if (expected !== null) {
          expect(track.current).toBe(expected)
          if (game.level !== level) { level = game.level; last = -1 }
          expect(expected).toBeGreaterThanOrEqual(last)
          last = expected
          deepest = Math.max(deepest, expected)
          // Everything before the current stop is passed, nothing after it is.
          track.stops.forEach((stop, index) => {
            if (index !== expected) expect(stop.passed).toBe(index < expected)
          })
        }
        const next = currentScreen(save, DEPS)?.choices[0]
        if (!next) break
        save = choose(save, next.id, DEPS, NOW).save
      }
    }
    // The walk has to have reached past the first mini boss, or the icons
    // counted around it were never exercised.
    expect(deepest).toBeGreaterThan(6)
  })

  it('shows each open encounter as the track that was followed there, past the mini boss too', () => {
    const run = createdRun()
    const pools = ENCOUNTER_TRACKS.slice(0, 5).map((track) => track.id)
    const save = { ...run, games: run.games.map((game) => ({ ...game, trackedPools: pools, encounterIndex: 7 })) }
    const icons = levelTrack(save).stops.slice(2).map((stop) => stop.icon)
    const [a, b, c, d, e] = ENCOUNTER_TRACKS.map((track) => track.icon)
    expect(icons.slice(0, 6)).toEqual([a, b, c, d, 'tq-icon tq-actors-mini-boss', e])
    expect(icons[8]).toBe('tq-icon tq-actors-mini-boss')
    expect(icons[9]).toBe('tq-icon tq-actors-boss')
  })

  it('leaves the run where it is while a gauge has a screen up over it', () => {
    const save = createdRun()
    const before = levelTrack(save).current
    expect(before).toBe(0)
    expect(levelTrack(enterInterlude(save, FAME_STAGE_ID, DEPS, NOW)).current).toBe(before)
  })
})
