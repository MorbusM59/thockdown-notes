// What a fight SAYS, as pills. One action is one narration entry:
//
//     [who acted]  [what came of it, and how much]  [and the next] ...  [at whom]
//
// The one who acts is a pill of its own on the left, once, however many blows
// the action had; each event after it is a glyph and, where something was
// taken, a number, in the order they happened. The one it was aimed at closes
// the entry. An event never repeats who is involved: it happened to that
// target, unless it leads with a reply arrow, which is the target answering.
// An action somebody died of closes on a cross and whoever fell.
//
// A round is read at a glance or it is not read at all. Prose ("Your blow
// lands home for 8") is one line the reader parses word by word, every
// action, and by the third one they have stopped. The same fact in glyphs is
// a shape they recognise without reading, and the number -- the only part
// that actually varies in a way they must take in -- is the one thing set in
// figures.
//
// THE NUMBER APPEARS ONLY ON A HIT. A miss carries no damage, and printing a
// `0` for it makes the eye stop on a quantity where there is none: the
// difference between something and nothing should be the presence of the
// figure, not its value.
//
// A ROUND'S ENTRIES ACCUMULATE, newest first, and are cut back to the status pill when the
// next round opens (see combat.ts). The strip is therefore exactly one
// round's worth of history, oldest at the right -- the fight so far, not the
// fight ever, which no bar could hold.
//
import type { Blow, BlowMath, Defence, RoundState } from '../model/combat'
import { monsterActionsLeft, playerActionsLeft } from '../model/combat'
import type { Monster } from '../model/monsters'
import type { Roll } from '../core/rng'
import { joinPills, narrationPills, withDetail } from '@thockdown/interaction/escapeMenu/narrationMarkup'
import type { Spell } from '../model/spells'
import { CHARM_ICON, type CharmEffect } from '../model/charm'
import { PREPARE_ICON } from '../model/prepare'
import type { DerivedStats } from '../model/stats'

const PLAYER = 'tq-icon tq-actors-player'
const MONSTER = 'tq-icon tq-actors-monster'
/** A boss is not a bigger skull. It is a different thing arriving. */
const BOSS = 'tq-icon tq-actors-boss'
/**
 * A BLOW THAT ARRIVED, and a blow that arrived HARD. Two marks rather than
 * one: a crit is the thing a whole build can be about, and a reader scanning
 * the log for how a fight went should be able to see them without reading the
 * figures. The burst is the rarer of the two and so keeps the louder glyph.
 */
const LANDED = 'tq-icon tq-combat-landed-blow'
const CRIT = 'tq-icon tq-derived-crit'

/** Which of the two a blow earned. A blow that is not a crit is an ordinary hit. */
function landedIcon(blow: Blow | null): string {
  return blow?.crit === true ? CRIT : LANDED
}
const DODGE = 'tq-icon tq-derived-dodge'
const MISS = 'tq-icon tq-combat-miss'
const DEFENDED = 'tq-icon tq-combat-defend'
const FLED = 'tq-icon tq-combat-flee'
/** Somebody died. Not a hit -- hits have their own glyph. */
const KILLED = 'tq-icon tq-combat-slain'
const ACTIONS = 'tq-icon tq-derived-actions'
const HEALTH = 'tq-icon tq-derived-health'
/** The clash the round's two sides are mirrored around. */
const VERSUS = 'tq-icon tq-combat-versus'
export const ENCOUNTER_INTRO = '*It has seen you.*'

/** Keep the shared saved log intact for hosts without persistent combat readouts. */
export function desktopCombatLog(lines: readonly string[], round: string): string[] {
  const versus = icon(VERSUS, 'versus')
  return lines.filter(line => !line.endsWith(ENCOUNTER_INTRO))
    .map(line => line.includes(versus) || line.includes('[fa-solid fa-explosion|versus]') ? `${icon('tq-icon tq-combat-round', 'Round')} **${round}**` : line)
}


/** One glyph, and the word it stands in for. See escapeMenu/narrationMarkup.ts. */
function icon(classes: string, word: string): string {
  return `[${classes}|${word}]`
}

/** A figure, in the bold every number in narration is set in. */
function figure(value: number): string {
  return `**${Math.round(value)}**`
}

export function monsterIcon(monster: Monster): string {
  if (monster.speciesIcon) return monster.speciesIcon
  if (monster.type === 'miniBoss') return 'tq-icon tq-actors-mini-boss'
  return monster.type === 'boss' ? BOSS : MONSTER
}

/**
 * WHAT THE PLAYER DID, as one glyph -- which is a fact about the action AND
 * its outcome together, because "attacked" and "attacked and missed" are the
 * same decision and different news.
 *
 * The player's own choice names the glyph even when the monster is the one
 * attacking: on their action the reader wants to know what their answer was
 * worth, not that they were hit at (which the attacker's pill already says).
 *
 * The WORD, though, is read from whoever is swinging, because the pill's
 * subject is the attacker: a blow that beat a block is "it got through you",
 * never "it blocked you".
 */
