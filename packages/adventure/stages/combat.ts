// A fight, one action at a time.
//
// The round engine (`model/combat.ts`) decides everything; this stage's whole
// job is to turn each of its steps into ONE ring question and to carry the
// answer back. That is why nothing here loops: every action in a round is a
// choice the player makes, their own offensively and the monster's
// reactively, so the stage must come to rest between each of them.
//
// THE ROUND'S LOG IS THIS STAGE'S OWN. Every action prepends an entry to it
// (combatLog.ts) and the next round opens by cutting it back to a single
// status pill, so the bar carries exactly one round of history, newest at the
// head. It lives in stage state rather than in the director because WHEN a
// log is spent is a rule about rounds, and the director holds no rules --
// see core/stage.ts on why narration is handed back whole instead of appended.
//
// TWO THINGS ARE ROLLED AND STORED, never rolled while presenting: whose
// action it is, and whether Dodge is on the table. `present` gets no random
// state (see core/stage.ts), and a choice that appeared because a roll had
// already succeeded is the platform's own rule -- picking Dodge cannot fail,
// because Dodge being there IS the success.

import type { JsonObject } from '../core/json'
import type { StageModule, Transition } from '../core/stage'
import type { RngState, Roll } from '../core/rng'
import type { StageContext } from '../core/stage'
import type { Effect } from '../model/effects'

import { NO_SPELLS } from '../model/spellReach'
import {
  beginRound, combatStatus, DEFENCES, defencesOffered, monsterActionsLeft, playerActionsLeft, resolveMonsterAttack,
  playerStrikeChance, pursuitChance, resolvePlayerAttack, rollActor, rollDodgeOffered, roundActionPosition, roundFromJson, roundToJson,
  UNTOUCHED_FIGHT, type CombatStatus, type Defence, type RoundState,
} from '../model/combat'
import type { EffectiveProfile } from '../model/modifiers'
import { CHANCE_SPECS, type DerivedStats, type ChanceKey } from '../model/stats'
import { resolveChanceWith, type ChanceSide } from '../model/chance'
import { resolveRunProfile, runClass, runTuning } from '../model/gameState'

/**
 * The thumb every roll in this fight reads: `runTuning`'s answer, never the
 * run record's own field. The record keeps what the run BEGAN with; free
 * mode's live slider and the guardian floor (model/guardian.ts) both live in
 * `runTuning`, and reading `game.successAdjust` here bypassed both -- every
 * roll ignored the guardian and the options panel's Luckiness entirely.
 */
function successAdjustOf(context: StageContext): number | undefined {
  return context.game ? runTuning(context.game, context.save.settings).successAdjust : undefined
}
import {
  castSpell, endOfRoundTicks, igniteTick, rollSpellReach, SPELLS, spellsOffered, strongestOffered,
  type Spell,
} from '../model/spells'
import { charmCheckChance, charmsOf, interceptMonsterAction, rollCharms } from '../model/charm'
import { rewardFor } from '../model/rewards'
import { poisonDamage } from '../model/tactics'
import { damageFrom } from '../model/monsters'
import { PREPARE_ICON, prepareLines, resolvePreparedAttack, riderToCome } from '../model/prepare'
import {
  actionEntry, blowDetail, blowEvents, charmEntry, charmStatusPill, counterEvent, ENCOUNTER_INTRO, fatalEntry,
  monsterIcon, monsterBlowEvent, playerBlowEvent, poisonEntry, prepareEvent, spellEvent, statusPill, stunEvent,
} from './combatLog'
import type { Monster } from '../model/monsters'
import { monsterFor, monsterName, offerFromJson, offerToJson, vectorsOf } from './encounter'
import { regionOf } from '../content'
import type { EncounterOffer } from '../model/encounterOffers'
import type { MonsterMoment } from '../model/monsters'
import type { ActionPosition } from '../model/modifiers'
import { armMove, describeCounter, moveById, moveLine, type MoveSituation } from '../model/moves'
import { defenceCounter } from '../model/defences'
import type { CombatClass } from '../model/vectors'
import { COMBAT_STAGE_ID, ENCOUNTER_SELECT_STAGE_ID, LOOT_STAGE_ID, WELCOME_STAGE_ID } from './ids'


/**
 * The action names the choice. The log can show a different outcome, such as a miss.
 */
const DEFENCE_LABELS: Readonly<Record<Defence, { label: string; icon: string }>> = {
  dodge: { label: 'Dodge', icon: 'tq-icon tq-derived-dodge' },
  defend: { label: 'Defend', icon: 'tq-icon tq-combat-defend' },
  flee: { label: 'Flee', icon: 'tq-icon tq-combat-flee' },
  tradeBlows: { label: 'Trade Blows', icon: 'tq-icon tq-combat-trade-blows' },
}

/**
 * Where a defence sits on the ring, given whether a class move stands in for
 * it. Dodge first (it costs nothing and takes nothing), then the class's own
 * answer, then the plain ones. Ties keep `DEFENCES`' order, because a sort
 * is stable.
 */
export function defenceRank(defence: Defence, move: { id: string } | null): number {
  if (defence === 'dodge') return 0
  return move ? 1 : 2
}

const ATTACK_ICON = 'tq-icon tq-combat-attack'

const PREPARE_CHOICE = 'combat:prepare'

/**
 * What the attack cell says: the move's own name, and how loaded it is.
 *
 * LOADED says so on the cell, and says HOW loaded: a banked preparation is
 * worth nothing the player cannot see, and with them stacking the count is
 * the whole of what pressing this is worth. Written once because a class move
 * renames the cell and the two facts have to compose -- "Haymaker, aimed x2"
 * rather than either one of them winning.
 */
function attackLabel(name: string, prepared: number): string {
  if (prepared > 1) return `${name}, aimed \u00d7${prepared}`
  return prepared === 1 ? `${name}, aimed` : name
}

/** A stored dodge roll, back as itself. Written by `resting`, read here. */
function readRoll(value: JsonObject | null): Roll | null {
  if (!value) return null
  const { rolled, needed, passed } = value as Record<string, unknown>
  if (typeof rolled !== 'number' || typeof needed !== 'number') return null
  return { rolled, needed, passed: passed === true }
}

/** One id shape for every spell cell, so `present` and `resolve` cannot disagree. */
function spellChoiceId(spell: Spell): string {
  return `spell:${spell.id}`
}

interface CombatState extends JsonObject {
  offer: JsonObject
  round: JsonObject
  /** Whose action this is. Null only where there is no profile to roll one for. */
  actor: 'player' | 'monster' | null
  dodgeOffered: boolean
  /** The roll that put Dodge on the table, so a dodged blow can show its working. */
  dodgeRoll: JsonObject | null
  /**
   * THE ARMED CLASS MOVES for the question now on screen (model/moves.ts).
   *
   * `playerMove` is what stands in for Attack on the player's own action;
   * `defenceMoves` maps each defence the player may pick to the move that
   * stands in for it. Both are rolled once, when the action is armed, and
   * stored -- because `present` may not roll, and a move re-decided on every
   * render would change while the player was reading it. The cell is named
   * after the stored id and the resolve applies the stored id, so what the
   * ring promised and what the blow did cannot disagree.
   */
  playerMove: string | null
  defenceMoves: JsonObject
  /** This round's pills, newest first. Cut back to the status pill each round. */
  log: string[]
  /** Number of leading pills produced since the last choice, including any round opening. */
  latestCount: number
}

