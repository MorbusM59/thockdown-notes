// What the run is FOR, and what its renown buys.
//
// Fame is the ladder gold feeds, on the same numbers stat points sit on
// (model/milestones.ts). What a point BUYS is the run's SHAPE: how much it can
// carry at once, and how much of that survives a level -- the two rules that
// were written as seams long before there was anything to put in them
// (model/gameState.ts's `carryLimit` and `keepAllowance`, both functions of
// the run precisely because "a fame unlock is expected to raise it").
//
// FAME IS SPENT WITHIN THE RUN. The original plan had it persist between runs;
// what persists instead will be a separate list of permanent unlocks, earned
// by what a run spent rather than carried over as currency. Those are not
// written and this screen does not anticipate them.
//
// THE GATE IS HERE, the same way it is on the stat-point screen beside this
// one: `buyFamePurchase` refuses what the run cannot afford or has already
// raised to its ceiling, and this screen declines to OFFER those, so a cell
// that is on the ring can always be taken. The full ladder -- every purchase,
// its price, and how far this run has taken it -- is on the way-back cell's
// detail, because a player saving up needs to see what they are saving for
// even while none of it is affordable.
//
// PUSHED and popped, exactly like the stat-point screen: looking at your
// renown mid-fight must give the fight back untouched.

import type { StageModule } from '../core/stage'
import { famePointsAvailable, fameReached } from '../model/gold'
import {
  BASE_CARRY_LIMIT,
  BASE_KEEP_ALLOWANCE,
  carryLimit,
  keepAllowance,
  playerTierOf,
  type GameRecord,
} from '../model/gameState'
import { BASE_PLAYER_TIER } from '../model/vectors'
import {
  canBuyMore,
  FAME_PURCHASES,
  FAME_PURCHASE_CEILING,
  famePurchaseById,
  type FamePurchase,
} from '../model/famePurchases'
import { FAME_STAGE_ID } from './ids'

const BACK_CHOICE = 'fame:back'
const CHOICE_PREFIX = 'fame:buy:'

/** The base a rule starts from, which is also what its ceiling is measured against. */
function baseFor(purchase: FamePurchase): number {
  if (purchase.rule === 'tier') return BASE_PLAYER_TIER
  return purchase.rule === 'carry' ? BASE_CARRY_LIMIT : BASE_KEEP_ALLOWANCE
}

/** What this run currently has of the rule a purchase raises. */
function standingFor(game: GameRecord, purchase: FamePurchase): number {
  if (purchase.rule === 'tier' || purchase.kind === null) return playerTierOf(game)
  return purchase.rule === 'carry' ? carryLimit(game, purchase.kind) : keepAllowance(game, purchase.kind)
}

/** The rule a purchase raises, named as the readout names it. */
function ruleWords(purchase: FamePurchase): string {
  if (purchase.rule === 'tier' || purchase.kind === null) return 'stat budget'
  const noun = purchase.kind === 'item' ? 'items' : 'traits'
  return purchase.rule === 'carry' ? `${noun} carried` : `${noun} kept between levels`
}

/** The same fact as prose, for the narration pill, where a readout's phrasing reads as broken English. */
function gainWords(purchase: FamePurchase): string {
  if (purchase.rule === 'tier' || purchase.kind === null) {
    return `Gain ${purchase.step} tier points, split the way you are built.`
  }
  const noun = purchase.kind === 'item' ? 'item' : 'trait'
  return purchase.rule === 'carry' ? `One more ${noun} carried.` : `One more ${noun} kept.`
}

/**
 * What buying this would DO, in the same shape the stat screen uses: the
 * number as it is and as it would be, read from the live rule rather than
 * restated, so it cannot disagree with what the purchase actually changes.
 */
function purchaseLines(game: GameRecord, purchase: FamePurchase): string[] {
  const now = standingFor(game, purchase)
  return [
    `${ruleWords(purchase)} ${now} → ${now + purchase.step}`,
    `${purchase.cost} fame, up to ${FAME_PURCHASE_CEILING[purchase.rule]}`,
  ]
}

