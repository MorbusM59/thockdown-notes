import { describe, expect, it } from 'vitest'

import { NO_ARMOR } from '../model/armor'

import { catalogFor, rolledPool, THOCKQUEST } from '../content'
import { chromeStrip, desktopChrome, statusReadouts } from '../chrome'
import { buildContext, choose, currentScreen, enterEntryScreen, type DirectorDeps } from '../core/director'
import { activeGame, emptySave, type GameSave } from '../model/gameState'
import { ROOT_STAGE_ID, STAGES } from '.'
import { narrationPills, narrationText, parseNarration } from '@thockdown/interaction/escapeMenu/narrationMarkup'
import { addStats, createStatBlock } from '../model/stats'
import { actionEntry, blowEvents, counterEvent, fatalEntry, monsterBlowEvent, playerBlowEvent, statusPill } from './combatLog'
import { defencesOffered, type Blow, type Defence } from '../model/combat'
import { defenceRank } from './combat'
import { monsterDetail } from './encounter'
import { lootStage } from './loot'
import { beginRound, UNTOUCHED_FIGHT } from '../model/combat'
import { testMonster } from '../testing/monster'
import { withVectorsOnly, GAME_EXIT_CHOICE } from '../testing/run'

const DEPS: DirectorDeps = {
  stages: STAGES,
  content: THOCKQUEST,
  rootStageId: ROOT_STAGE_ID,
}

const CATALOG = catalogFor(THOCKQUEST, 0)
const ITEMS = rolledPool(THOCKQUEST, 0, 'item')
const TRAITS = rolledPool(THOCKQUEST, 0, 'trait')
const ORDINARY_BUILD = 'might-agility-perception'
const NOW = 1_700_000_000_000

const ROLL = (rolled: number, needed: number) => ({ rolled, needed, passed: rolled < needed })

const HIT = {
  hit: true, crit: false, dodged: false, damage: 8, armorDecayed: false, recoil: 0,
  math: {
    dodge: null, hit: ROLL(0.4, 0.6), crit: ROLL(0.9, 0.3),
    base: 8, rolled: 8, low: 4, high: 8, rolls: 2, critMultiplier: 1, absorbed: 0,
  },
}
const MISS = {
  hit: false, crit: false, dodged: false, damage: 0, armorDecayed: false, recoil: 0,
  math: {
    dodge: null, hit: ROLL(0.8, 0.6), crit: null,
    base: 8, rolled: 0, low: 4, high: 8, rolls: 2, critMultiplier: 1, absorbed: 0,
  },
}

const WARRIOR = addStats(createStatBlock(0), { might: 2, agility: 1 })

function monsterOf(type: 'regular' | 'boss') {
  return testMonster({ stats: WARRIOR, type,
    level: 1,
    against: WARRIOR,
  })
}

/**
 * The pill's own LINE, without the arithmetic behind it. An entry carries
 * both (escapeMenu/narrationMarkup.ts), and only the line is the grammar
 * these tests are about.
 */
const lineOf = (entry: string) => narrationPills(entry).map(({ line }) => line).join(' ')

/** Each pill of an entry, in words. */
const pillsOf = (entry: string) => narrationPills(entry).map(({ line }) => narrationText(parseNarration(line)))

/** The glyphs in an entry, in order -- which is the pill's whole grammar. */
function glyphs(entry: string): string[] {
  return parseNarration(lineOf(entry)).flatMap((span) => (span.kind === 'icon' ? [span.icon] : []))
}

/** The figures in an entry. Empty where the pill carries no number at all. */
function figures(entry: string): string[] {
  return parseNarration(lineOf(entry)).flatMap((span) => (span.kind === 'text' && /\d/.test(span.text) ? [span.text] : []))
}