function readState(state: JsonObject): CombatState {
  return {
    offer: (typeof state.offer === 'object' && state.offer !== null && !Array.isArray(state.offer) ? state.offer : {}) as JsonObject,
    round: (typeof state.round === 'object' && state.round !== null && !Array.isArray(state.round) ? state.round : {}) as JsonObject,
    actor: state.actor === 'player' || state.actor === 'monster' ? state.actor : null,
    dodgeOffered: state.dodgeOffered === true,
    dodgeRoll: (typeof state.dodgeRoll === 'object' && state.dodgeRoll !== null && !Array.isArray(state.dodgeRoll)
      ? state.dodgeRoll
      : null) as JsonObject | null,
    playerMove: typeof state.playerMove === 'string' ? state.playerMove : null,
    defenceMoves: (typeof state.defenceMoves === 'object' && state.defenceMoves !== null && !Array.isArray(state.defenceMoves)
      ? state.defenceMoves
      : {}) as JsonObject,
    latestCount: typeof state.latestCount === 'number' ? state.latestCount : 1,
    log: Array.isArray(state.log) ? state.log.filter((entry): entry is string => typeof entry === 'string') : [],
  }
}

/**
 * What happened when the next action was armed: either there is a question to
 * ask, or a charm already answered it.
 */
type Armed =
  | ArmedQuestion & { kind: 'armed'; rng: RngState }
  /** A charm fired: the action is SPENT, the round moved, and nobody was asked. */
  | { kind: 'charmed'; round: RoundState; entry: string; rng: RngState }

interface ArmedQuestion {
      actor: 'player' | 'monster' | null
      dodgeOffered: boolean
      dodgeRoll?: Roll | null
      /**
       * The round with this action's own hand in it. `spellReach` is a fact
       * about the ACTION about to be taken, not about the round -- it is
       * NO_SPELLS whenever the question is not the player's, so the field can
       * never claim a hand nobody was dealt.
       */
      round?: RoundState
      /** The move standing in for Attack, where this action is the player's. */
      playerMove?: string | null
      /** The move standing in for each defence, where this action is the monster's. */
      defenceMoves?: JsonObject
}

/** Nobody to roll an action for, or the bound on automatic steps reached: the screen that gets the player out. */
const NO_QUESTION: ArmedQuestion = { actor: null, dodgeOffered: false }

/**
 * WHAT A CLASS MOVE'S TRIGGER READS, off the round and the profile.
 *
 * `actionsLeftThisRound` INCLUDES the action about to be taken, so 1 means
 * this is the last one -- which is the reading `lastActionOfRound` wants and
 * is the same convention `roundActionPosition` already uses for the items
 * that promise something on a round's edges. Two different answers to "is
 * this the last action" would be two rules.
 */
function moveSituationFor(
  round: RoundState,
  side: 'player' | 'monster',
  derived: DerivedStats,
  monster: Monster,
): MoveSituation {
  const spent = side === 'player' ? round.playerActionsSpent : round.monsterActionsSpent
  const left = side === 'player'
    ? playerActionsLeft(round, derived)
    : monsterActionsLeft(round, monster)
  // BOTH SIDES, because a move may be about either: `health` reads the
  // actor's and `targetHealth` reads whoever is across from them, and the
  // fight is the only place both are in hand at once.
  return {
    // The first action of the ENCOUNTER is the first action of its first
    // round, which is the one thing the round number is here for.
    actionsTakenThisEncounter: round.roundNumber <= 1 ? spent : spent + 1,
    actionsSpentThisRound: spent,
    actionsLeftThisRound: Math.max(1, left),
    healthFraction: healthFractionOf(side, round, derived, monster),
    opponentHealthFraction: healthFractionOf(side === 'player' ? 'monster' : 'player', round, derived, monster),
  }
}

/** One side's health as a fraction of its own maximum, 0..1. */
export function healthFractionOf(
  side: 'player' | 'monster',
  round: RoundState,
  derived: DerivedStats,
  monster: Monster,
): number {
  const maxHitPoints = side === 'player' ? derived.maxHitPoints : monster.maxHitPoints
  const current = side === 'player' ? round.playerHitPoints : maxHitPoints - round.monsterDamageTaken
  return maxHitPoints > 0 ? Math.max(0, Math.min(maxHitPoints, current)) / maxHitPoints : 1
}

/**
 * Rolls whose action is next, Dodge's availability when it turns out to be
 * the monster's -- and, before either, whether a charm takes that action away
 * from it (model/charm.ts).
 *
 * THE CHARM IS ROLLED HERE rather than when a defence is answered, and that
 * is the whole reason this function can come back having already advanced the
 * fight. Asking the player to pick a defence and then telling them the blow
 * never came costs a press to learn that nothing happened.
 */
/**
 * The armed move for each defence on offer, as a plain id map.
 *
 * In `defencesOffered`'s own order so the rolls are taken in a fixed one --
 * a map built by iterating an unordered set would make the seeded stream
 * depend on iteration order, which is the kind of thing that is right on
 * every machine until it is not.
 */
function armDefenceMoves(
  combatClass: CombatClass | null,
  dodgeOffered: boolean,
  situation: MoveSituation,
  rng: RngState,
): { moves: JsonObject; rng: RngState } {
  const moves: Record<string, string> = {}
  let current = rng
  for (const defence of defencesOffered(dodgeOffered)) {
    const armed = armMove(combatClass, defence, situation, current)
    current = armed.rng
    if (armed.move) moves[defence] = armed.move.id
  }
  return { moves: moves as JsonObject, rng: current }
}

