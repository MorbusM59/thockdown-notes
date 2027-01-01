// THE FIGHT PLAYS BY THE RULES THE MODEL HOLDS.
//
// Each rule here is stated and tested in the model on its own. What failed was
// the stage between the model and the player: it left out a character's fight
// rules, opened a round too many, and kept two counts of the player's Health.
// So these ask the stage itself, by its real `enter`, `present` and `resolve`.

import { describe, expect, it } from 'vitest'
import { narrationPills, narrationText, parseNarration } from '@thockdown/interaction/escapeMenu/narrationMarkup'

import { buildContext, choose, currentScreen, enterInterlude } from '../core/director'
import type { JsonObject } from '../core/json'
import type { StageContext, Transition } from '../core/stage'
import { NO_ARMOR } from '../model/armor'
import { beginRound, monsterActionsLeft, playerStrikeChance, resolvePlayerAttack, resolveMonsterAttack, roundFromJson, roundToJson, stunMonster, UNTOUCHED_FIGHT, type RoundState } from '../model/combat'
import { activeGame, applyEffects, resolveRunProfile, type GameSave } from '../model/gameState'
import { resolveProfile, type Modifier, type ModifierEffect } from '../model/modifiers'
import { deriveStats } from '../model/stats'
import type { CombatMove } from '../model/vectors'
import { resolvePreparedAttack } from '../model/prepare'
import { NO_TACTICS } from '../model/tactics'
import { blockOf, testMonster } from '../testing/monster'
import { createdRun, DEPS, NOW, withVectors } from '../testing/run'
import { combatStage } from './combat'
import { stunEvent } from './combatLog'
import { monsterFor, offerFromJson } from './encounter'

const BOSS = { buildId: 'feral', speciesId: 'goblin', classId: 'plain', type: 'boss', count: 1 }
const SEEDS = Array.from({ length: 40 }, (_, index) => index + 1)

const plain = (entry: string) => narrationText(parseNarration(entry))
const lines = (transition: Transition): string[] => {
  const said = 'narration' in transition ? transition.narration : undefined
  return said === undefined ? [] : typeof said === 'string' ? [said] : [...said]
}
const topState = (save: GameSave) => save.director.stack[save.director.stack.length - 1].state as Record<string, unknown>

/** A strong character of the class given, holding one modifier with these effects. */
function fighter(effects: readonly ModifierEffect[], combatClass = 'warlock'): StageContext {
  const base = buildContext(withVectors(createdRun({ seed: 5 }), { combatClass }), DEPS)
  const held: Modifier[] = [{ id: 'subject', kind: 'trait', name: 'Subject', icon: '', effects }]
  return {
    ...base,
    held,
    armor: NO_ARMOR,
    profile: resolveProfile(blockOf({ might: 4, perception: 6 }), held, { items: 0, traits: 1 }),
  }
}

const roundOf = (over: Partial<RoundState> = {}): RoundState => ({
  ...beginRound({
    ...UNTOUCHED_FIGHT, playerHitPoints: 100, playerArmor: NO_ARMOR,
    monsterDamageTaken: 0, monsterFleeing: false, playerFled: false,
  }),
  ...over,
})

const asked = (actor: 'player' | 'monster', over: Partial<RoundState> = {}, rest: JsonObject = {}): JsonObject => ({
  offer: BOSS, round: roundToJson(roundOf(over)), actor, dodgeOffered: false, dodgeRoll: null, log: [], ...rest,
})

