// WHAT A RUN IS HELD TO between its first screen and its last: which one can
// be continued, what its health may do, and that its seed says all of it.

import { describe, expect, it } from 'vitest'

import { THOCKQUEST, catalogFor } from '../content'
import { buildContext, choose, currentScreen, enterEntryScreen } from '../core/director'
import { createSeed } from '../core/rng'
import { DROP_PREFIX, dropEffects } from '../stages/carry'
import { monsterFor } from '../stages/encounter'
import { DEPS, NOW, createdRun, withVectors } from '../testing/run'
import { INJURED_BELOW } from './health'
import {
  activeGame, applyEffects, emptySave, heldModifiers, profileOf, resumableGame, trueModeCostsProgress, withTrueMode,
  type GameRecord, type GameSave,
} from './gameState'

const patchGame = (save: GameSave, patch: Partial<GameRecord>): GameSave => ({
  ...save,
  games: save.games.map((game) => (game.id === save.activeGameId ? { ...game, ...patch } : game)),
})

const startAnother = (save: GameSave): GameSave =>
  choose(enterEntryScreen(save, DEPS, NOW), 'welcome:start', DEPS, NOW).save

const choiceIds = (save: GameSave) => currentScreen(save, DEPS)?.choices.map((choice) => choice.id) ?? []

describe('which run can be continued', () => {
  it('is never one given up for another', () => {
    const first = applyEffects(createdRun(), [{ kind: 'grantGold', units: 60 }], THOCKQUEST, NOW)
    const firstId = activeGame(first)!.id
    const second = startAnother(first)

    const old = second.games.find((game) => game.id === firstId)!
    expect([old.status, old.endedReason]).toEqual(['over', 'retired'])
    // It counts as ended, with what it had reached.
    expect(second.profile.gamesEnded).toBe(first.profile.gamesEnded + 1)
    expect(second.profile.bestFame).toBeGreaterThan(first.profile.bestFame)

    const dead = applyEffects(second, [{ kind: 'endGame', reason: 'defeat' }], THOCKQUEST, NOW)
    expect(resumableGame(dead)).toBeNull()
  })

  it('leaves nothing of a run that was over behind when the next one starts', () => {
    const first = createdRun()
    const firstId = activeGame(first)!.id
    const dead = applyEffects(first, [{ kind: 'endGame', reason: 'defeat' }], THOCKQUEST, NOW)
    // Its ending screen still reads it.
    expect(activeGame(dead)?.id).toBe(firstId)

    const second = startAnother(dead)
    expect(second.games.map((game) => game.id)).toEqual([second.activeGameId])
    expect([...second.holdings, ...second.outcomes].filter((row) => row.gameId === firstId)).toEqual([])
    expect(second.profile).toEqual({ ...dead.profile, gamesStarted: dead.profile.gamesStarted + 1 })
  })

  it('is none that was played in free mode, once true mode is on', () => {
    // A save written before starting a run gave up the last one holds two.
    const run = createdRun()
    const older = { ...activeGame(run)!, id: 'older' }
    const strict = withTrueMode({ ...run, games: [older, ...run.games] }, true)
    expect(resumableGame(strict)).toBeNull()
    expect(strict.holdings).toEqual([])
  })

  it('decides whether true mode costs progress by every run it discards', () => {
    const run = createdRun()
    expect(trueModeCostsProgress(run)).toBe(false)
    // An older run eight levels in, behind a dead one that is current.
    const older = { ...activeGame(run)!, id: 'older', level: 8 }
    expect(trueModeCostsProgress({ ...patchGame(run, { status: 'over' }), games: [older, ...run.games] })).toBe(true)
  })

  it('is not one whose character was never finished', () => {
    expect(resumableGame(startAnother(createdRun()))).toBeNull()
  })
})