describe('a combat pill', () => {
  const attack = (blow: Blow) => actionEntry('player', monsterOf('regular'), blowEvents([blow], playerBlowEvent))
  const answered = (defence: Defence, blow: Blow | null, escaped = false) =>
    actionEntry('monster', monsterOf('regular'), [monsterBlowEvent(defence, blow, escaped)])

  it('says who acts on the left and at whom on the right, once, with each event between them', () => {
    const entry = actionEntry('player', monsterOf('regular'), blowEvents([HIT, { ...HIT, crit: true, damage: 16 }, MISS], playerBlowEvent), 'Flurry')
    expect(pillsOf(entry)).toEqual(['you', 'hit 8', 'hit 16', 'missed', 'it'])
    expect(glyphs(entry)).toEqual(['tq-icon tq-actors-player', 'tq-icon tq-combat-landed-blow', 'tq-icon tq-derived-crit', 'tq-icon tq-combat-miss', 'tq-icon tq-actors-monster'])
    // The move is one fact about the action, so it is named once.
    expect(narrationPills(entry).map(({ detail }) => detail.includes('Flurry'))).toEqual([true, false, false, false, false])
  })

  it('carries NO number on a miss, so nothing reads as a quantity', () => {
    expect(glyphs(attack({ ...MISS, dodged: true }))[1]).toBe('tq-icon tq-derived-dodge')
    expect(figures(attack(MISS))).toEqual([])
    expect(glyphs(attack(MISS))).toEqual(['tq-icon tq-actors-player', 'tq-icon tq-combat-miss', 'tq-icon tq-actors-monster'])
  })

  it('leads with the monster when the monster is the one swinging, a boss as something else than a bigger skull', () => {
    expect(glyphs(answered('defend', HIT))).toEqual(['tq-icon tq-actors-monster', 'tq-icon tq-combat-defend', 'tq-icon tq-actors-player'])
    expect(glyphs(actionEntry('monster', monsterOf('boss'), []))).toEqual(['tq-icon tq-actors-boss', 'tq-icon tq-actors-player'])
  })

  it('reads from whoever is SWINGING -- a blow that beat a block is not a block', () => {
    expect(pillsOf(answered('defend', HIT))).toEqual(['it', 'got through 8', 'you'])
    expect(pillsOf(answered('defend', MISS))).toEqual(['it', 'missed', 'you'])
    expect(pillsOf(answered('dodge', { ...MISS, dodged: true }))).toEqual(['it', 'was dodged', 'you'])
    expect(pillsOf(answered('flee', null, true))).toEqual(['it', 'lost', 'you'])
  })

  it('shows a counter in the entry of the action it answers, under the reply arrow', () => {
    const entry = (blow: Blow) => actionEntry('monster', monsterOf('regular'), [monsterBlowEvent('defend', HIT, false), counterEvent(blow, 'Riposte')])
    expect(glyphs(entry(HIT))).toEqual(['tq-icon tq-actors-monster', 'tq-icon tq-combat-defend', 'tq-icon tq-tactics-counter', 'tq-icon tq-actors-player'])
    expect(pillsOf(entry({ ...HIT, damage: 5 })).at(-2)).toBe('countered 5')
    expect(pillsOf(entry(MISS)).at(-2)).toBe('counter missed')
  })

  it('puts the thorns a blow drew right behind that blow', () => {
    expect(pillsOf(actionEntry('player', monsterOf('regular'), blowEvents([{ ...HIT, recoil: 2 }, HIT], playerBlowEvent))))
      .toEqual(['you', 'hit 8', 'thorns 2', 'hit 8', 'it'])
  })

  it('opens a round mirrored around the clash, each side outward from it', () => {
    const monster = monsterOf('regular')
    const round = beginRound({
    ...UNTOUCHED_FIGHT,
      playerHitPoints: 80,
      playerArmor: NO_ARMOR,
      monsterDamageTaken: 0,
      monsterFleeing: false,
      playerFled: false,
    })
    const pill = statusPill(round, monster, { ...monster.derived, actionsPerRound: 2 })
    expect(glyphs(pill)).toEqual([
      'tq-icon tq-derived-actions', 'tq-icon tq-actors-player', 'tq-icon tq-derived-health',
      'tq-icon tq-combat-versus',
      'tq-icon tq-derived-health', 'tq-icon tq-actors-monster', 'tq-icon tq-derived-actions',
    ])
    expect(figures(pill)).toEqual(['2', '80', String(monster.maxHitPoints), String(monster.maxActions)])
  })
})

/** The status pill is the only entry carrying the clash glyph. */
const isRoundHead = (entry: string) => entry.includes('tq-combat-versus')