describe('a character\'s fight rules', () => {
  it.each(['combo', 'poison'] as const)('%s reaches the player\'s own attack', (tactic) => {
    // Enough strikes already landed for Combo to pay on; Poison banks from the first.
    const tallies = { ...UNTOUCHED_FIGHT.tallies, player: { ...UNTOUCHED_FIGHT.tallies.player, strikes: 2 } }
    const worth = (effects: ModifierEffect[]) => SEEDS.map((seed) => {
      const next = combatStage.resolve(asked('player', { tallies }), 'combat:attack', fighter(effects), seed)
      if (next.kind !== 'stay') return -1
      const round = roundFromJson((next.state as { round: JsonObject }).round)
      return tactic === 'poison' ? round.tallies.player.poison : round.monsterDamageTaken
    })
    expect(worth([{ kind: 'tactic', tactic, percent: 0.5 }])).not.toEqual(worth([]))
  })

  it('Poison is a steady tick: only the lasting Damage in it, on either side', () => {
    const lasting = { kind: 'derivedPercent', derived: 'damageMultiplier', percent: 1 } as const
    const opening = { kind: 'derivedPercentOnAction', derived: 'damageMultiplier', percent: 1, position: 'first' } as const
    const poison = { kind: 'tactic', tactic: 'poison', percent: 0.5 } as const
    const left = (effects: ModifierEffect[], prepared = 0) => new Set(SEEDS.map((seed) => {
      const next = combatStage.resolve(asked('player', { prepared }), 'combat:attack', fighter(effects), seed)
      return next.kind === 'stay' ? roundFromJson((next.state as { round: JsonObject }).round).tallies.player.poison : 0
    }))
    const [none, tick, ...others] = [...left([poison])].sort((a, b) => a - b)
    expect([none, others]).toEqual([0, []])
    expect(tick).toBeGreaterThan(0)
    // The first action of the round, an aimed attack: neither reaches it. A swing taken twice is two ticks.
    expect(left([poison, opening])).toEqual(new Set([0, tick]))
    for (const amount of left([poison], 2)) expect([0, tick, 2 * tick]).toContain(amount)
    expect([...left([poison, lasting])].sort((a, b) => a - b)[1]).toBeCloseTo(2 * tick, 10)

    const monster = (moment?: { damageTaken: number }) => monsterFor(offerFromJson({ ...BOSS, speciesId: 'ghoul' })!, fighter([]), moment)!
    const hurt = monster({ damageTaken: monster().maxHitPoints * 0.5 })
    expect(hurt.damage).toBeGreaterThan(monster().damage)
    expect(hurt.regularDamage).toBe(monster().damage)
  })

  it('Counter swings back at a blow taken on the defensive', () => {
    const answered = (effects: ModifierEffect[]) => SEEDS.some((seed) => lines(
      combatStage.resolve(asked('monster'), 'defence:defend', fighter(effects), seed),
    ).some((entry) => entry.includes('tq-icon tq-tactics-counter|countered')))
    expect(answered([])).toBe(false)
    expect(answered([{ kind: 'tactic', tactic: 'counter', percent: 1 }])).toBe(true)
  })
})

describe('Mark', () => {
  // A round whose first attack did 1000, on the last action of whoever
  // strikes, so a blow that was paid the Mark cannot be mistaken for another.
  const mark = { ...NO_TACTICS, mark: 1 }
  const tally = { ...UNTOUCHED_FIGHT.tallies.player, strikes: 1, firstBlow: 1000 }
  const stats = blockOf({ might: 6, perception: 6, agility: 6 })
  const fourStrikes: CombatMove = { id: 'four', name: 'Four', icon: '', replaces: 'attack', when: { kind: 'chance', chance: 1 }, strikes: 4 }
  const marked = (blows: readonly { damage: number }[]) => blows.map((blow) => blow.damage > 500)

  it('is paid on the last strike of the round\'s last action, once', () => {
    const state = roundOf({ playerActionsSpent: deriveStats(stats).actionsPerRound - 1, tallies: { player: tally, monster: tally } })
    const monster = testMonster({ stats: blockOf(), against: blockOf() })
    const playerTactics = mark
    const mine = SEEDS.map((rng) => resolvePlayerAttack({ state, monster, playerStats: stats, playerDerived: deriveStats(stats), playerTactics, playerRegularDamage: 10, move: fourStrikes, rng }).blows)
    const aimed = SEEDS.map((rng) => resolvePreparedAttack({
      state: { ...state, prepared: 1 }, monster, playerStats: stats, playerDerived: deriveStats(stats), playerTactics, playerRegularDamage: 10, rng,
    }).blows)
    const theirs = SEEDS.map((rng) => resolveMonsterAttack({
      state: { ...state, monsterActionsSpent: monsterActionsLeft(state, monster) - 1 }, monster: { ...monster, stats, tactics: mark }, playerStats: blockOf(), playerTactics: NO_TACTICS, playerRegularDamage: 10,
      playerDerived: { ...deriveStats(blockOf()), maxHitPoints: 100 }, defence: 'tradeBlows', monsterMove: fourStrikes, rng,
    }).blows)
    for (const all of [mine, aimed, theirs]) {
      expect(all.some((blows) => marked(blows).at(-1))).toBe(true)
      for (const blows of all) expect(marked(blows.slice(0, -1))).not.toContain(true)
    }
    expect(aimed.some((blows) => blows.length === 2)).toBe(true)
  })
})

