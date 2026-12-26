// PREPARE: the one action that does nothing now.
//
// The fight's whole shape is that a player should not have to weigh two
// damage numbers twenty times a round -- so the ring is sorted strongest
// first and pressing it is playing well. Prepare is the exception that proves
// it, and it earns the exception by being a single decision with a single
// consequence: skip this action, and the next ATTACK is worth every stat you
// have at once.
//
// What it turns each stat into, per point, all at the same ten percent:
//
//   might       more damage
//   perception  more chance to land
//   luck        more chance to crit
//   agility     a chance to swing TWICE
//   charisma    a chance to take the rest of its round away
//
// ...and the strongest spell in reach rides along for free, on top of the
// attack rather than instead of it. Intellect is therefore in the list too,
// through the hand the round was dealt (model/spells.ts).
//
// The four stats that were already worth something in a fight are worth the
// same thing again here, and the two that were not -- Charisma and Intellect
// -- arrive as the two that turn a prepared attack into an event. That is the
// point of the action: it is the one place the whole stat block is spent at
// once, so a character built any way at all has something to do with it.
//
// SPENT BY AN ATTACK AND NOTHING ELSE. A spell cast while prepared leaves the
// preparation banked -- "the next attack" is the spec's wording and a spell
// is its own thing, with its own rider waiting.
//
// PREPARATIONS STACK, and the attack spends them ALL at once: two of them
// double every term above, guarantee the second swing at six Agility instead
// of risking it, and bring the rider down twice. It was a flag first, on the
// reading that a hoardable bonus is the opposite of a fight with no time to
// think in -- but the actions are the cost, and two actions spent aiming is
// a real bet rather than a hoard. The rider scales with the rest because
// halving one of six terms is the special case, not the rule.

import { nextChance, type RngState } from '../core/rng'
import type { ChanceAdjustment } from './chance'
import type { Blow, RoundState } from './combat'
import { isAnyoneDown, monsterActionsLeft, resolvePlayerAttack } from './combat'
import type { Monster } from './monsters'
import { castSpell, strongestOffered, type Spell } from './spells'
import type { DerivedStats, StatBlock } from './stats'
import type { Tactics } from './tactics'
import type { CombatMove } from './vectors'

/** What one point of any stat is worth to a prepared attack. One number, five uses. */
export const PREPARE_PER_POINT = 0.1

export const PREPARE_ICON = 'tq-icon tq-combat-prepare'

/**
 * What a prepared attack would do, in the words the ring's detail pill shows.
 *
 * `banked` is how many preparations are already in hand, so the cell can
 * promise what pressing it is actually worth rather than what one of them is.
 * Zero is the Prepare cell itself: what you would have after taking it.
 *
 * In the game's own terms (`+30% to Crit`, as an item says it) and WITHOUT
 * the terms worth nothing: a stat at zero adds nothing, and a line saying
 * `+0%` is a figure the eye stops on to learn that. The preview shares a strip
 * of about sixty characters with the fight's newest pill
 * (escapeMenu/chapterBarWidth.ts), so every term it drops is room the others
 * keep.
 */
export function prepareLines(stats: StatBlock, rider: Rider, banked = 1): string[] {
  const stacks = Math.max(1, banked)
  const percent = (points: number) => Math.round(Math.min(1, points * PREPARE_PER_POINT * stacks) * 100)
  const damage = Math.round(stats.might * PREPARE_PER_POINT * stacks * 100)
  const terms = (...pairs: readonly (readonly [number, string])[]) => pairs
    .filter(([value]) => value > 0)
    .map(([value, words]) => words.replace('#', String(value)))
    .join(', ')
  const lines = [
    terms([damage, '+#% Damage'], [percent(stats.perception), '+#% to Hit'], [percent(stats.luck), '+#% to Crit']),
    terms([percent(stats.agility), '#% to strike twice'], [percent(stats.charisma), '#% to end its round']),
    rider ? `${rider === 'undealt' ? 'The best spell dealt with it' : rider.name} rides along${stacks > 1 ? ` ×${stacks}` : ''}` : '',
  ].filter((line) => line.length > 0)
  return lines.length > 0 ? lines : ['Nothing yet, at these stats']
}

/**
 * The spell a prepared attack carries: the strongest in the hand it is struck
 * with. While the attack is still to come that hand has not been dealt (each
 * action deals its own, model/spells.ts), so it has no name yet: `undealt`.
 * Naming the spell in the hand Prepare itself was taken with promised one the
 * attack then did not have.
 */
type Rider = Spell | 'undealt' | null

/** What a preparation being taken now can promise of its spell: one, with any Intellect at all. */
export function riderToCome(stats: StatBlock): Rider {
  return stats.intellect > 0 ? 'undealt' : null
}

interface PreparedInput {
  state: RoundState
  monster: Monster
  playerStats: StatBlock
  playerDerived: DerivedStats
  playerChances?: Readonly<Record<'hitChance' | 'critChance', ChanceAdjustment>>
  playerTactics: Tactics
  playerRegularDamage: number
  /** The armed class move: what is aimed is the attack its cell names. */
  move?: CombatMove | null
  successAdjust?: number
  rng: RngState
}

