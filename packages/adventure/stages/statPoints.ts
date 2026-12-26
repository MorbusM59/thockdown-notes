// Spending a stat point: the one place a character grows by decision rather
// than by what a fight happened to drop.
//
// SPENDABLE AT ANY TIME is the design's own wording, and it is now literally
// true: the way in is the rail's STAR GAUGE, pressed, on whatever screen the
// player is looking at (see escapeMenuContract.ts's `EscapeMenuChromeGauge`).
// It used to be a cell on the hub, which could only ever mean "spendable when
// the level lets you" -- and putting that cell on every screen instead was
// never on offer, because a cell standing in the middle of a fight is a
// decision taken while a monster waits. The gauge is not a cell: it is the
// place the quantity is already reported, and pressing it goes to where that
// quantity is spent. The decision itself is still taken in the ring.
//
// PUSHED, so whatever is underneath is untouched and comes back exactly as it
// was: the hub keeps the encounter it had already rolled (a replace would
// re-enter it and draw a different set of monsters, turning "spend a point"
// into "reroll the encounter"), and a fight keeps its round mid-swing.
//
// THE GATE IS HERE, not in whoever offers the way in, and that is the whole
// difference reachability made. `allocateStatPoint` declines when the ladder
// has nothing waiting, but `adjustBaseStat` -- emitted beside it, because
// which stat is the game's business and the ladder is the platform's -- does
// not, so a screen that offered its stat cells with no point waiting would
// hand out the stat for free. The stats are offered only when there is a
// point to spend; otherwise the screen says so and the only cell is the way
// back out.
//
// There is no confirmation: the ring's centre names the cell you are about to
// activate and its detail says what the point would do, so the decision is
// made before the press rather than after it. There IS a way back, which
// there was not when the only route in was choosing to spend -- arriving by
// pressing a gauge has to be undoable by not choosing anything.

import type { StageContext, StageModule } from '../core/stage'
import type { Effect } from '../model/effects'
import { statPointsAvailable } from '../model/motes'
import { BASE_STAT_CAP, STAT_ICONS, STAT_KEYS, STAT_LABELS, type StatKey } from '../model/stats'
import { STAT_POINT_STAGE_ID } from './ids'
import { profileChanges } from './profileChanges'

const BACK_CHOICE = 'statPoint:back'

/**
 * How many of a point's changes the bar shows beside the stat itself; the
 * tooltip has the rest (choiceWidth.contract.test.ts holds what fits).
 */
const CHANGES_SHOWN = 2

/** What spending the point does to the run, for its preview and for the spending alike. */
function spendEffects(stat: StatKey): Effect[] {
  return [
    { kind: 'adjustBaseStat', stat, amount: 1 },
    { kind: 'allocateStatPoint' },
    { kind: 'recordOutcome', outcome: 'stat-point-spent', payload: { stat } },
  ]
}

/**
 * What one point in this stat would change about THIS character, found by
 * spending it (stages/profileChanges.ts). The base stat's own line leads: it
 * is the figure the point goes into.
 */
function pointPreview(stat: StatKey, base: number, context: StageContext): { lines: string[]; more: string[] } {
  const found = profileChanges(context, spendEffects(stat))
  const changes = found ? [...found.maxHealth, ...found.armor, ...found.derived] : []
  // These two govern rolls no profile holds.
  if (stat === 'intellect') changes.push('Spell access and omen choices')
  if (stat === 'charisma') changes.push('Charm foes to disrupt their turns')
  return {
    lines: [`${STAT_LABELS[stat]} ${base} → ${base + 1}`, ...changes.slice(0, CHANGES_SHOWN)],
    more: changes.slice(CHANGES_SHOWN),
  }
}

/** The screen's opening line; exported for choiceWidth.contract.test.ts. */
export function pointsWaiting(waiting: number): string {
  return `**${waiting} stat point${waiting === 1 ? '' : 's'}.**`
}

export const statPointStage: StageModule = {
  id: STAT_POINT_STAGE_ID,
  title: 'Reflection',

  enter: (_input, context, rng) => {
    const game = context.game
    const waiting = game
      ? statPointsAvailable(game.experienceEarned, game.experienceToNextStatPoint, game.statPointsSpent)
      : 0
    const capped = game && STAT_KEYS.every((stat) => game.baseStats[stat] >= BASE_STAT_CAP)
    return {
      state: {},
      narration: capped ? `All base stats at maximum (${BASE_STAT_CAP}).` : waiting > 0
        ? pointsWaiting(waiting)
        : 'No stat points yet. *Motes earn them.*',
      rng,
    }
  },

  present: (_state, context) => {
    // BASE stats, not effective: a point goes into what the character IS, and
    // showing the item-inflated figure would promise a different number than
    // the one that changes.
    const game = context.game
    const stats = game?.baseStats
    const back = {
      id: BACK_CHOICE,
      label: 'Turn back',
      icon: 'tq-icon tq-controls-back',
      isBack: true,
      detail: { title: 'Turn back', lines: ['Nothing is spent'] },
    }
    const waiting = game
      ? statPointsAvailable(game.experienceEarned, game.experienceToNextStatPoint, game.statPointsSpent)
      : 0
    if (!stats || waiting <= 0) return { screenKey: 'statPoint:none', choices: [back] }
    return {
      screenKey: `statPoint:${game?.statPointsSpent ?? 0}`,
      choices: [
        ...STAT_KEYS.filter((stat) => stats[stat] < BASE_STAT_CAP).map((stat) => ({
          id: `statPoint:${stat}`,
          label: STAT_LABELS[stat],
          icon: STAT_ICONS[stat],
          detail: { title: STAT_LABELS[stat], ...pointPreview(stat, stats[stat], context) },
        })),
        back,
      ],
    }
  },

  resolve: (_state, choiceId, context, rng) => {
    const stat = STAT_KEYS.find((candidate) => `statPoint:${candidate}` === choiceId)
    if (!stat) return { kind: 'pop', rng }
    const before = context.game?.baseStats[stat] ?? 0
    if (before >= BASE_STAT_CAP) return { kind: 'pop', rng }

    return {
      kind: 'pop',
      // TWO effects, and the split is the platform's rule showing through:
      // which stat is the game's business (`adjustBaseStat`) and the ladder
      // is the platform's (`allocateStatPoint`). The order matters only in
      // that both are applied before anything reads the profile again.
      effects: spendEffects(stat),
      // The figure, not a sentiment: a point is a number moving, and the
      // number is what the reader goes looking for afterwards.
      narration: `**${STAT_LABELS[stat]} ${before} → ${before + 1}.**`,
      rng,
    }
  },
}

export { STAT_POINT_STAGE_ID }