describe('a counter', () => {
  it('is not the round\'s first attack, nor the fight\'s', () => {
    const answered = SEEDS.map((rng) => resolveMonsterAttack({
      state: roundOf(), monster: testMonster({ stats: blockOf(), against: blockOf() }), playerStats: blockOf(), playerDerived: deriveStats(blockOf()),
      playerTactics: { ...NO_TACTICS, counter: 1 }, playerRegularDamage: 10, playerDamage: 20, defence: 'defend', rng,
    }))
    expect(new Set(answered.map(({ counter }) => (counter?.damage ?? 0) > 0))).toEqual(new Set([true, false]))
    for (const { state } of answered) expect(state.tallies.player).toMatchObject({ strikes: 1, firstBlow: null, openingBlow: 0 })
  })
})

describe('an action of several strikes', () => {
  const strikes: CombatMove = { id: 'four', name: 'Four', icon: '', replaces: 'attack', when: { kind: 'chance', chance: 1 }, strikes: 4 }
  const stats = blockOf({ might: 6, perception: 6 })
  const monster = testMonster({ stats, against: blockOf() })

  it('stops when Thorns kill whoever strikes', () => {
    const fallen = SEEDS.map((rng) => resolveMonsterAttack({
      state: roundOf({ monsterDamageTaken: monster.maxHitPoints - 1, playerArmor: { natural: 60, pieces: [] } }), monster, monsterMove: strikes,
      playerStats: blockOf(), playerDerived: deriveStats(blockOf()), playerTactics: { ...NO_TACTICS, thorns: 1, counter: 1 }, playerRegularDamage: 10, playerDamage: 20, defence: 'defend', rng,
    })).filter(({ state }) => state.monsterDamageTaken >= monster.maxHitPoints)
    expect(fallen.length).toBeGreaterThan(0)
    for (const { blows, counter } of fallen) {
      expect(blows.findIndex((blow) => blow.recoil > 0)).toBe(blows.length - 1)
      expect(counter).toBeNull()
    }
  })

  it('stops when its target is dead, a second aimed swing and its spell too', () => {
    const state = roundOf({ monsterDamageTaken: monster.maxHitPoints - 1, prepared: 9, spellReach: 0 })
    const attack = { state, monster, playerStats: blockOf({ might: 6, perception: 6, agility: 6 }), playerDerived: deriveStats(stats), playerTactics: NO_TACTICS, playerRegularDamage: 10, move: strikes }
    for (const rng of SEEDS) {
      for (const { blows } of [resolvePlayerAttack({ ...attack, rng }), resolvePreparedAttack({ ...attack, rng })]) {
        const killed = blows.findIndex((blow) => blow.damage > 0)
        expect(killed === -1 || killed === blows.length - 1).toBe(true)
      }
      const aimed = resolvePreparedAttack({ ...attack, rng })
      if (aimed.blows.some((blow) => blow.damage > 0)) expect(aimed.rider).toBeNull()
    }
  })
})