function armNextAction(
  round: RoundState,
  monster: Monster,
  context: StageContext,
  rng: RngState,
): Armed {
  const derived = context.profile?.derived
  if (!derived) return { kind: 'armed', actor: null, dodgeOffered: false, rng }
  const picked = rollActor(round, monster, derived, rng)
  if (picked.actor !== 'monster') {
    // THE HAND IS DEALT PER ACTION. It was dealt per ROUND at first, on the
    // argument that the ring's first cell should not move under a fast
    // player -- which turned out to be the wrong trade: a round that reached
    // Meteor reached it for every action in that round, and a Meteor STREAK
    // is not what a one-in-twelve chance is meant to buy. Rolled here, the
    // table is re-asked every time the player is about to act, which is what
    // `(intellect - level) / 12` reads as a chance OF.
    const dealt = rollSpellReach(context.profile?.stats.intellect ?? 0, picked.rng)
    if (picked.actor !== 'player') {
      return { kind: 'armed', actor: picked.actor, dodgeOffered: false, round: { ...round, spellReach: NO_SPELLS }, rng: picked.rng }
    }
    // THE PLAYER'S CLASS MOVE, armed with the hand. Rolled here and stored,
    // for the same reason the hand is: a move that fires on a chance must be
    // decided once, before the ring shows it, or the cell would change under
    // the reader (model/moves.ts).
    const armed = armMove(
      context.game ? runClass(context.game, context.content) : null,
      'attack',
      moveSituationFor(round, 'player', derived, monster),
      dealt.rng,
    )
    return {
      kind: 'armed',
      actor: 'player',
      dodgeOffered: false,
      round: { ...round, spellReach: dealt.reach },
      playerMove: armed.move?.id ?? null,
      rng: armed.rng,
    }
  }

  if (context.profile) {
    const charmed = interceptMonsterAction({
      state: round,
      monster,
      playerStats: context.profile.stats,
      successAdjust: successAdjustOf(context),
      rng: picked.rng,
    })
    if (charmed.interception) {
      const { effect, damage, roll, state } = charmed.interception
      return {
        kind: 'charmed',
        round: state,
        entry: charmEntry(effect, monster, damage, roll),
        rng: charmed.rng,
      }
    }
    // The player's own dodge, with their own adjustment: an item that says
    // "+20% dodge" has to move the roll that decides whether Dodge is on the
    // table, or it moves nothing at all (model/chance.ts).
    //
    // Resolved FOR THIS ACTION (`actingProfile`), because the action about to
    // be armed is a monster's and an item that promises something on the
    // round's first or last action can only reach a defence here -- the
    // defence itself rolls nothing.
    const defending = actingProfile(context, round, monster) ?? context.profile
    const dodge = rollDodgeOffered({
      defenderStats: defending.stats,
      attackerStats: monster.stats,
      adjustment: defending.chances.dodgeChance,
      defender: 'player',
      successAdjust: successAdjustOf(context),
      rng: charmed.rng,
    })
    // ONE MOVE PER DEFENCE THE PLAYER MAY PICK, armed together. All four are
    // asked rather than only the one they end up choosing, because the CELL
    // has to say what it does before it is pressed -- a Duelist's Defend is
    // "Riposte" on the ring, not a surprise after the fact.
    const defences = armDefenceMoves(
      context.game ? runClass(context.game, context.content) : null,
      dodge.offered,
      moveSituationFor(round, 'player', derived, monster),
      dodge.rng,
    )
    return {
      kind: 'armed',
      actor: 'monster',
      dodgeOffered: dodge.offered,
      // The roll that PUT Dodge on the table travels with the action, because
      // it is the only number a dodged blow has to show for itself: picking
      // Dodge cannot fail, so nothing is rolled when the player answers.
      dodgeRoll: dodge.roll,
      round: { ...round, spellReach: NO_SPELLS },
      defenceMoves: defences.moves,
      rng: defences.rng,
    }
  }

  return {
    kind: 'armed',
    actor: 'monster',
    dodgeOffered: false,
    round: { ...round, spellReach: NO_SPELLS },
    rng: picked.rng,
  }
}

/**
 * What the RECORD has to be told about an action, on top of what the round
 * state already knows.
 *
 * The round is the fight's working copy -- it has to be, because a fight is
 * resolved a step at a time and the engine takes the whole state as one
 * value. But the game record is what survives the fight, so damage and armor
 * decay are mirrored onto it as they happen. Without this the round would
 * end and every blow taken would evaporate with it.
 */
function recordChanges(before: RoundState, after: RoundState): Effect[] {
  const effects: Effect[] = []
  const damage = before.playerHitPoints - after.playerHitPoints
  if (damage !== 0) effects.push({ kind: 'adjustHitPoints', amount: -damage })
  // PER PIECE, and only the ones that moved: armor belongs to the item now
  // (model/armor.ts), so the fight mirrors back points rather than a pool. The
  // natural pool is not here at all -- nothing can wear it, so there is
  // nothing about it for a fight to report.
  const wasPoints = new Map(before.playerArmor.pieces.map((piece) => [piece.itemId, piece.points]))
  const worn = after.playerArmor.pieces
    .filter((piece) => wasPoints.get(piece.itemId) !== piece.points)
    .map((piece) => ({ itemId: piece.itemId, points: piece.points }))
  if (worn.length > 0) effects.push({ kind: 'setArmor', pieces: worn })
  return effects
}

/**
 * The actions the monster lost to what the player just did, as an event, read
 * off the round rather than off the move or the spell: it says what was taken,
 * and nothing where there was nothing left to take. `before` counts the
 * monster's own action as spent already where it was the one acting.
 */
function stunsOn(monster: Monster, before: RoundState, after: RoundState, isReply = false): string[] {
  const left = monsterActionsLeft({ ...before, monsterDamageTaken: after.monsterDamageTaken }, monster)
  const taken = after.monsterActionsSpent - before.monsterActionsSpent
  return taken > 0 && left > 0 ? [stunEvent('monster', Math.min(taken, left), taken >= left, isReply)] : []
}

/** The same for the actions the player lost to the monster's move. */
function stunsOnPlayer(derived: DerivedStats, before: RoundState, after: RoundState): string[] {
  const left = playerActionsLeft(before, derived)
  const taken = after.playerActionsSpent - before.playerActionsSpent
  return taken > 0 && left > 0 ? [stunEvent('player', Math.min(taken, left), taken >= left)] : []
}

/**
 * THE PLAYER AS THEY ARE FOR *THIS ACTION*, which is not always the same thing
 * as the player.
 *
 * `context.profile` is resolved once per director tick, in the situation the
 * run is in -- hit points and nothing else. An item that promises something on
 * the round's FIRST or LAST action (model/modifiers.ts's
 * `derivedPercentOnAction`) needs the profile resolved in a situation that
 * knows which action is about to be taken, and only the fight knows that.
 *
 * Resolved HERE and handed to the exchange, rather than the exchange being
 * taught about rounds: the conditional mechanism is `resolveProfile`'s, exactly
 * as the below-hit-points one is, so there is one place where a condition can
 * be got wrong instead of two.
 *
 * The action COUNT it reads is the plain profile's, deliberately: an effect
 * that adds actions on the last action of a round would otherwise be deciding
 * when the last action is.
 *
 * THROUGH `resolveRunProfile`, which is the point of there being one resolver.
 * This called `resolveProfile` directly with `game.baseStats` and the held
 * modifiers, which is the same triple the resolver exists to stop anybody
 * spelling out -- and it silently dropped the run's build and species, so a
 * Davalian's "+75% damage on the first action of a round" was resolved by a
 * profile that had never heard of Davalians. The one call site that most
 * needed the vectors was the one that left them out.
 */
function actingProfile(context: StageContext, round: RoundState, monster: Monster): EffectiveProfile | null {
  const base = context.profile
  const game = context.game
  if (!base || !game) return base
  // NO SHORTCUT any more. This used to hand back the unconditioned profile
  // unless the action sat on a round's edge, which was true while the edge
  // was the only thing the situation could decide. It now also carries who is
  // being hit, and an early return on the edge alone would silently drop every
  // `subject: 'target'` effect in the middle of a round -- the exact shape of
  // defect rule 4 is about. Resolving is arithmetic over a handful of
  // modifiers, and it happens once per action.
  return resolveRunProfile(game, context.content, context.held, {
    hitPoints: game.hitPoints,
    actionPosition: roundActionPosition(round, base.derived, monster),
    opponentHealthFraction: healthFractionOf('monster', round, base.derived, monster),
  })
}

/**
 * The round a combat screen stands on, with the player's Health and armor off
 * the RUN's record. A stat point spent in the middle of a fight changes them
 * there, and the round's own copies would be from before it.
 */
function storedRound(state: CombatState, context: StageContext): RoundState {
  const round = roundFromJson(state.round)
  return context.game ? { ...round, playerHitPoints: context.game.hitPoints, playerArmor: context.armor } : round
}

/** The player as the round now has them, which is ahead of the record until the step ends. */
function contextInRound(context: StageContext, round: RoundState): StageContext {
  if (!context.game || !context.profile || context.game.hitPoints === round.playerHitPoints) return context
  const game = { ...context.game, hitPoints: round.playerHitPoints }
  return {
    ...context,
    game,
    profile: resolveRunProfile(game, context.content, context.held, { hitPoints: round.playerHitPoints }),
  }
}