function playerActionIcon(action: 'attack' | Defence, blow: Blow | null, escaped: boolean): { icon: string; word: string } {
  if (blow?.dodged) return { icon: DODGE, word: 'was dodged' }
  const landed = blow?.hit === true
  switch (action) {
    case 'attack':
      return landed ? { icon: landedIcon(blow), word: 'hit' } : { icon: MISS, word: 'missed' }
    case 'defend':
      // The words read from the ATTACKER, because the pill does: the monster
      // is the subject on every one of these and the player's choice is the
      // verb's shape. "it blocked you" said the opposite of what happened.
      // When the monster misses, the defence still owns the pill -- the miss is
      // in the word slot instead of a number in the damage slot.
      return landed ? { icon: DEFENDED, word: 'got through' } : { icon: MISS, word: 'missed' }
    case 'dodge':
      return { icon: DODGE, word: 'was dodged' }
    case 'tradeBlows':
      return { icon: landedIcon(blow), word: 'hit' }
    case 'flee':
      if (escaped) return { icon: FLED, word: 'lost' }
      return landed ? { icon: landedIcon(blow), word: 'caught' } : { icon: MISS, word: 'missed' }
  }
}

/**
 * THE WORKING, as a tooltip reads it.
 *
 * Every pill documents the arithmetic behind itself, and the shape is one
 * shape: a roll is `rolled|needed` as whole percentages -- "42|65" is "rolled
 * 42, needed under 65" -- and a sum is written out with its terms. The
 * numbers are the ones the fight ACTUALLY used (`Blow.math`), never recomputed
 * from the stats here: a tooltip that derives its own answer is a tooltip
 * that can disagree with the blow it is explaining, which is the one thing it
 * must not do.
 */
function rollLine(label: string, roll: Roll | null): string | null {
  return roll === null ? null : `${label}: ${Math.round(roll.rolled * 100)}|${Math.round(roll.needed * 100)}`
}

/** Every roll a blow took, on one line, in the order they were taken. */
function rollsOf(math: BlowMath): string | null {
  const rolls = [
    rollLine('Dodge', math.dodge),
    rollLine('Hit', math.hit),
    rollLine('Crit', math.crit),
  ].filter((row): row is string => row !== null)
  return rolls.length > 0 ? rolls.join('  ') : null
}

/**
 * What the damage came to, and out of what: the roll, the band it came from,
 * how many draws bought it, then the crit and the armour.
 *
 * `Damage: 13 = 8 (4-8, best of 3) x 2 crit - 3 armour` -- which is the shape
 * the spec asked for, with the band in DAMAGE rather than in shares, because
 * that is the unit the rest of the line is in. A band with no width (a
 * character whose Perception has reached the pivot, model/damageRoll.ts) is
 * left out rather than written as `8-8`: there was nothing to draw.
 */
function damageOf(blow: Blow): string | null {
  if (!blow.hit) return null
  const math = blow.math
  const low = Math.round(math.low)
  const high = Math.round(math.high)
  const rolled = Math.round(math.rolled)
  const banded = low !== high
  const band = banded ? ` (${low}-${high}, best of ${math.rolls})` : ''
  const terms = [`${rolled}${band}`]
  if (math.critMultiplier !== 1) terms.push(`x ${math.critMultiplier} crit`)
  if (math.absorbed > 0) terms.push(`- ${Math.round(math.absorbed)} armor`)
  // The short form only where there is genuinely nothing to show: no band to
  // have been drawn from, no crit, no armour. Testing the TERMS rather than
  // the band threw away the band it had just written, which is how a live
  // run came back reading "Damage: 6" for a blow drawn from five to eight.
  return !banded && terms.length === 1 && rolled === blow.damage
    ? `Damage: ${blow.damage}`
    : `Damage: ${blow.damage} = ${terms.join(' ')}`
}

/**
 * A blow's whole working: what was rolled, and what it came to.
 *
 * A DODGED blow's only number is the roll that put Dodge on the table, taken
 * when the action was armed -- picking Dodge cannot fail, because Dodge being
 * there IS the success, so there is nothing else to show and the pill would
 * otherwise have nothing to say for itself.
 */
export function blowDetail(blow: Blow | null): string[] {
  if (!blow) return []
  return [
    rollsOf(blow.math),
    // A DODGE AND A MISS WEAR THE SAME GLYPH -- both are "nothing arrived",
    // which is the right thing for the pill to say and the wrong thing for
    // the tooltip to leave at that. The rolls alone distinguish them (a
    // dodged blow never took a hit roll), but only for a reader who already
    // knows that, so it is said in words.
    blow.dodged ? 'Dodged, so nothing was rolled to hit' : null,
    damageOf(blow),
  ].filter((row): row is string => row !== null)
}