describe('a round that is over', () => {
  // A ghoul has more actions once it is hurt, and here something hurts it past that line as its round ends.
  const context = fighter([])
  const offer = { ...BOSS, speciesId: 'ghoul' }
  const whole = monsterFor(offerFromJson(offer)!, context, { damageTaken: 0 })!
  const hurt = monsterFor(offerFromJson(offer)!, context, { damageTaken: Math.ceil(whole.maxHitPoints * 0.4) })!
  const press = (taken: number, choice: string, over: Partial<RoundState>) => {
    const next = combatStage.resolve({ ...asked('player', { monsterDamageTaken: taken, ...over }), offer }, choice, context, 7 + taken)
    if (next.kind !== 'stay') throw new Error(`the fight ended at ${taken}`)
    return roundFromJson((next.state as { round: JsonObject }).round)
  }
  const nearTheLine = Array.from({ length: 12 }, (_, index) => Math.ceil(whole.maxHitPoints / 3) - 1 - index)

  it('stays over, and pays its poison once', () => {
    expect(hurt.maxActions).toBeGreaterThan(whole.maxActions)
    const tallies = { ...UNTOUCHED_FIGHT.tallies, player: { ...UNTOUCHED_FIGHT.tallies.player, poison: 6 } }
    for (const taken of nearTheLine) {
      const round = press(taken, 'combat:prepare', { playerActionsSpent: context.profile!.derived.actionsPerRound - 1, monsterActionsSpent: whole.maxActions, tallies })
      expect([round.roundNumber, round.monsterDamageTaken]).toEqual([2, taken + 6])
    }
  })

  it('stays over for whoever a Meteor or a stun took it from', () => {
    for (const taken of nearTheLine) expect(press(taken, 'spell:meteor', { spellReach: 5 }).roundNumber).toBe(2)
    const stunned = stunMonster(roundOf(), whole, whole.maxActions)
    expect(monsterActionsLeft({ ...stunned, monsterDamageTaken: hurt.maxHitPoints / 2 }, hurt)).toBe(0)
    expect(monsterActionsLeft(beginRound(stunned), whole)).toBe(whole.maxActions)
  })
})

describe('getting away', () => {
  it('pays nothing, whatever was still burning', () => {
    const context = fighter([])
    const max = monsterFor(offerFromJson(BOSS)!, context, { damageTaken: 0 })!.maxHitPoints
    const led = SEEDS.map((seed) => combatStage.resolve(asked('monster', { igniteStacks: 3, monsterDamageTaken: max - 1 }), 'defence:flee', context, seed))
      .flatMap((next) => (next.kind === 'replace' && lines(next).length > 0 ? [next.stageId] : []))
    expect(led.length).toBeGreaterThan(0)
    expect(new Set(led)).toEqual(new Set(['encounterSelect']))
  })
})

describe('a monster\'s Dodge', () => {
  it('moves the roll and the chance the attack cell shows alike', () => {
    const stats = blockOf({ perception: 4 })
    const usual = testMonster({ stats: blockOf({ agility: 1 }), against: stats })
    const nimble = { ...usual, chances: { ...usual.chances, dodgeChance: { ...usual.chances.dodgeChance, failureKeep: 0 } } }
    const landed = (monster: typeof usual) => SEEDS.filter((rng) => resolvePlayerAttack({
      state: roundOf(), monster, playerStats: stats, playerDerived: deriveStats(stats), playerTactics: NO_TACTICS, playerRegularDamage: 10, rng,
    }).blow.damage > 0).length
    expect(landed(usual)).toBeGreaterThan(0)
    expect(landed(nimble)).toBe(0)
    expect(playerStrikeChance({ monster: usual, playerStats: stats })).toBeGreaterThan(0)
    expect(playerStrikeChance({ monster: nimble, playerStats: stats })).toBe(0)
  })
})

/** Every combat screen of a few runs played by their first cell, with the save showing it. */
function fightScreens(): GameSave[] {
  const seen: GameSave[] = []
  for (const seed of [3, 11, 42, 88, 4242]) {
    let save = createdRun({ seed })
    for (let step = 0; step < 250; step += 1) {
      const screen = currentScreen(save, DEPS)
      if (!screen || screen.stageId === 'welcome') break
      if (screen.stageId === 'combat') seen.push(save)
      save = choose(save, screen.choices[0].id, DEPS, NOW).save
    }
  }
  return seen
}

describe('a fight as it is played', () => {
  const screens = fightScreens()

  it('opens on its first round', () => {
    const opened = screens.filter((save, index) => index === 0 || topState(screens[index - 1]).offer !== topState(save).offer)
    const rounds = opened.map((save) => roundFromJson(topState(save).round as JsonObject))
    const untouched = rounds.filter((round) => round.playerActionsSpent === 0 && round.monsterActionsSpent === 0 && round.monsterDamageTaken === 0)
    expect(untouched.length).toBeGreaterThan(3)
    expect(new Set(untouched.map((round) => round.roundNumber))).toEqual(new Set([1]))
  })

  it('has one count of the player\'s Health, the fight\'s and the run\'s alike', () => {
    expect(screens.length).toBeGreaterThan(50)
    for (const save of screens) {
      expect(roundFromJson(topState(save).round as JsonObject).playerHitPoints).toBe(activeGame(save)?.hitPoints)
    }
  })
})