/**
 * HOW MANY TIMES THE FIGHT MAY STEP FORWARD WITHOUT ASKING ANYTHING.
 *
 * A terminator, not a rule, in the same spirit as the bolt's strike cap. Every
 * pass of the loop below either ends the fight, spends one of the monster's
 * actions to a charm, or opens a round -- the first two are bounded by the
 * pools, and opening a round is bounded only while the player has actions to
 * be asked about. A character whose `actionsPerRound` some modifier drove to
 * zero has none, and would open rounds forever. Reaching the bound lands on
 * the same "this fight cannot proceed" screen an absent monster does, which
 * is the honest thing for it to be.
 */
const MAX_AUTOMATIC_STEPS = 64

/**
 * WHAT POISON TAKES when the round turns over, from both sides at once.
 *
 * The pool belongs to whoever LAID it and is owed by the other, which is why
 * the player's tally pays the monster and vice versa. It is not spent by
 * paying: a poisoned thing stays poisoned and is bitten again next round,
 * which is what makes landing often compound (model/tactics.ts).
 *
 * Pure, and hands back pills rather than writing any: this is the stage's
 * own step, and a stage never writes.
 */
function payPoison(
  round: RoundState,
  monster: Monster,
): { round: RoundState; pills: string[] } {
  const onMonster = poisonDamage(round.tallies.player)
  const onPlayer = poisonDamage(round.tallies.monster)
  let next = round
  const pills: string[] = []
  if (onMonster > 0) {
    next = { ...next, monsterDamageTaken: next.monsterDamageTaken + onMonster }
    pills.push(poisonEntry(monster, onMonster, 'player'))
  }
  if (onPlayer > 0) {
    next = { ...next, playerHitPoints: Math.max(0, next.playerHitPoints - onPlayer) }
    pills.push(poisonEntry(monster, onPlayer, 'monster'))
  }
  // Newest first, as every other end-of-round payout reads -- and where the
  // player's is what ended it, that one is the news.
  const killed = next.playerHitPoints > 0 && next.monsterDamageTaken >= monster.maxHitPoints
  return { round: next, pills: killed ? pills : pills.reverse() }
}

/**
 * A ROUND OPENS: its hand is dealt, and the log is cut back to what is true
 * of the new round.
 *
 * THE ROUND'S CHARMS ARE ROLLED HERE (model/charm.ts), because being under a
 * charm is a property of the ROUND -- it is what the pill says, and it is
 * what "lasts until the end of the round" means. The SPELL hand is not: it is
 * dealt per action, in `armNextAction`, so that reaching Meteor once is not
 * reaching it for every action of that round.
 *
 * Either way this is the only kind of moment such a roll can happen at all:
 * `present` is handed no rng, deliberately (core/stage.ts).
 *
 * The log becomes the status pill, then the charm pill if the round is under
 * anything, then what happened since the last question. Newest first: what is
 * true of this round leads, and what ended the last one reads behind it.
 */
function openedRound(
  previous: RoundState,
  monster: Monster,
  context: StageContext,
  rng: RngState,
  carried: readonly string[] = [],
): { round: RoundState; log: string[]; rng: RngState } {
  const charmed = rollCharms(context.profile?.stats.charisma ?? 0, rng)
  const round = beginRound({ ...previous, spellReach: NO_SPELLS, charms: charmed.charms })
  const derived = context.profile?.derived
  const effects = charmsOf(round)
  const checkChance = context.profile
    ? charmCheckChance(context.profile.stats, monster, successAdjustOf(context))
    : 0
  return {
    round,
    log: [
      ...(derived ? [statusPill(round, monster, derived)] : []),
      ...(effects.length > 0 ? [charmStatusPill(effects, checkChance)] : []),
      ...carried,
    ],
    rng: charmed.rng,
  }
}

/**
 * THE FIGHT, STEPPED FORWARD UNTIL SOMETHING HAS TO BE ANSWERED.
 *
 * The stage's whole job in one function: take the round as it now stands and
 * advance it -- through the end of a round, through a new round opening,
 * through any number of actions a charm takes away from the monster -- until
 * it reaches a question for the ring, or an ending.
 *
 * It is a LOOP and it did not used to be, because until charms existed every
 * action either asked something or ended something. A charmed action does
 * neither: it happens, it is worth a pill, and the fight is in exactly the
 * same position afterwards as a fight that has to keep going. Handling that
 * by recursing through `afterAction` would have made "how many things can
 * happen between two presses" a property of the call stack.
 */
interface FightAction {
  state: CombatState
  /** The round as the answered screen had it, before this action. */
  before: RoundState
  /** The round as this action left it. */
  round: RoundState
  monster: Monster
  context: StageContext
  /**
   * What just happened, NEWEST FIRST, because one action can be several
   * things to say: a monster's blow and the fire it walked into, a bolt and
   * the four times it leapt. They go to the head of the round's log.
   */
  entries: readonly string[]
  rng: RngState
  /**
   * Whether the action that got us here was the MONSTER's. Ignite answers the
   * monster's clock, and this is what tells the one place that applies it.
   */
  monsterActed?: boolean
}

/** Where `advanceFight` came to rest: at a question for the ring, or at an ending. */
interface FightStep {
  /** The ending it reached, or null where the fight goes on. */
  ending: Exclude<CombatStatus, 'roundOver' | 'acting'> | null
  round: RoundState
  /** The question to ask, where there is one. */
  armed: ArmedQuestion
  log: string[]
  fresh: string[]
  rng: RngState
}