/**
 * Plays a new run forward until a fight starts, forcing the Journeyman build.
 *
 * At character creation the player chooses a build, which decides how the
 * stat points granted by tier are spread across the six stats. The build
 * therefore changes how a combat round plays out, including how many
 * offensive and defensive actions fit into one round:
 *
 *   - A build with high Might deals high damage per hit, so it can end the
 *     fight -- and with it the round -- in a single attack.
 *   - A build with low Might has low Health, so it can be killed before it
 *     gets to act at all.
 *
 * Both produce rounds with almost no log entries, which is not what the tests
 * below are checking. Journeyman is balanced across all six stats and so
 * produces an ordinary, representative round.
 */
function intoCombat(seed: number): GameSave {
  let save = enterEntryScreen(emptySave(seed), DEPS, NOW)
  for (let step = 0; step < 200; step += 1) {
    const screen = currentScreen(save, DEPS)
    if (!screen) throw new Error('no screen')
    if (screen.stageId === 'combat') return save
    const choice = screen.choices.find((candidate) => candidate.id !== GAME_EXIT_CHOICE)
    if (!choice) throw new Error('nothing to press')
    save = choose(save, choice.id, DEPS, NOW).save
    if (activeGame(save)) save = withVectorsOnly(save, { build: ORDINARY_BUILD, species: 'masurian', combatClass: 'sentinel' })
  }
  throw new Error('never reached a fight')
}

function step(save: GameSave): GameSave {
  const screen = currentScreen(save, DEPS)
  if (!screen) throw new Error('no screen')
  return choose(save, screen.choices[0].id, DEPS, NOW).save
}