describe('a fight between two questions', () => {
  /** The fight's state after one press, from a player with this context. */
  const after = (state: JsonObject, choice: string, context: StageContext, seed: number) => {
    const next = combatStage.resolve(state, choice, context, seed)
    return { next, log: lines(next), round: next.kind === 'stay' ? roundFromJson((next.state as { round: JsonObject }).round) : null }
  }

  it('keeps every pill of the action that closed the round behind the new one', () => {
    // Four strikes on the player's last action, with the monster's all spent.
    const context = fighter([], 'juggler')
    const state = asked('player', { playerActionsSpent: context.profile!.derived.actionsPerRound - 1, monsterActionsSpent: 99 }, { playerMove: 'juggler:cascade' })
    const { round, log } = after(state, 'combat:attack', context, 7)
    expect(round?.roundNumber).toBe(2)
    const cascade = log.map(narrationPills).find(([attacker]) => attacker.detail.includes('Cascade'))
    expect(cascade?.slice(1, -1)).toHaveLength(4)
  })

  it('rolls the next Dodge with the Health the last blow left', () => {
    // Hurt by the blow just taken: an effect that is only in force while hurt
    // has to be in the very next roll.
    const effect: ModifierEffect = { kind: 'derivedPercentWhileHealth', derived: 'dodgeChance', percent: 1, band: 'injured', subject: 'self' }
    const rolled = (effects: ModifierEffect[]) => {
      const base = fighter(effects)
      const max = resolveRunProfile(base.game!, base.content, base.held, {}).derived.maxHitPoints
      const hitPoints = Math.ceil(max * 0.67)
      const context = { ...base, game: { ...base.game!, hitPoints }, profile: resolveRunProfile(base.game!, base.content, base.held, { hitPoints }) }
      return SEEDS.flatMap((seed) => {
        const { next, round } = after(asked('monster', { playerActionsSpent: 99 }), 'defence:tradeBlows', context, seed)
        const needed = next.kind === 'stay' ? (next.state as { dodgeRoll: { needed: number } | null }).dodgeRoll?.needed : undefined
        return needed !== undefined && round && round.playerHitPoints < max * 0.66 ? [needed] : []
      })
    }
    const plainly = rolled([])
    const hurt = rolled([effect])
    expect(hurt.length).toBeGreaterThan(0)
    expect(Math.min(...hurt)).toBeGreaterThan(Math.max(...plainly))
  })

  it('ends with the pill of what killed the monster, and burns no corpse', () => {
    // Poison owed both ways, and only the player's kills.
    const tally = UNTOUCHED_FIGHT.tallies.player
    const context = fighter([])
    const killed = Array.from({ length: 400 }, (_, taken) => combatStage.resolve(asked('player', {
      playerActionsSpent: context.profile!.derived.actionsPerRound - 1, monsterActionsSpent: 99, monsterDamageTaken: taken,
      tallies: { player: { ...tally, poison: 5 }, monster: { ...tally, poison: 20 } },
    }), 'combat:prepare', context, 1)).find((next) => next.kind === 'replace')
    const [last] = killed?.kind === 'replace' ? killed.input?.finalAction as string[] : []
    expect(narrationPills(last).map(({ line }) => narrationText(parseNarration(line)))).toEqual(['you', 'poisoned 5', 'died', 'it'])
  })

  it('goes on where a save rested with nobody asked', () => {
    const context = fighter([])
    const resting = asked('player', {}, { actor: null })
    expect(combatStage.present(resting, context).choices.map((choice) => choice.label)).toEqual(['Fight on', 'Withdraw'])
    const { next } = after(resting, 'combat:settle', context, 1)
    expect(next.kind === 'stay' && (next.state as { actor: string | null }).actor).not.toBeNull()
  })

  it('has the Health a stat point spent in the middle of it gave', () => {
    let save = fightScreens()[0]
    save = applyEffects(save, [{ kind: 'grantExperience', units: 40 }, { kind: 'adjustHitPoints', amount: -5 }], DEPS.content, NOW)
    save = enterInterlude(save, 'statPoint', DEPS, NOW)
    const before = activeGame(save)!.hitPoints
    save = choose(save, 'statPoint:might', DEPS, NOW).save
    while (currentScreen(save, DEPS)!.stageId === 'statPoint') save = choose(save, currentScreen(save, DEPS)!.choices.at(-1)!.id, DEPS, NOW).save
    expect(activeGame(save)!.hitPoints).toBeGreaterThan(before)
    save = choose(save, 'combat:prepare', DEPS, NOW).save
    expect(roundFromJson(topState(save).round as JsonObject).playerHitPoints).toBe(activeGame(save)!.hitPoints)
  })
})