function advanceFight(options: FightAction): FightStep {
  const { state } = options
  const offer = offerFromJson(state.offer)
  let round = options.round
  // BOTH SIDES AS THEY STAND NOW. What either can do may hang on its Health
  // or on where in the round it is, and every step below moves those.
  let context = contextInRound(options.context, round)
  let monster = options.monster
  let derived = context.profile?.derived
  let seen: RoundState | null = null
  const look = () => {
    if (seen === round) return
    seen = round
    context = contextInRound(options.context, round)
    monster = (offer && monsterInRound(offer, context, round)) ?? monster
    derived = context.profile?.derived
  }
  let rng = options.rng
  let log = [...options.entries, ...state.log]
  /**
   * What THIS step said, newest first -- the round's log without what the
   * reader had already seen on an earlier screen. A fight that ends carries
   * this across, and only this: the pills from the action that ended it are
   * the ones nobody has read yet, and the rest of the round is history the
   * next screen's choices should not have to sit behind. A new round's own
   * opening pills (`openedRound`) are round history, not this step's news,
   * and stay out of it on purpose.
   */
  let fresh = [...options.entries]
  const say = (pills: readonly string[]) => {
    log = [...pills, ...log]
    fresh = [...pills, ...fresh]
  }

  /**
   * THE FIRE BITES AFTER THE MONSTER MOVES, once per stack, and this is the
   * ONE place that says so -- for the blow it swung and for the action a
   * charm took away from it alike. It was applied where a defence was
   * resolved at first, which was the same rule at one of its two call sites:
   * a charmed action is an action the monster took, and a stack that only
   * burned for the ones it got to use would be a different spell against a
   * talkative character.
   *
   * It answers the MONSTER's clock rather than the round's, which is what
   * makes Ignite worth more against something fast and worth nothing at all
   * against something a Meteor has just stunned (model/spells.ts).
   */
  const burn = () => {
    look()
    // Nor a corpse, nor one the player has got away from.
    if (!derived || combatStatus(round, monster, derived) === 'monstersDefeated' || round.playerFled) return
    const burned = igniteTick(round, derived)
    if (!burned.tick) return
    round = burned.state
    say([actionEntry('player', monster, [spellEvent(burned.tick.spell, burned.tick.damage, burned.tick.detail)])])
  }

  if (options.monsterActed) burn()

  const at = (ending: FightStep['ending'], armed: ArmedQuestion = NO_QUESTION): FightStep => {
    // The newest entry is what killed them, so it is the one that says so.
    const fallen = ending === 'monstersDefeated' ? 'monster' : ending === 'playerDefeated' ? 'player' : null
    if (fallen && fresh.length > 0) {
      const last = fatalEntry(fresh[0], fallen, monster)
      log = [last, ...log.slice(1)]
      fresh = [last, ...fresh.slice(1)]
    }
    return { ending, round, armed, log, fresh, rng }
  }

  for (let step = 0; step < MAX_AUTOMATIC_STEPS; step += 1) {
    look()
    const status = derived ? combatStatus(round, monster, derived) : 'roundOver'

    if (status !== 'roundOver' && status !== 'acting') return at(status)

    if (status === 'roundOver') {
      // Closed for both, whatever its end does to them (`RoundState.monsterDone`).
      round = { ...round, playerDone: true, monsterDone: true }
      // POISON IS PAID FIRST, before the lingering spells and before anything
      // asks where the fight stands: it is owed for the round that just
      // finished, and a monster that dies of it died this round rather than
      // at the head of the next one. Both sides are paid out, because a
      // poisonous species is expressible and a rule written for one side only
      // is the failure the vectors were separated to end.
      //
      // PAID IN ONE PASS AND NEVER RE-ENTERED. It is applied here and the
      // branch falls THROUGH to the turnover below rather than `continue`-ing
      // -- a poison pool is not spent by paying out, so a second pass over
      // this branch would bite again for the same round, and again, for as
      // long as the fight lasted. The lingering spells below follow the same
      // rule for the same reason. The one case that
      // does go back round the loop is a bite that ENDED the fight, where
      // going back is what reports the kill instead of opening a round nobody
      // will play.
      const bitten = payPoison(round, monster)
      if (bitten.pills.length > 0) {
        round = bitten.round
        say(bitten.pills)
        look()
        if (!derived || combatStatus(round, monster, derived) !== 'roundOver') continue
      }

      // THE END OF A ROUND IS AN EVENT, not merely a boundary: the lingering
      // spells pay out here (model/spells.ts) and either of them can finish
      // the fight -- so they land before anything asks where the fight stands
      // again, and the loop's next pass is what asks. A monster that burned
      // to death between rounds is dead, not the opening of another round.
      if (derived && context.profile) {
        const ticked = endOfRoundTicks({
          state: round,
          monster,
          playerStats: context.profile.stats,
          playerDerived: derived,
          playerChances: context.profile.chances,
          successAdjust: successAdjustOf(context),
          rng,
        })
        rng = ticked.rng
        if (ticked.ticks.length > 0) {
          round = ticked.state
          // Newest first, so the last thing that happened reads first.
          const pills = ticked.ticks
            .map((tick) => actionEntry('player', monster, [spellEvent(tick.spell, tick.damage, tick.detail)]))
            .reverse()
          say(pills)
          look()
          // PAID ONCE, like the poison above: going back round the loop with
          // the round still over re-entered this branch and paid every tick
          // again, and again, until one came to nothing or the monster died.
          // Only a tick that ENDED the fight goes back, so the loop reports
          // the kill instead of opening a round nobody will play.
          if (combatStatus(round, monster, derived) !== 'roundOver') continue
        }
      }

      // THE ROUND TURNS OVER WITHOUT ASKING. There was a screen here -- one
      // cell, "Begin combat" -- and it asked nothing: the round's actions are
      // restored whatever the player answers, so the only thing it could
      // report was that time had passed, which the status pill now says
      // without spending a press.
      //
      // Everything since the last question is kept behind the new head pill:
      // the action that closed the round, whatever charms took from the
      // monster after it, and what the closing itself did. The rest of the
      // round is on its way out, and the reader has read it.
      const opened = openedRound(round, monster, context, rng, fresh)
      round = opened.round
      log = opened.log
      rng = opened.rng
      continue
    }

    const armed = armNextAction(round, monster, context, rng)
    rng = armed.rng
    if (armed.kind === 'armed') {
      if (armed.round) round = armed.round
      return at(null, armed)
    }

    // A charm took the action away from it. Nothing was asked and nothing
    // ended; the fight simply moved, so the loop goes round again -- and the
    // action it lost is still an action it took, so the fire bites for it.
    round = armed.round
    say([armed.entry])
    burn()
  }

  // The bound above, reached. The one screen that gets the player out.
  return at(null)
}

/** The combat state that asks what a step came to rest on. */
function restingState(state: CombatState, step: FightStep): CombatState {
  const { actor, dodgeOffered, dodgeRoll, playerMove, defenceMoves } = step.armed
  return {
    ...state,
    round: roundToJson(step.round),
    actor,
    dodgeOffered,
    dodgeRoll: dodgeRoll ? { ...dodgeRoll } : null,
    // Always from THIS step and never from the spread: a stale move would
    // leave the last action's Haymaker armed on a screen that never rolled it,
    // and the resolve would apply a move the ring had stopped showing.
    playerMove: playerMove ?? null,
    defenceMoves: defenceMoves ?? {},
    log: step.log,
    latestCount: step.round.roundNumber !== roundFromJson(state.round).roundNumber || !state.log.length
      ? step.log.length
      : step.fresh.length,
  }
}

/**
 * An action, answered: the fight moved on as far as it goes (`advanceFight`),
 * and where that leads.
 *
 * THE RECORD IS TOLD HERE, once, of everything that happened between the
 * screen that was answered and where the fight came to rest. Each kind of
 * action used to report its own changes, and only the defences did: Thorns
 * and poison took health in the fight that the run never lost, and the
 * player walked out of it healthier than the bar had said.
 */
function stepFight(action: FightAction): Transition {
  return settleFight(action, advanceFight(action))
}

function settleFight({ state, before, monster, context }: FightAction, step: FightStep): Transition {
  const { ending, round, log, fresh, rng } = step
  const effects = recordChanges(before, round)

  if (ending === 'playerDefeated') {
    return {
      kind: 'reset',
      stageId: WELCOME_STAGE_ID,
      // HOW IT ENDED goes to the camp screen as INPUT, because that screen
      // narrates on entry and would otherwise replace the last blow with
      // its own greeting -- a run ending with no word of what ended it.
      input: { fell: fresh },
      effects: [...effects, { kind: 'endGame', reason: 'defeat' }],
      rng,
    }
  }

  if (ending === 'playerFled') {
    // Pays nothing and still spends the encounter -- running is a decision,
    // not a free reroll.
    return {
      kind: 'replace',
      stageId: ENCOUNTER_SELECT_STAGE_ID,
      input: { news: fresh },
      narration: fresh,
      effects: [...effects, { kind: 'advanceEncounter' }],
      rng,
    }
  }

  if (ending === 'monstersDefeated' || ending === 'monsterFled') {
    const stats = context.profile?.stats
    const reward = stats
      ? rewardFor(stats, monster.type, rng)
      : { reward: { lootScreens: 1, motes: 1 }, rng }
    return {
      kind: 'replace',
      stageId: LOOT_STAGE_ID,
      input: {
        screensLeft: reward.reward.lootScreens,
        motes: reward.reward.motes,
        // A monster that ran is beaten but not searched: the gold branch and
        // no choice at all (see the design plan's payout table).
        offersLoot: ending === 'monstersDefeated',
        // How it ended, carried across the boundary that spends the round's
        // log. A fight found already over (`SETTLE_CHOICE`) said it before.
        finalAction: fresh.length > 0 ? fresh : log.slice(0, 1),
      },
      effects,
      rng: reward.rng,
    }
  }

  return { kind: 'stay', state: restingState(state, step), effects, narration: log, rng }
}