describe('a round, as the bar tells it', () => {
  function desktop(save: GameSave) {
    const context = buildContext(save, DEPS)
    return desktopChrome(context, {
      title: 'ThockQuest',
      narration: currentScreen(save, DEPS)!.narration,
      readouts: statusReadouts(save, THOCKQUEST),
      strip: chromeStrip(save, context.catalog),
    })
  }

  it('splits a monster offer between the preview and the mirrored panel', () => {
    const monster = monsterOf('regular')
    const detail = monsterDetail(monster, 'Target', 'verbose')
    expect(detail.split?.readouts.map(r => r.key)).toEqual(['damage', 'actions', 'armor', 'hp'])
    expect(detail.split?.readouts[0].value).toBe(String(Math.round(monster.damage)))
    expect(detail.split?.readouts[1].value).toBe(String(monster.maxActions))
    expect(detail.split?.readouts[3].value).toBe(`${monster.maxHitPoints}/${monster.maxHitPoints}`)
    expect(detail.split?.lines[0]).toMatch(/to Hit you.*to Dodge/)
    expect(detail.lines[0]).toContain('tq-derived-health')
  })

  it('flanks the desktop round flag with live vitals and mirrors the contested odds below it', () => {
    const save = intoCombat(4242)
    const first = desktop(save)
    expect(first.narration).toEqual(['[tq-icon tq-combat-round|Round] **I**'])
    expect(first.chapterReadouts?.leading.map(r => r.key)).toEqual(['hp', 'armor', 'actions', 'damage'])
    expect(first.chapterReadouts?.trailing.map(r => r.key)).toEqual(['damage', 'actions', 'armor', 'hp'])
    expect(first.strip?.leading.map(r => r.key)).toEqual(['actor', 'hit', 'crit', 'dodge'])
    expect(first.strip?.trailing.map(r => r.key)).toEqual(['dodge', 'crit', 'hit', 'actor'])
    for (const pill of [...first.strip!.leading.slice(1), ...first.strip!.trailing.slice(0, 3)]) {
      expect(pill.value).toMatch(/^\d+%$/)
    }
    expect(first.strip?.center?.every(pill => pill.icon.includes('tq-tactics-'))).toBe(true)
    expect(first.readouts.some(r => ['hp', 'armor', 'build', 'species', 'class'].includes(r.key))).toBe(false)
    expect(desktop(step(save)).chapterReadouts).not.toEqual(first.chapterReadouts)
  })

  it('shows only the last choice on desktop, preserving every hit even when identical', () => {
    const save = step(intoCombat(4242))
    const [hit, ...older] = save.director.narration
    expect(older.length).toBeGreaterThan(0)
    expect(desktop(save).narration).toEqual([hit])
    const frame = save.director.stack.at(-1)!
    frame.state = { ...frame.state, latestCount: 3 }
    save.director.narration = [hit, hit, hit, ...older]
    expect(desktop(save).narration).toEqual([hit, hit, hit])
  })

  it('opens on the status pill, with the enemy named behind it', () => {
    const screen = currentScreen(intoCombat(4242), DEPS)!
    expect(screen.narration).toHaveLength(2)
    expect(isRoundHead(screen.narration[0])).toBe(true)
    expect(screen.narration[1]).toMatch(/It has seen you/)
  })

  it('asks for an action immediately -- there is no round to begin', () => {
    // "Begin combat" was a one-cell screen that could not be answered any
    // other way, so it asked nothing and cost a press per round.
    const screen = currentScreen(intoCombat(4242), DEPS)!
    expect(screen.choices.map((choice) => choice.id)).not.toContain('combat:begin')
    expect(screen.choices.length).toBeGreaterThan(0)
  })

  it('adds each action at the HEAD and leaves the ones behind it alone', () => {
    const before = currentScreen(intoCombat(4242), DEPS)!.narration
    const after = currentScreen(step(intoCombat(4242)), DEPS)!.narration
    expect(after).toHaveLength(before.length + 1)
    expect(after.slice(1)).toEqual([...before])
    expect(isRoundHead(after[0])).toBe(false)
  })

  it('keeps the last action visible behind the new round-head when the round turns over', () => {
    let save = intoCombat(4242)
    let sawTurnover = false
    let nextRound: readonly string[] | null = null
    for (let action = 0; action < 40 && !sawTurnover; action += 1) {
      const before = currentScreen(save, DEPS)!.narration
      save = step(save)
      const screen = currentScreen(save, DEPS)
      if (!screen || screen.stageId !== 'combat') break
      if (screen.narration.length < before.length) {
        nextRound = screen.narration
        sawTurnover = true
      }
    }
    expect(sawTurnover).toBe(true)
    expect(nextRound).not.toBeNull()
    expect(desktop(save).narration).toEqual(['[tq-icon tq-combat-round|Round] **II**', ...nextRound!.slice(1)])
    expect(isRoundHead(nextRound![0])).toBe(true)
    expect(nextRound![1]).toBeDefined()
    expect(nextRound![1]).not.toContain('tq-combat-versus')
  })

  it('cuts the round back to its status pill when the next one opens', () => {
    // The property, not the step: however many actions a round runs to, the
    // strip is one status pill again the moment it turns over -- so what is
    // on the bar is always exactly the round being fought.
    let save = intoCombat(4242)
    let longest = 0
    let sawTurnover = false
    for (let action = 0; action < 40 && !sawTurnover; action += 1) {
      const before = currentScreen(save, DEPS)!.narration.length
      save = step(save)
      const screen = currentScreen(save, DEPS)
      if (!screen || screen.stageId !== 'combat') break
      longest = Math.max(longest, before)
      if (screen.narration.length < before) {
        // The status pill leads, and nothing of the round just fought is
        // behind it. What CAN be behind it is what is true of the new round
        // (its charm pill) or what happened as the last one closed (a
        // lingering spell's tick) -- both are carried in deliberately, so the
        // assertion is that the round's HISTORY is gone rather than that the
        // strip is exactly one pill long.
        expect(isRoundHead(screen.narration[0])).toBe(true)
        expect(screen.narration.length).toBeLessThan(before)
        sawTurnover = true
      }
    }
    expect(sawTurnover).toBe(true)
    // And it really had accumulated before it was cut -- otherwise the check
    // above passes on a log that never grew.
    expect(longest).toBeGreaterThan(2)
  })
})