/** Whose action an entry is about. */
export type Side = 'player' | 'monster'

/** One event: its glyph, and what it took where it took something. */
function event(mark: { icon: string; word: string }, damage: number | null, detail: readonly string[] = []): string {
  const glyph = icon(mark.icon, mark.word)
  return withDetail(damage === null ? glyph : `${glyph} ${figure(damage)}`, detail)
}

/**
 * ONE ACTION, as one entry: who acted, the events in the order they happened,
 * and who it was aimed at -- the other side, but for a blow turned on its own
 * owner. The only place either is drawn, so every kind of action has the same
 * shape.
 *
 * A CLASS MOVE'S NAME goes on the attacker's detail, not on a glyph. The
 * event icons are the vocabulary the reader has already learned -- a hit, a
 * crit, a miss -- and a move that swapped one for a mark of its own would
 * make every class a new alphabet. Named once, because it is one action
 * however many times it strikes.
 */
export function actionEntry(
  side: Side,
  monster: Monster,
  events: readonly string[],
  moveName?: string,
  target: Side = side === 'player' ? 'monster' : 'player',
): string {
  return joinPills([withDetail(sideIcon(side, monster), moveName ? [moveName] : []), ...events, sideIcon(target, monster)])
}

function sideIcon(side: Side, monster: Monster): string {
  return side === 'player' ? icon(PLAYER, 'you') : icon(monsterIcon(monster), 'it')
}

/**
 * The entry of an action somebody died of: it closes on the cross and whoever
 * fell, in place of its target. They are the same one unless a counter, thorns
 * or a spell's fire killed the one who acted. No figure, because the events
 * before it already say what the blows took.
 */
export function fatalEntry(entry: string, fallen: Side, monster: Monster): string {
  const pills = narrationPills(entry).slice(0, -1).map(({ line, detail }) => withDetail(line, detail))
  return joinPills([...pills, icon(KILLED, 'died'), sideIcon(fallen, monster)])
}

/** One of the player's own strikes. */
export function playerBlowEvent(blow: Blow): string {
  return event(playerActionIcon('attack', blow, false), blow.hit ? blow.damage : null, blowDetail(blow))
}

/** One of the monster's strikes, under the glyph of what the player answered it with. */
export function monsterBlowEvent(
  defence: Defence,
  blow: Blow | null,
  escaped: boolean,
  /** The monster's roll to chase a fleeing player, where one was taken. */
  pursuit: Roll | null = null,
): string {
  const chase = rollLine('Pursuit', pursuit)
  return event(playerActionIcon(defence, blow, escaped), blow?.hit === true ? blow.damage : null, [
    ...(chase ? [chase] : []),
    ...blowDetail(blow),
  ])
}

/** The other side answering: what follows this arrow went back at the attacker. */
const REPLY = 'tq-icon tq-tactics-counter'
/** Thorns' own mark: armour that stopped a blow throwing part of it back. */
const THORNS = 'tq-icon tq-tactics-thorns'

/**
 * THE COUNTER STRUCK BACK, in the entry of the action it answers.
 *
 * The move's name rides the DETAIL where a move supplied part of the share,
 * and is simply absent where the whole of it came from what the character
 * carries: one event for one swing, whatever it was made of. One that missed
 * shows the miss behind the arrow.
 */
export function counterEvent(blow: Blow, moveName?: string): string {
  const detail = moveName ? [moveName, ...blowDetail(blow)] : blowDetail(blow)
  const reply = { icon: REPLY, word: 'countered' }
  return blow.hit
    ? event(reply, blow.damage, detail)
    : withDetail(`${icon(REPLY, 'counter')} ${icon(MISS, 'missed')}`, detail)
}

/**
 * The blows of one action, each followed by the thorns it drew. Without the
 * thorns, a health dropping on its owner's own attack would have nothing on
 * the bar to say why.
 */
export function blowEvents(blows: readonly Blow[], eventOf: (blow: Blow) => string): string[] {
  return blows.flatMap((blow) => [
    eventOf(blow),
    ...(blow.recoil > 0
      ? [event({ icon: THORNS, word: 'thorns' }, blow.recoil, [`Damage: ${blow.recoil}, thrown back by the Armor that stopped the blow`])]
      : []),
  ])
}

/**
 * WHERE THE ROUND STARTS, mirrored around the clash: each side's actions at
 * the outer edge and its hit points against the middle, so the two are read
 * as a pair rather than as a row of numbers to be assigned to owners.
 *
 * The counts are the ones LEFT at the moment it is built, which at the head
 * of a round is each side's full pool -- and stays true if it is ever built
 * anywhere else.
 */