/**
 * THE FIGHT IS OVER AND THE STAGE IS STILL HERE -- reachable only through
 * `enter`, which cannot hand back a transition (see there).
 *
 * One cell, which steps the fight and lets it go where it was already going.
 * Its WORDS are read from the status rather than fixed, because "Withdraw"
 * over a corpse is the one thing this screen must not say.
 */
const SETTLED_CELL: Readonly<Record<string, { label: string; icon: string }>> = {
  monstersDefeated: { label: 'Look it over', icon: 'tq-icon tq-journey-search-remains' },
  monsterFled: { label: 'Let it go', icon: 'tq-icon tq-combat-enemy-fled' },
  playerDefeated: { label: 'Darkness', icon: 'tq-icon tq-combat-death' },
  playerFled: { label: 'Keep running', icon: 'tq-icon tq-combat-player-fled' },
}

const SETTLE_CHOICE = 'combat:settle'

/**
 * THE INSTANT THE MONSTER IS BEING ASKED ABOUT, from what the fight knows.
 *
 * One function rather than the same triple spelled out at each of the three
 * places combat rebuilds its monster -- `enter`, `present` and `resolve` --
 * because a moment assembled correctly at two of them and not the third is
 * precisely the shape of defect rule 4 names.
 *
 * `playerHitPoints` is passed rather than read off the round: `enter` has not
 * opened one yet, and the record's number is the right one there.
 */
function monsterMoment(
  context: StageContext,
  playerHitPoints: number,
  monsterDamageTaken: number,
  actionPosition?: ActionPosition,
): MonsterMoment {
  const playerMax = context.profile?.derived.maxHitPoints ?? 0
  return {
    damageTaken: monsterDamageTaken,
    actionPosition,
    opponentHealthFraction: playerMax > 0
      ? Math.max(0, Math.min(playerMax, playerHitPoints)) / playerMax
      : undefined,
  }
}

/**
 * THE MONSTER AT THIS POINT OF THE ROUND, which is the only way its
 * first/last-action effects can be in force (a species' or a region hazard's
 * `derivedPercentOnAction`). TWO BUILDS, because where in the round an action
 * falls is counted from both sides' action pools and the monster's pool is
 * the monster's: the first build answers how many actions it has, the second
 * is the creature at that position. Its action count cannot move between the
 * two, since a round-position effect may not touch actions
 * (model/modifierSlots.ts's `IN_A_ROUND`). Before this, no caller passed a
 * position at all and every such effect on a monster was dead.
 */
function monsterInRound(offer: EncounterOffer, context: StageContext, round: RoundState): Monster | null {
  const moment = monsterMoment(context, round.playerHitPoints, round.monsterDamageTaken)
  const plain = monsterFor(offer, context, moment)
  if (!plain || !context.profile) return plain
  // Nothing on the creature reads the position: the first build already is it.
  const layers = [vectorsOf(offer, context.content).species?.effects ?? [], regionOf(context.content, context.game?.regionId)?.hazard.effects ?? []]
  if (!layers.some((effects) => effects.some((effect) => effect.kind === 'derivedPercentOnAction'))) return plain
  return monsterFor(offer, context, { ...moment, actionPosition: roundActionPosition(round, context.profile.derived, plain) })
}

/** Current values at the same decision point as the combat choices. */
export function combatVitals(raw: JsonObject, context: StageContext) {
  const state = readState(raw)
  const offer = offerFromJson(state.offer)
  if (!offer || !context.profile) return null
  const round = storedRound(state, context)
  const monster = monsterInRound(offer, context, round)
  if (!monster) return null
  const player = actingProfile(context, round, monster) ?? context.profile
  // The two stages of accuracy stay separate. No hidden move is rolled to render the bar.
  const odds = (side: ChanceSide) => {
    const [actor, opponent] = side === 'player' ? [player, monster] : [monster, player]
    const chance = (key: ChanceKey) => resolveChanceWith(CHANCE_SPECS[key], actor.stats, opponent.stats, {
      adjustment: actor.chances[key], side, successAdjust: successAdjustOf(context),
    })
    return { hit: chance('hitChance'), crit: chance('critChance'), dodge: chance('dodgeChance') }
  }
  return {
    playerOdds: odds('player'),
    monsterOdds: odds('monster'),
    icon: monsterIcon(monster),
    playerTactics: player.tactics,
    monsterTactics: monster.tactics,
    tallies: round.tallies,
    playerDamage: damageFrom(player.derived.damageMultiplier),
    damage: monster.damage,
    round: round.roundNumber,
    playerActions: playerActionsLeft(round, context.profile.derived),
    name: monsterName(offer, context.content),
    health: Math.max(0, monster.maxHitPoints - round.monsterDamageTaken),
    maxHealth: monster.maxHitPoints,
    armor: monster.armor,
    actions: monsterActionsLeft(round, monster),
  }
}