describe('opening a save whose screens cannot be drawn', () => {
  const run = createdRun()
  const damaged: Record<string, GameSave> = {
    'an unknown stage': { ...run, director: { ...run.director, stack: [{ stageId: 'gone', state: {} }] } },
    'an unknown stage below a good one': {
      ...run,
      director: { ...run.director, stack: [{ stageId: 'gone', state: {} }, ...run.director.stack] },
    },
    'the entry screen over an unknown stage': {
      ...run,
      director: { ...run.director, stack: [{ stageId: 'gone', state: {} }, { stageId: 'welcome', state: { hasSuspendedRun: true } }] },
    },
  }

  it.each(Object.keys(damaged))('goes on at the encounter hub: %s', (name) => {
    const opened = enterEntryScreen(damaged[name], DEPS, NOW)
    expect(choiceIds(opened)).toContain('welcome:continue')
    const back = choose(opened, 'welcome:continue', DEPS, NOW).save
    expect(back.director.stack).toHaveLength(1)
    expect(choiceIds(back).length).toBeGreaterThan(0)
    expect(activeGame(back)?.id).toBe(run.activeGameId)
  })

  it('does not go on with no run at all', () => {
    const opened = enterEntryScreen({ ...run, games: [], activeGameId: null }, DEPS, NOW)
    expect(choiceIds(opened)).not.toContain('welcome:continue')
  })

  it('leaves a save it can draw exactly where it was', () => {
    const opened = enterEntryScreen(run, DEPS, NOW)
    expect(choose(opened, 'welcome:continue', DEPS, NOW).save.director).toEqual(run.director)
    expect(enterEntryScreen(opened, DEPS, NOW)).toBe(opened)
  })
})

describe('the seed', () => {
  it('and the choices are the whole run, whatever the dice did before it', () => {
    const run = createdRun({ seed: 11 })
    const seed = activeGame(run)!.seed
    // The same game started again, with other dice in the save.
    const again = startAnother({ ...run, games: [], holdings: [], activeGameId: null, director: { stack: [], narration: [], rng: 11 } })
    expect(activeGame(again)!.seed).toBe(seed)

    // The first deal is the one the seed gives, and the dice go on from it.
    const dealt = DEPS.stages.get('characterCreation')!.enter({ step: 'build' }, buildContext(again, DEPS), seed)
    expect(again.director.stack[0].state).toEqual(dealt.state)
    expect(again.director.rng).toBe(dealt.rng)
  })
})

describe('two runs', () => {
  it('begun at different moments are different, however close the dice are to the clock', () => {
    // A new save's dice are the moment it was made, and the harness starts
    // run n from dice n at clock + n.
    const seeds = new Set<number>()
    for (let index = 0; index < 500; index += 1) {
      const started = applyEffects(emptySave(createSeed(NOW + index)), [{ kind: 'startGame' }], THOCKQUEST, NOW + index + 700)
      seeds.add(activeGame(started)!.seed)
      const counted = applyEffects(emptySave(index), [{ kind: 'startGame' }], THOCKQUEST, NOW + index)
      seeds.add(activeGame(counted)!.seed)
    }
    expect(seeds.size).toBe(1000)
  })
})

describe('health follows its ceiling both ways', () => {
  /** A run holding one +Health item, and the id of another. */
  function holding(): { save: GameSave; first: string; second: string } {
    for (let seed = 1; seed < 200; seed += 1) {
      const save = createdRun({ seed })
      const game = activeGame(save)!
      const catalog = catalogFor(THOCKQUEST, game.seed)
      const held = new Set(heldModifiers(save, game.id, catalog).map((modifier) => modifier.id))
      const sturdy = [...catalog.values()].filter((modifier) => modifier.kind === 'item' && !held.has(modifier.id)
        && modifier.effects.some((effect) => effect.kind === 'derivedPercent' && effect.derived === 'maxHitPoints' && effect.percent > 0))
      if (sturdy.length < 2) continue
      return { save: acquire(save, sturdy[0].id), first: sturdy[0].id, second: sturdy[1].id }
    }
    throw new Error('no run rolled two +Health items')
  }
  const acquire = (save: GameSave, id: string) =>
    applyEffects(save, [{ kind: 'acquireModifier', modifierKind: 'item', modifierId: id }], THOCKQUEST, NOW)
  const release = (save: GameSave, id: string) =>
    applyEffects(save, [{ kind: 'releaseModifier', modifierKind: 'item', modifierId: id }], THOCKQUEST, NOW)
  const maxOf = (save: GameSave) => profileOf(save, activeGame(save)!, THOCKQUEST).derived.maxHitPoints
  const lost = (save: GameSave) => maxOf(save) - activeGame(save)!.hitPoints

  it('so exchanging one +Health item for another restores nothing', () => {
    const { save, first, second } = holding()
    const full = profileOf(save, activeGame(save)!, THOCKQUEST).derived.maxHitPoints
    const hurt = patchGame(save, { hitPoints: full - 25 })
    const swapped = acquire(release(hurt, first), second)
    expect(lost(swapped)).toBe(25)
    expect(activeGame(acquire(release(swapped, second), first))!.hitPoints).toBe(full - 25)
  })

  it('nor does the exchange the game makes, however little is left', () => {
    const { save, first, second } = holding()
    const swap = dropEffects('item', `${DROP_PREFIX}${first}`, second)!
    for (const hitPoints of [1, 2, 5, 20]) {
      const hurt = patchGame(save, { hitPoints })
      const swapped = applyEffects(hurt, swap, THOCKQUEST, NOW)
      expect(activeGame(swapped)!.hitPoints).toBe(Math.max(1, hitPoints + maxOf(swapped) - maxOf(save)))
    }
  })

  it('and putting an item down never kills', () => {
    const { save, first } = holding()
    expect(activeGame(release(patchGame(save, { hitPoints: 2 }), first))!.hitPoints).toBe(1)
  })
})