export function statusPill(round: RoundState, monster: Monster, playerDerived: DerivedStats): string {
  const monsterHealth = Math.max(0, monster.maxHitPoints - round.monsterDamageTaken)
  return [
    icon(ACTIONS, 'actions'),
    figure(playerActionsLeft(round, playerDerived)),
    icon(PLAYER, 'you'),
    figure(round.playerHitPoints),
    icon(HEALTH, 'Health'),
    icon(VERSUS, 'versus'),
    icon(HEALTH, 'Health'),
    figure(monsterHealth),
    icon(monsterIcon(monster), 'it'),
    figure(monsterActionsLeft(round, monster)),
    icon(ACTIONS, 'actions'),
  ].join(' ')
}

/**
 * A SPELL, under its own glyph.
 *
 * ONE function for a cast and for a tick, because they are the same sentence:
 * the player is the source either way, and a Plague biting at the end of a
 * round is no less the player's doing for having been set up three rounds
 * ago. A spell that only laid a condition on passes `null` and shows no
 * number, exactly as a missed attack does.
 */
export function spellEvent(spell: Spell, damage: number | null, detail: readonly string[] = []): string {
  return event({ icon: spell.icon, word: spell.name }, damage, [...spell.lines, ...detail])
}

/** Poison's own mark. One glyph for both directions; the entry says which. */
const POISON = 'tq-icon tq-tactics-poison'

/**
 * POISON BITING when the round turns over. `source` is who LAID it, so a
 * poisonous monster reads as the subject of its own sentence.
 */
export function poisonEntry(monster: Monster, damage: number, source: Side): string {
  return actionEntry(source, monster, [
    event({ icon: POISON, word: 'poisoned' }, damage, ['Poison, paid at the end of every round', 'Armor does not see it']),
  ])
}

/**
 * WHAT THE ROUND IS UNDER: one pill for however many charm effects came up,
 * with the count beside the mask.
 *
 * One pill rather than one each, because they are not three things that
 * happened -- they are one thing that is true of this round, and a bar that
 * spent three of its pills saying so would have no room left for the fight.
 * The NAMES ride on the glyph's own word, strongest first, which is what the
 * pill's tooltip reads out (escapeMenu/narrationMarkup.ts: an icon carries
 * its own word, and that word is the only place a glyph can say what it
 * means).
 */
export function charmStatusPill(effects: readonly CharmEffect[], checkChance: number): string {
  return withDetail(
    `${icon(CHARM_ICON, effects.map((effect) => effect.name).join(', '))} ${figure(effects.length)}`,
    [
      `Each of its actions: ${Math.round(checkChance * 100)}% to be taken`,
      ...effects.map((effect) => `${effect.name} - ${effect.line}`),
    ],
  )
}

/**
 * A CHARM FIRING: the monster's entry, with the mask where its blow would
 * have been -- because that is exactly what happened: the monster's action
 * was the thing that went wrong for it.
 *
 * A lost action has nothing beside the mask, a confusion has the number the
 * monster did to itself, and a doom closes as every death does (`fatalEntry`).
 */
export function charmEntry(effect: CharmEffect, monster: Monster, damage: number, roll: Roll): string {
  const mask = { icon: effect.icon, word: effect.name }
  const detail = [rollLine('Charm', roll)!, effect.line]
  switch (effect.outcome) {
    case 'lostAction':
      return actionEntry('monster', monster, [event(mask, null, detail)])
    case 'turnedOnItself':
      return actionEntry('monster', monster, [
        event(mask, damage, [...detail, `Damage: ${damage}, its own blow, and it cannot miss itself`]),
      ], undefined, 'monster')
    case 'died':
      return actionEntry('monster', monster, [event(mask, null, [...detail, `It had ${damage} left`])], undefined, 'monster')
  }
}

/** TAKING AIM: the one action that does nothing now. */
export function prepareEvent(detail: readonly string[] = []): string {
  return event({ icon: PREPARE_ICON, word: 'took aim' }, null, detail)
}

/**
 * ACTIONS TAKEN AWAY, by a spell, a prepared blow or a class move, from either
 * side. ONE glyph for all of them, because they are one thing happening.
 * `isReply` where the side that was attacked took them from the attacker.
 */
export const STUN_ICON = 'tq-icon tq-combat-stun'

export function stunEvent(loser: Side, taken: number, roundOver: boolean, isReply = false): string {
  const glyph = icon(STUN_ICON, roundOver ? 'ended the round' : 'stunned')
  return withDetail(isReply ? `${icon(REPLY, 'in reply')} ${glyph}` : glyph, [roundOver
    ? `Every action ${loser === 'monster' ? 'it' : 'you'} had left is spent`
    : `${taken} action${taken === 1 ? '' : 's'} lost`])
}