export const combatStage: StageModule = {
  id: COMBAT_STAGE_ID,
  title: 'Combat',

  enter: (input, context, rng) => {
    const offer = offerFromJson(input.offer)
    const monster = offer
      ? monsterFor(offer, context, monsterMoment(context, context.game?.hitPoints ?? 0, 0))
      : null
    // Not a round yet: `openedRound` below opens the first one, as it opens
    // every later one. Opening it here as well made every fight start on
    // round 2, where no move on a fight's first action can fire.
    const round: RoundState = {
      ...UNTOUCHED_FIGHT,
      playerActionsSpent: 0,
      monsterActionsSpent: 0,
      playerHitPoints: context.game?.hitPoints ?? 0,
      playerArmor: context.armor,
      monsterDamageTaken: 0,
      monsterFleeing: false,
      playerFled: false,
    }
    const base: CombatState = {
      offer: offer ? offerToJson(offer) : {},
      round: roundToJson(round),
      actor: null,
      dodgeOffered: false,
      dodgeRoll: null,
      playerMove: null,
      defenceMoves: {},
      log: [],
      latestCount: 0,
    }
    if (!monster) {
      return { state: base, narration: 'Something is here, and the game cannot say what.', rng }
    }

    // The first round opens exactly as every later one does, with the enemy's
    // NAME behind the status pill -- the one thing in the fight that is worth
    // words, and the only entry that is not a pill of glyphs. It is dropped
    // with the rest of the round's log when the second round opens, by which
    // point the reader knows what they are fighting.
    const opened = openedRound(round, monster, context, rng, [`**${offer ? monsterName(offer, context.content) : 'Something'}.** ${ENCOUNTER_INTRO}`])
    // Stepped, not merely armed: a charm can take the very first action of
    // the fight, and something has to resolve it.
    //
    // A FIGHT THAT WAS OVER BEFORE IT BEGAN also rests here. A Doom on the
    // opening action is the one way there is, and `enter` cannot hand back a
    // transition -- entering a stage is not answering one -- so the round is
    // stored as it ended and `present` and `resolve` both read that (see
    // `SETTLED_CELL`). Nobody can have hurt the player yet, so the record has
    // nothing to be told.
    const step = advanceFight({
      state: { ...base, log: opened.log },
      before: opened.round,
      round: opened.round,
      monster,
      context,
      entries: [],
      rng: opened.rng,
    })
    return { state: restingState(base, step), narration: step.log, rng: step.rng }
  },

  present: (raw, context) => {
    const state = readState(raw)
    const offer = offerFromJson(state.offer)
    const round = storedRound(state, context)
    const monster = offer
      ? monsterInRound(offer, context, round)
      : null

    // No monster, or nobody to roll an action for: the fight cannot proceed
    // and says so with the one cell that gets the player out of it.
    if (!monster) {
      return { screenKey: 'combat:void', choices: [{ id: 'combat:flee', label: 'Withdraw', icon: 'tq-icon tq-combat-withdraw' }] }
    }

    const settled = context.profile ? SETTLED_CELL[combatStatus(round, monster, context.profile.derived)] : undefined
    if (settled) {
      return { screenKey: 'combat:settled', choices: [{ id: SETTLE_CHOICE, label: settled.label, icon: settled.icon }] }
    }

    // Nobody was asked anything: a fight that stepped as far as it may in one
    // go (`MAX_AUTOMATIC_STEPS`), or a save that rested between two rounds.
    if (state.actor === null) {
      return {
        screenKey: 'combat:void',
        choices: [
          ...(context.profile ? [{ id: SETTLE_CHOICE, label: 'Fight on', icon: ATTACK_ICON }] : []),
          { id: 'combat:flee', label: 'Withdraw', icon: 'tq-icon tq-combat-withdraw' },
        ],
      }
    }

    if (state.actor === 'player') {
      // STRONGEST FIRST, then the plain attack. The ring opens on its first
      // cell, so the order IS the recommendation -- and a player who presses
      // it every time is playing well, which is the whole point of a fight
      // with this many actions in it. See model/spells.ts on why a spell
      // already in effect is absent rather than offered and wasted.
      const spells = spellsOffered(round.spellReach, round)
      const stats = context.profile?.stats
      const rider = strongestOffered(round.spellReach)
      // THE CLASS MOVE NAMES THE CELL. It was armed when the action came up
      // and is read back here by id, so the ring shows the move that will
      // actually be struck with rather than a generic Attack that turns into
      // something else on press.
      const move = moveById(context.game ? runClass(context.game, context.content) : null, state.playerMove)
      const acting = round.prepared > 0 ? null : actingProfile(context, round, monster)
      const chance = acting && playerStrikeChance({
        monster, playerStats: acting.stats, playerChances: acting.chances,
        move, successAdjust: successAdjustOf(context),
      })
      const aimed = round.prepared > 0 && stats
        ? { title: move?.name ?? 'Attack', lines: [...(move ? [moveLine(move, context.describe)] : []), ...prepareLines(stats, rider, round.prepared)] }
        : {
          title: move?.name ?? 'Attack',
          lines: [
            ...(chance == null ? [] : [Math.round(chance * 100) + '% hit per strike']),
            ...(move ? [moveLine(move, context.describe)] : []),
          ],
          more: ['Includes enemy dodge. Armor can still absorb damage.'],
        }
      return {
        // The offered set is part of the question, so it is part of the key:
        // the dial has to treat a round that dealt Meteor as a new screen --
        // and an attack that is loaded as a different question from one that
        // is not.
        screenKey: `combat:mine:${round.playerActionsSpent}:${round.monsterActionsSpent}:${spells.map((spell) => spell.id).join(',')}:aimed${round.prepared}:${state.playerMove ?? ''}`,
        choices: [
          ...spells.map((spell) => ({
            id: spellChoiceId(spell),
            label: spell.name,
            icon: spell.icon,
            detail: { title: spell.name, lines: [...spell.lines] },
          })),
          // LOADED says so on the cell, and says HOW loaded: a banked
          // preparation is worth nothing the player cannot see, and with them
          // stacking the count is the whole of what pressing this is worth.
          {
            id: 'combat:attack',
            label: attackLabel(move?.name ?? 'Attack', round.prepared),
            icon: move?.icon ?? ATTACK_ICON,
            detail: aimed,
          },
          // LAST, and always there: preparations stack, so a second one is
          // never a wasted action. Its detail promises what the NEXT one
          // would make the attack worth, not what one of them is.
          ...(stats
            ? [{
                id: PREPARE_CHOICE,
                label: 'Prepare',
                icon: PREPARE_ICON,
                detail: { title: 'Prepare', lines: prepareLines(stats, riderToCome(stats), round.prepared + 1) },
              }]
            : []),
        ],
      }
    }

    // Trade Blows' swing back depends on the Might difference, so the cell
    // states the share this fight actually gives (model/defences.ts).
    const traded = (defence: Defence): number => defenceCounter(defence, context.profile?.stats.might ?? 0, monster.stats.might)
    return {
      screenKey: `combat:theirs:${round.playerActionsSpent}:${round.monsterActionsSpent}`,
      // ORDER IS THE DEFAULT. The ring opens on its first cell, so the answer
      // that usually makes sense has to BE first -- Dodge, which costs
      // nothing and takes nothing, then Defend, then the two that give
      // something up. `DEFENCES` is already in that order and
      // `defencesOffered` preserves it; the test says so, because a
      // reordering there would silently change what a fast player presses.
      // A CLASS MOVE RENAMES THE CELL IT STANDS IN FOR AND OUTRANKS IT:
      // Dodge, then whatever the class is offering, then the plain answers.
      // A move is the thing the class was chosen FOR, so a fast player
      // pressing through should get it rather than the generic Defend it
      // replaced. Presentation only -- `armDefenceMoves` still rolls in
      // `defencesOffered`'s order, because that order is what keeps the
      // seeded stream fixed.
      choices: defencesOffered(state.dodgeOffered)
        .map((defence) => ({
          defence,
          move: moveById(
            context.game ? runClass(context.game, context.content) : null,
            typeof state.defenceMoves[defence] === 'string' ? (state.defenceMoves[defence] as string) : null,
          ),
        }))
        .sort((left, right) => defenceRank(left.defence, left.move) - defenceRank(right.defence, right.move))
        .map(({ defence, move }) => ({
          id: `defence:${defence}`,
          label: move?.name ?? DEFENCE_LABELS[defence].label,
          icon: move?.icon ?? DEFENCE_LABELS[defence].icon,
          detail: defence === 'flee'
            ? { title: DEFENCE_LABELS.flee.label, lines: [
              ...(context.profile ? [Math.round((1 - pursuitChance(monster, context.profile.stats, successAdjustOf(context))) * 100) + '% to escape'] : []),
              'No reward',
            ] }
            : {
              title: move?.name ?? DEFENCE_LABELS[defence].label,
              lines: [
                defence === 'dodge' ? 'Avoid this attack'
                  : defence === 'tradeBlows' ? 'Take the hit' : 'Enemy can miss',
                ...(traded(defence) > 0 ? [describeCounter(traded(defence), context.describe)] : []),
                ...(move ? [moveLine(move, context.describe)] : []),
              ],
            },
        })),
    }
  },

  resolve: (raw, choiceId, context, rng) => {
    const state = readState(raw)
    const offer = offerFromJson(state.offer)
    const round = storedRound(state, context)
    const monster = offer
      ? monsterInRound(offer, context, round)
      : null

    if (monster && choiceId === SETTLE_CHOICE) {
      // Nothing new happened; the fight is simply asked again where it stands,
      // and the loop takes it where it was already going.
      return stepFight({ state, before: round, round, monster, context, entries: [], rng })
    }

    if (!monster || choiceId === 'combat:flee') {
      return {
        kind: 'replace',
        stageId: ENCOUNTER_SELECT_STAGE_ID,
        effects: [{ kind: 'advanceEncounter' }],
        rng,
      }
    }

    if (monster && choiceId === PREPARE_CHOICE && context.profile) {
      // The action is spent here and nothing else happens -- which is the
      // whole of what Prepare is.
      return stepFight({
        state,
        before: round,
        round: { ...round, prepared: round.prepared + 1, playerActionsSpent: round.playerActionsSpent + 1 },
        monster,
        context,
        entries: [actionEntry('player', monster, [prepareEvent(prepareLines(context.profile.stats, riderToCome(context.profile.stats), round.prepared + 1))])],
        rng,
      })
    }

    const acting = monster ? actingProfile(context, round, monster) : context.profile
    // THE MOVE THE CELL PROMISED, read back by the id armed with the action --
    // not re-armed here. Re-arming would roll a second time and could hand the
    // player a different move from the one they pressed. Before the attack is
    // told apart into aimed and not, because the aimed cell names it too.
    const move = choiceId === 'combat:attack'
      ? moveById(context.game ? runClass(context.game, context.content) : null, state.playerMove)
      : null

    if (choiceId === 'combat:attack' && round.prepared > 0 && acting) {
      const aimed = resolvePreparedAttack({
        state: round,
        monster,
        playerStats: acting.stats,
        playerDerived: acting.derived,
        playerChances: acting.chances,
        playerTactics: acting.tactics,
        playerRegularDamage: damageFrom(acting.regularDamageMultiplier),
        successAdjust: successAdjustOf(context),
        move,
        rng,
      })
      return stepFight({
        state,
        before: round,
        round: aimed.state,
        monster,
        context,
        // In the order they happened: the swings, then the stagger, then the
        // spell that rode along.
        entries: [actionEntry('player', monster, [
          ...blowEvents(aimed.blows, playerBlowEvent),
          ...stunsOn(monster, round, aimed.state),
          ...(aimed.rider
            ? [spellEvent(
                aimed.rider.spell,
                aimed.rider.blows.reduce((sum, blow) => sum + blow.damage, 0),
                aimed.rider.blows.flatMap((blow) => blowDetail(blow)),
              )]
            : []),
        ], move?.name)],
        rng: aimed.rng,
      })
    }

    if (choiceId === 'combat:attack' && acting) {
      const attack = resolvePlayerAttack({
        state: round,
        monster,
        playerStats: acting.stats,
        playerDerived: acting.derived,
        playerChances: acting.chances,
        playerTactics: acting.tactics,
        playerRegularDamage: damageFrom(acting.regularDamageMultiplier),
        successAdjust: successAdjustOf(context),
        move,
        rng,
      })
      return stepFight({
        state,
        before: round,
        round: attack.state,
        monster,
        context,
        // ONE EVENT PER BLOW -- a move that strikes three times is three
        // things that happened, and a single figure summing them would hide
        // which of them missed.
        entries: [actionEntry('player', monster, [
          ...blowEvents(attack.blows, playerBlowEvent),
          ...stunsOn(monster, round, attack.state),
        ], move?.name)],
        rng: attack.rng,
      })
    }

    const spell = SPELLS.find((candidate) => spellChoiceId(candidate) === choiceId)
    if (spell && acting) {
      const cast = castSpell({
        spell,
        state: round,
        monster,
        playerStats: acting.stats,
        playerDerived: acting.derived,
        playerChances: acting.chances,
        successAdjust: successAdjustOf(context),
        rng,
      })
      const dealt = cast.blows.reduce((sum, blow) => sum + blow.damage, 0)
      return stepFight({
        state,
        before: round,
        round: cast.state,
        monster,
        context,
        // ONE EVENT however many times a bolt leapt: the reader wants what the
        // cast was worth, and four pills of the same glyph would bury the
        // round's other news under one action's bookkeeping.
        entries: [actionEntry('player', monster, [
          spellEvent(
            spell,
            cast.blows.length > 0 ? dealt : null,
            // The spell's own working, then each blow's. A cast that only
            // laid a condition on has no blow to explain and says what the
            // condition now comes to instead.
            [...cast.detail, ...cast.blows.flatMap((blow) => blowDetail(blow))],
          ),
          ...stunsOn(monster, round, cast.state),
        ])],
        rng: cast.rng,
      })
    }

    const defence = DEFENCES.find((candidate) => `defence:${candidate}` === choiceId)
    if (defence && context.profile && acting) {
      const playerClass = context.game ? runClass(context.game, context.content) : null
      // The move the CELL promised, read back by the id armed with the action.
      const defenceMove = moveById(
        playerClass,
        typeof state.defenceMoves[defence] === 'string' ? (state.defenceMoves[defence] as string) : null,
      )
      // THE MONSTER'S OWN MOVE is armed HERE rather than when the action was,
      // and that is not an inconsistency: the player's move has to be armed
      // early because a CELL names it, and the monster's names nothing. Its
      // defence has always been hidden and rolled at the moment it swings
      // (`monsterDefence`); its attack is the same rule.
      const monsterArmed = armMove(
        monster.combatClass,
        'attack',
        moveSituationFor(round, 'monster', acting.derived, monster),
        rng,
      )
      const answer = resolveMonsterAttack({
        state: round,
        monster,
        playerStats: acting.stats,
        playerChances: acting.chances,
        playerTactics: acting.tactics,
        playerRegularDamage: damageFrom(acting.regularDamageMultiplier),
        playerDerived: context.profile.derived,
        defence,
        dodgeRoll: readRoll(state.dodgeRoll),
        successAdjust: successAdjustOf(context),
        defenceMove,
        monsterMove: monsterArmed.move,
        // What the player's own blow is worth, so a riposte is a share of a
        // real one rather than of a number this file invented.
        playerDamage: damageFrom(acting.derived.damageMultiplier),
        rng: monsterArmed.rng,
      })
      return stepFight({
        state,
        before: round,
        round: answer.state,
        monster,
        context,
        // The monster's action, then what the player gave back for it.
        entries: [actionEntry('monster', monster, [
          ...(answer.blows.length > 0
            ? blowEvents(answer.blows, (blow) => monsterBlowEvent(defence, blow, answer.escaped, answer.pursuit))
            : [monsterBlowEvent(defence, answer.blow, answer.escaped, answer.pursuit)]),
          ...stunsOnPlayer(acting.derived, round, answer.state),
          ...stunsOn(monster, { ...round, monsterActionsSpent: round.monsterActionsSpent + 1 }, answer.state, true),
          ...(answer.counter ? [counterEvent(answer.counter, defenceMove?.name)] : []),
        ], monsterArmed.move?.name)],
        rng: answer.rng,
        // The fire bites after it moves, and `stepFight` is the one place
        // that knows -- see `burn` there.
        monsterActed: true,
      })
    }

    return { kind: 'stay', state: raw, rng }
  },
}

export { COMBAT_STAGE_ID }