describe('how hurt a character is', () => {
  const inRegion = (regionId: string, level: number) => patchGame(createdRun(), { regionId, level })
  const offerOf = (speciesId: string, count: number) => ({
    buildId: THOCKQUEST.builds[0].id, speciesId, classId: THOCKQUEST.combatClasses[0].id, type: 'regular' as const, count,
  })

  it('is measured for a monster against the Health the fight shows', () => {
    // The region's hazard, the level and the pack all move that number, and
    // none of them is a wound.
    for (const region of THOCKQUEST.regions) {
      for (const [level, count] of [[1, 1], [1, 3], [8, 1], [8, 2]]) {
        const context = buildContext(inRegion(region.id, level), DEPS)
        const at = (damageTaken: number) => monsterFor(offerOf('ghoul', count), context, { damageTaken })!
        const whole = at(0)
        const line = whole.maxHitPoints * (1 - INJURED_BELOW)
        expect(at(Math.floor(line) - 1).damage).toBe(whole.damage)
        expect(at(Math.ceil(line) + 1).damage).toBeGreaterThan(whole.damage)
      }
    }
  })

  it('leaves no monster without any Health', () => {
    for (const region of THOCKQUEST.regions) {
      for (const species of THOCKQUEST.species) {
        for (const count of [1, 3]) {
          const monster = monsterFor(offerOf(species.id, count), buildContext(inRegion(region.id, 1), DEPS))!
          expect(monster.maxHitPoints, `${species.id} in ${region.id}`).toBeGreaterThanOrEqual(count)
        }
      }
    }
  })

  it('is measured for the player against the maximum on the bar', () => {
    const sturdy = THOCKQUEST.species.find((species) => species.playable !== false
      && species.effects.some((effect) => effect.kind === 'derivedPercent' && effect.derived === 'maxHitPoints' && effect.percent > 0))
    expect(sturdy).toBeDefined()
    const save = withVectors(createdRun(), { species: sturdy!.id })
    const game = activeGame(save)!
    const max = profileOf(save, game, THOCKQUEST).derived.maxHitPoints
    // Any trait or item that asks whether its holder is injured.
    const asks = [...catalogFor(THOCKQUEST, game.seed).values()].find((modifier) => modifier.effects.some((effect) =>
      effect.kind === 'derivedPercentWhileHealth' && effect.subject === 'self' && effect.band === 'injured'
      && effect.derived === 'damageMultiplier'))
    if (!asks) throw new Error('this seed rolled nothing that reads "injured": pick another')
    const armed = applyEffects(save, [{ kind: 'acquireModifier', modifierKind: asks.kind, modifierId: asks.id }], THOCKQUEST, NOW)
    const damageAt = (hitPoints: number) => {
      const hurt = patchGame(armed, { hitPoints })
      return profileOf(hurt, activeGame(hurt)!, THOCKQUEST).derived.damageMultiplier
    }
    const armedMax = profileOf(armed, activeGame(armed)!, THOCKQUEST).derived.maxHitPoints
    expect(armedMax).toBeGreaterThanOrEqual(max)
    expect(damageAt(Math.ceil(armedMax * INJURED_BELOW) + 1)).toBe(damageAt(armedMax))
    expect(damageAt(Math.floor(armedMax * INJURED_BELOW) - 1)).toBeGreaterThan(damageAt(armedMax))
  })
})