describe('the bar of a fight', () => {
  it('has the last visit to the stat points in front of it, not every one', () => {
    let save = applyEffects(fightScreens()[0], [{ kind: 'grantExperience', units: 400 }], DEPS.content, NOW)
    const own = save.director.narration
    for (const stat of ['might', 'agility']) {
      save = choose(enterInterlude(save, 'statPoint', DEPS, NOW), `statPoint:${stat}`, DEPS, NOW).save
      expect(currentScreen(save, DEPS)?.stageId).toBe('combat')
      expect(save.director.narration.slice(1)).toEqual(own)
    }
  })
})

describe('a fight that ended before its first question', () => {
  it('says so, and pays out with what ended it', () => {
    const over = asked('player', { monsterDamageTaken: 10_000 }, { actor: null, log: ['the end', 'the start'] })
    const context = fighter([])
    const [cell, ...others] = combatStage.present(over, context).choices
    expect(others).toEqual([])
    expect(cell.label).toBe('Look it over')
    const next = combatStage.resolve(over, cell.id, context, 1)
    expect(next).toMatchObject({ kind: 'replace', stageId: 'loot', input: { offersLoot: true } })
    expect(next.kind === 'replace' && next.input?.finalAction).toEqual(['the end'])
  })
})

describe('a prepared attack', () => {
  it('is struck with the move its cell names', () => {
    // Cascade is four strikes, so an aimed one is four at least.
    const context = fighter([], 'juggler')
    const state = asked('player', { prepared: 1 }, { playerMove: 'juggler:cascade' })
    expect(combatStage.present(state, context).choices.map((choice) => choice.label).join()).toContain('Cascade')
    const next = combatStage.resolve(state, 'combat:attack', context, 7)
    expect(lines(next).map(narrationPills).some(([attacker, ...blows]) => attacker.detail.includes('Cascade') && blows.length >= 4)).toBe(true)
  })
})

describe('the event for lost actions', () => {
  it('leads with the reply arrow only where the attacked side took them', () => {
    const said = (event: string) => plain(narrationPills(event)[0].line)
    expect(said(stunEvent('monster', 1, false))).toBe('stunned')
    expect(said(stunEvent('player', 1, true))).toBe('ended the round')
    expect(said(stunEvent('monster', 1, false, true))).toBe('in reply stunned')
  })
})

describe('what the last encounter had to say', () => {
  /** A run about to leave its fourth encounter: the fifth is a mini boss, and an omen stands before it. */
  function leaving(stageId: string, state: JsonObject, rng = 1): GameSave {
    const base = createdRun({ seed: 9 })
    return { ...base, games: [{ ...activeGame(base)!, encounterIndex: 4 }], director: { stack: [{ stageId, state }], narration: [], rng } }
  }

  it('is still on the bar behind the omen after the spoils', () => {
    const spoils = leaving('loot', { screensLeft: 1, motes: 3, offersLoot: true, offerIds: [], shownIds: [] })
    const next = choose(spoils, 'loot:gold', DEPS, NOW).save
    expect(currentScreen(next, DEPS)?.stageId).toBe('encounterSelect')
    expect(plain(next.director.narration[0])).toMatch(/ahead\.$/)
    expect(next.director.narration.slice(1).map(plain).join()).toContain('and 3 motes.')
  })

  it('is still on the bar behind the omen after running', () => {
    const away = SEEDS.map((rng) => choose(leaving('combat', asked('monster'), rng), 'defence:flee', DEPS, NOW).save)
      .filter((save) => currentScreen(save, DEPS)?.stageId === 'encounterSelect')
    expect(away.length).toBeGreaterThan(0)
    for (const save of away) expect(save.director.narration.length).toBeGreaterThan(1)
  })
})