export interface PreparedAttack {
  state: RoundState
  /** Every blow of every swing: two swings when Agility came up, and as many blows each as the move strikes. */
  blows: Blow[]
  /** Whether Charisma came up and took the rest of its round away. */
  stunned: boolean
  /** The spell that rode along, and what it did. Null when nothing was in reach. */
  rider: { spell: Spell; blows: Blow[] } | null
  rng: RngState
}

/**
 * A banked preparation, spent.
 *
 * ORDER MATTERS in exactly one place: the swings land before the stun, so a
 * monster whose round is taken away has already been hit for it. Everything
 * else here is independent.
 *
 * The rider fires ONCE however many times the attack swung. "On top of its
 * regular attack" is one spell on one action, and a doubled Meteor would be
 * a round the fight never recovers from -- which is not what a ten-percent
 * chance should be able to buy.
 */
export function resolvePreparedAttack(input: PreparedInput): PreparedAttack {
  const stats = input.playerStats
  // EVERY TERM SCALES WITH THE COUNT. One preparation is the unit; two is
  // twice of each, which is what "double prepare doubles the stats" means.
  const stacks = Math.max(1, input.state.prepared)
  // A SHARE OF THE REMAINDER, exactly as an item's boost is: "+10% hit chance
  // per point" takes a tenth of the MISSES per point, and composes with
  // whatever an item already did to the same roll by multiplying into the same
  // factor (model/chance.ts). It was points ADDED to the chance first, which
  // made a prepared attack at Perception 6 plus two chalk items a certainty --
  // and made Prepare the only thing in the game working in a second currency.
  const bump = (adjustment: ChanceAdjustment | undefined, points: number): ChanceAdjustment => ({
    failureKeep: (adjustment?.failureKeep ?? 1) * Math.max(0, 1 - points * PREPARE_PER_POINT * stacks),
    successKeep: adjustment?.successKeep ?? 1,
  })

  const sharpened: DerivedStats = {
    ...input.playerDerived,
    damageMultiplier: input.playerDerived.damageMultiplier * (1 + stats.might * PREPARE_PER_POINT * stacks),
  }
  const chances = {
    hitChance: bump(input.playerChances?.hitChance, stats.perception),
    critChance: bump(input.playerChances?.critChance, stats.luck),
  }

  // TWICE is decided before either swing, so the two are one decision rather
  // than a second roll the first swing's outcome could colour.
  const twice = nextChance(input.rng, Math.min(1, stats.agility * PREPARE_PER_POINT * stacks))
  let rng = twice.rng
  // ALL of them are spent HERE, whatever else follows -- there is no path out
  // of this function that leaves any banked.
  let state: RoundState = { ...input.state, prepared: 0 }
  const blows: Blow[] = []

  const swings = twice.value ? 2 : 1
  for (let swing = 0; swing < swings && !isAnyoneDown(state, input.monster); swing += 1) {
    const struck = resolvePlayerAttack({
      // The SECOND swing is free: one action is spent, however many times it
      // lands, so each swing is struck as that one action.
      state: { ...state, playerActionsSpent: input.state.playerActionsSpent },
      monster: input.monster,
      playerStats: stats,
      playerDerived: sharpened,
      playerChances: chances,
      playerTactics: input.playerTactics,
      playerRegularDamage: input.playerRegularDamage,
      move: input.move,
      isFinalSwing: swing === swings - 1,
      successAdjust: input.successAdjust,
      rng,
    })
    state = struck.state
    blows.push(...struck.blows)
    rng = struck.rng
  }

  const stun = nextChance(rng, Math.min(1, stats.charisma * PREPARE_PER_POINT * stacks))
  rng = stun.rng
  if (stun.value) {
    state = { ...state, monsterActionsSpent: state.monsterActionsSpent + monsterActionsLeft(state, input.monster), monsterDone: true }
  }

  const spell = isAnyoneDown(state, input.monster) ? null : strongestOffered(state.spellReach)
  let rider: PreparedAttack['rider'] = null
  if (spell) {
    const riderBlows: Blow[] = []
    // ONCE PER PREPARATION, like everything else here. However many times the
    // attack SWUNG is a different question and does not multiply it: the
    // swings are one action's worth of blows, the preparations are what was
    // paid for them.
    for (let cast = 0; cast < stacks; cast += 1) {
      const fired = castSpell({
        spell,
        state,
        monster: input.monster,
        playerStats: stats,
        playerDerived: sharpened,
        playerChances: chances,
        successAdjust: input.successAdjust,
        rng,
        // It rides on the attack's action. Nothing extra is spent.
        spendsAction: false,
      })
      state = fired.state
      rng = fired.rng
      riderBlows.push(...fired.blows)
    }
    rider = { spell, blows: riderBlows }
  }

  return { state, blows, stunned: stun.value, rider, rng }
}