describe('what the ring opens on', () => {
  it('offers the answer that usually makes sense FIRST, because that is the default', () => {
    // The ring dials back to its first cell on every step (EscapeHoldPanel's
    // reset), so the order IS the default and a reordering would silently
    // change what a fast player presses.
    let save = intoCombat(4242)
    let sawDefence = false
    let sawAttack = false
    for (let action = 0; action < 40; action += 1) {
      const screen = currentScreen(save, DEPS)
      if (!screen || screen.stageId !== 'combat') break
      const ids = screen.choices.map((choice) => choice.id)
      if (ids[0] === 'combat:attack') sawAttack = true
      if (ids.some((id) => id.startsWith('defence:'))) {
        sawDefence = true
        expect(ids[0]).toBe(ids.includes('defence:dodge') ? 'defence:dodge' : 'defence:defend')
      }
      save = step(save)
    }
    expect(sawAttack && sawDefence).toBe(true)
  })
})

describe('the blow that ended it', () => {
  it('closes on a cross with no figure, and whoever fell', () => {
    const attack = actionEntry('player', monsterOf('regular'), [playerBlowEvent(HIT)], 'Flurry')
    const entry = fatalEntry(attack, 'monster', monsterOf('regular'))
    expect(pillsOf(entry)).toEqual(['you', 'hit 8', 'died', 'it'])
    expect(glyphs(entry).at(-2)).toBe('tq-icon tq-combat-slain')
    // The working behind the pills before it is untouched.
    expect(narrationPills(entry).slice(0, 2)).toEqual(narrationPills(attack).slice(0, 2))
  })

  it('names the one who fell where that is the one who attacked', () => {
    const answered = actionEntry('monster', monsterOf('regular'), [monsterBlowEvent('defend', MISS, false), counterEvent(HIT)])
    expect(pillsOf(fatalEntry(answered, 'monster', monsterOf('regular')))).toEqual(['it', 'missed', 'countered 8', 'died', 'it'])
  })

  it('lands on the SPOILS screen, in place of its opening line', () => {
    // The round's log is spent at the boundary; the one thing worth carrying
    // across it is how the thing died, and it belongs behind the screen the
    // reader is now looking at rather than in front of it.
    const context = {
      save: emptySave(1), game: null, content: THOCKQUEST, catalog: CATALOG,
      items: ITEMS,
      traits: TRAITS,
      armor: NO_ARMOR, profile: null, held: [], describe: 'verbose' as const,
    }
    const entered = lootStage.enter(
      { encounterIndex: 2, screensLeft: 1, motes: 1, offersLoot: true, finalAction: ['the kill', 'before it'] },
      context,
      7,
    )
    expect(entered.narration).toEqual(['the kill', 'before it'])
  })

  it('stands behind the opening line when nothing was killed', () => {
    const context = {
      save: emptySave(1), game: null, content: THOCKQUEST, catalog: CATALOG,
      items: ITEMS,
      traits: TRAITS,
      armor: NO_ARMOR, profile: null, held: [], describe: 'verbose' as const,
    }
    const fled = lootStage.enter(
      { encounterIndex: 2, screensLeft: 1, motes: 1, offersLoot: false, finalAction: ['the last blow'] },
      context,
      7,
    )
    expect(fled.narration).toEqual(['It fled, leaving little.', 'the last blow'])
  })
})

describe('what the ring opens on when a blow is coming', () => {
  it('puts the class move between Dodge and the plain answers', () => {
    // The ring opens on its first cell, so the order IS the default a fast
    // player presses through. A move is what the class was chosen for, so it
    // outranks the generic Defend it stands in for.
    const move = { id: 'someMove' }
    const ranked = defencesOffered(true)
      .map((defence) => ({ defence, move: defence === 'tradeBlows' ? move : null }))
      .sort((left, right) => defenceRank(left.defence, left.move) - defenceRank(right.defence, right.move))
      .map(({ defence }) => defence)
    expect(ranked).toEqual(['dodge', 'tradeBlows', 'defend', 'flee'])
  })

  it('leaves the plain order alone when the class offers nothing', () => {
    const ranked = defencesOffered(true)
      .map((defence) => ({ defence, move: null }))
      .sort((left, right) => defenceRank(left.defence, left.move) - defenceRank(right.defence, right.move))
      .map(({ defence }) => defence)
    expect(ranked).toEqual(['dodge', 'defend', 'flee', 'tradeBlows'])
  })
})