/** The whole ladder, affordable or not -- what a player saving up is saving for. */
function ladderLines(game: GameRecord, waiting: number): string[] {
  return FAME_PURCHASES.map((purchase) => {
    const now = standingFor(game, purchase)
    const atCeiling = !canBuyMore(game.famePurchases, purchase, baseFor(purchase))
    const suffix = atCeiling
      ? 'at its limit'
      : waiting >= purchase.cost
        ? `${purchase.cost} to raise`
        : `${purchase.cost} fame`
    return `${purchase.name}: ${now} — ${suffix}`
  })
}

export const fameStage: StageModule = {
  id: FAME_STAGE_ID,
  title: 'Renown',

  enter: (_input, context, rng) => {
    const game = context.game
    if (!game) return { state: {}, rng }
    const waiting = famePointsAvailable(game.goldEarned, game.goldToNextFamePoint, game.famePointsSpent)
    return {
      state: {},
      narration: waiting > 0
        ? `**${waiting}** fame to spend.`
        : 'No fame yet. *Gold earns it.*',
      rng,
    }
  },

  present: (_state, context) => {
    const game = context.game
    const waiting = game
      ? famePointsAvailable(game.goldEarned, game.goldToNextFamePoint, game.famePointsSpent)
      : 0
    // THE STANDING on the pill and THE LADDER in its tooltip: the ladder is
    // five purchases, which is more than the strip holds beside anything,
    // and each one a player can afford is a cell of its own with its own
    // preview. What only this cell can say is where the run stands.
    const back = {
      id: BACK_CHOICE,
      label: 'Turn back',
      icon: 'tq-icon tq-controls-back',
      isBack: true,
      detail: game
        ? {
            title: 'Renown',
            lines: [
              `${fameReached(game.goldEarned, game.goldToNextFamePoint, game.famePointsSpent)} fame, ${waiting} to spend`,
              `Next at ${game.goldToNextFamePoint} gold`,
            ],
            more: ladderLines(game, waiting),
          }
        : { title: 'Renown', lines: ['There is no run to be famous for'] },
    }
    if (!game) return { screenKey: 'fame:none', choices: [back] }

    const affordable = FAME_PURCHASES.filter((purchase) => (
      purchase.cost <= waiting && canBuyMore(game.famePurchases, purchase, baseFor(purchase))
    ))
    return {
      // Keyed on what the run has BOUGHT as well as what it has spent, so
      // taking a purchase deals a new screen rather than leaving the ring on
      // a cell that has just changed meaning.
      screenKey: `fame:${game.famePointsSpent}:${game.famePurchases.length}`,
      choices: [
        ...affordable.map((purchase) => ({
          id: `${CHOICE_PREFIX}${purchase.id}`,
          label: purchase.name,
          icon: purchase.icon,
          detail: { title: purchase.name, lines: purchaseLines(game, purchase) },
        })),
        back,
      ],
    }
  },

  resolve: (state, choiceId, _context, rng) => {
    if (!choiceId.startsWith(CHOICE_PREFIX)) return { kind: 'pop', rng }
    const purchase = famePurchaseById(choiceId.slice(CHOICE_PREFIX.length))
    if (!purchase) return { kind: 'pop', rng }
    return {
      // STAYS on the screen rather than popping, unlike a stat point: these
      // come in fours at two prices, so a player with several points in hand
      // is usually making several decisions, and being thrown back to the
      // fight after each one would make the second cost a gauge press.
      kind: 'stay',
      state,
      effects: [
        { kind: 'buyFamePurchase', purchase: purchase.id },
        { kind: 'recordOutcome', outcome: 'fame-purchase-bought', payload: { purchase: purchase.id } },
      ],
      narration: `**${purchase.name}.** *${gainWords(purchase)}*`,
      rng,
    }
  },
}

export { FAME_STAGE_ID }
