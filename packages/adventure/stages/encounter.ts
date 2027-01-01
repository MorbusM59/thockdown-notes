// Reading an encounter offer out of stage state, building the monster it
// names, and naming it.
//
// A stage stores the OFFER -- three ids, a rank and a head count -- and never
// the monster. That is the same discipline character creation follows: state
// holds what was chosen, and everything derivable is derived again from
// content. `buildMonster` rolls nothing, so rebuilding it mid-fight cannot
// disagree with the one the fight started against.
//
// THE NAME IS DERIVED TOO, and that is new. Names used to be authored per
// species per rank ("Goblin Chieftain", "Pack of Orcs") and stored on the
// offer, which meant a hand-written table that had to be kept in step with
// what a creature actually was -- and a stored string that a content edit
// could leave describing a different monster. A name is now READ OFF THE
// FOUR VECTORS, in their own order: rank, build, species, class.
//
//     Champion Hulking Orc Bruiser
//     Runt Sly Kobold Trickster x3
//
// which is exactly the sentence the vectors already are, and cannot go stale
// because there is nothing to keep in step.

import type { JsonObject } from '../core/json'
import { regionOf, type Content } from '../content'
import type { StageContext } from '../core/stage'
import type { ChoiceDetail } from '../core/screen'
import type { EncounterOffer } from '../model/encounterOffers'
import { itemArmor, totalArmor, type Armor } from '../model/armor'
import { moveLine } from '../model/moves'
import type { DescriptionStyle } from '../model/modifiers'
import { buildMonster, type Monster, type MonsterMoment } from '../model/monsters'
import { runTuning } from '../model/gameState'
import { MONSTER_TYPES, MONSTER_TYPE_WORD, monsterTier, type MonsterType } from '../model/vectors'

export function offerToJson(offer: EncounterOffer): JsonObject {
  return {
    buildId: offer.buildId,
    speciesId: offer.speciesId,
    classId: offer.classId,
    type: offer.type,
    count: offer.count,
  }
}

export function offerFromJson(value: JsonObject[''] | undefined): EncounterOffer | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  const { buildId, speciesId, classId, type, count } = row
  if (typeof buildId !== 'string' || typeof speciesId !== 'string' || typeof classId !== 'string') return null
  if (!MONSTER_TYPES.includes(type as MonsterType)) return null
  return {
    buildId,
    speciesId,
    classId,
    type: type as MonsterType,
    // A saved count that is missing or nonsense is ONE, not a crash and not a
    // re-roll: a re-roll would make a reloaded fight a different fight.
    count: typeof count === 'number' && Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1,
  }
}

/** The three vectors an offer names, looked up. Any of them may be missing from content. */
export function vectorsOf(offer: EncounterOffer, content: Content) {
  return {
    build: content.builds.find((candidate) => candidate.id === offer.buildId) ?? null,
    species: content.species.find((candidate) => candidate.id === offer.speciesId) ?? null,
    combatClass: content.combatClasses.find((candidate) => candidate.id === offer.classId) ?? null,
  }
}

/**
 * WHAT IT IS CALLED: rank, build, species, class, and a count where there is
 * more than one of them.
 *
 * A missing vector is simply left out rather than replaced with a word, so a
 * content edit that drops a species reads as a shorter name instead of as
 * "Unknown". The rank word is empty for a regular, which is what makes an
 * ordinary monster read as "Hulking Orc Bruiser" and not "Regular Hulking
 * Orc Bruiser".
 */
export function monsterName(offer: EncounterOffer, content: Content): string {
  const { build, species, combatClass } = vectorsOf(offer, content)
  const words = [MONSTER_TYPE_WORD[offer.type], build?.name, species?.name, combatClass?.name]
    .filter((word): word is string => typeof word === 'string' && word.length > 0)
  const name = words.join(' ')
  return offer.count > 1 ? `${name} × ${offer.count}` : name
}

/**
 * The same name with the tier in front of it: `[14] Grim Golem Berserker × 2`.
 *
 * A CELL LABEL, NOT THE NAME. What a player compares two offers by is how
 * hard they are, and the tier is that number -- so it belongs where a choice
 * is made and nowhere else. `monsterName` stays bare because its other use is
 * PROSE ("Grim Golem is ahead"), where a bracketed figure is not a name.
 * Where the monster could not be built there is no tier to state, so the
 * label is simply the name, the same way its detail is simply absent.
 */
export function monsterCellLabel(
  offer: EncounterOffer,
  content: Content,
  monster: Monster | null,
): string {
  const name = monsterName(offer, content)
  return monster ? `[${monster.tier}] ${name}` : name
}

export function monsterFor(
  offer: EncounterOffer,
  context: StageContext,
  /**
   * The instant this monster is being asked about, where there is one. Absent
   * on the offer screens and in the hunt: no fight has started, so every
   * conditional effect is out of force -- the same answer the player's status
   * bar gets, and the honest one for a creature nobody has swung at yet.
   */
  moment?: MonsterMoment,
): Monster | null {
  if (!context.game || !context.profile) return null
  const { build, species, combatClass } = vectorsOf(offer, context.content)
  return buildMonster({
    build,
    species,
    combatClass,
    type: offer.type,
    moment,
    tier: monsterTier(offer.type, context.game.level),
    level: context.game.level,
    // RESOLVED, not read off the record: in free mode the live slider
    // overrides what the run was created with, and `runTuning` is the one
    // place that knows which (model/gameState.ts).
    progression: runTuning(context.game, context.save.settings).progression,
    against: context.profile.stats,
    count: offer.count,
    hazard: regionOf(context.content, context.game.regionId)?.hazard,
  })
}

/**
 * The SPECIES' icon, because the species is what the thing IS. The build is
 * an adjective and the class is a job; neither is a picture of a creature.
 */
export function iconFor(offer: EncounterOffer, context: StageContext): string {
  return vectorsOf(offer, context.content).species?.icon ?? 'tq-icon tq-actors-monster'
}

/** The same four figures for a prospective opponent and a live one. */
export function monsterReadouts(enemy: { name: string; damage: number; actions: number; armor: Armor; health: number; maxHealth: number }) {
  return [
    { key: 'damage', icon: 'tq-icon tq-derived-damage', label: 'Damage per ordinary blow before armor', value: String(Math.round(enemy.damage)) },
    { key: 'actions', icon: 'tq-icon tq-derived-actions', label: 'Action points', value: String(enemy.actions) },
    { key: 'armor', icon: 'tq-icon tq-combat-armor', label: 'Armor (natural)', value: `${itemArmor(enemy.armor)}(${Math.max(0, enemy.armor.natural)})` },
    { key: 'hp', icon: 'tq-icon tq-derived-health', label: 'Health', value: `${enemy.health}/${enemy.maxHealth}` },
  ].map(r => ({ ...r, label: `${enemy.name} · ${r.label}` }))
}

/**
 * WHAT A MONSTER IS, as an offer's detail -- written once because the hub and
 * the hunt both show it, and a creature that read differently depending on
 * which screen offered it would be two creatures.
 *
 * THE PILL CARRIES THE COMPARISON and the tooltip carries the rest. Two or
 * three offers are weighed against each other on five numbers -- health,
 * actions, damage, and its two chances against you, plus its armor when it
 * has any -- so those are the pill,
 * as one stat line in the glyphs the bars already use for them, and its two
 * chances. The tier is not repeated here: it leads the cell's own label
 * (`monsterCellLabel`), which the ring's centre shows beside this pill.
 *
 * The CLASS'S MOVES are in the tooltip, one per line and spelled out. They
 * are the reason a class is worth naming, but three of them are two hundred
 * characters and the strip holds about sixty at the tightest layout a reader
 * plays at (escapeMenu/chapterBarWidth.ts). The class is named in the label,
 * so the pill still says which fight this is; the tooltip says what it does.
 *
 * Armour is CONDITIONAL, and deliberately unlike the player's own armour
 * readout (which is shown at zero, because a status line that appears only
 * when interesting teaches that armour is something that happens to you):
 * "0 armour" on every goblin says nothing on nine offers in ten.
 */
export function monsterDetail(monster: Monster, title: string, style: DescriptionStyle): ChoiceDetail {
  const armor = totalArmor(monster.armor)
  const actions = monster.maxActions
  const damage = `[tq-icon tq-derived-damage|Damage a blow] **${Math.round(monster.damage)}**`
  const chances = `**${Math.round(monster.derived.hitChance * 100)}%** to Hit you, **${Math.round(monster.derived.dodgeChance * 100)}%** to Dodge`
  return {
    split: {
      lines: [chances],
      readouts: monsterReadouts({
        name: title, damage: monster.damage, actions, armor: monster.armor, health: monster.maxHitPoints, maxHealth: monster.maxHitPoints,
      }),
    },
    title,
    lines: [
      [
        `[tq-icon tq-derived-health|Health] **${monster.maxHitPoints}**`,
        `[tq-icon tq-derived-actions|Action${actions === 1 ? '' : 's'} a round] **${actions}**`,
        damage,
        ...(armor > 0 ? [`[tq-icon tq-combat-armor|Armor, which magic goes through] **${armor}**`] : []),
      ].join('  '),
      // Its contested chances against THIS player (`derived` is resolved
      // against them), which is what makes two offers of one tier different
      // fights. Without the run's Luckiness, as everywhere a creature is
      // described (model/monsters.ts).
      chances,
    ],
    more: [
      ...(monster.count > 1 ? [`${monster.count} of them, fought as one`] : []),
      ...(armor > 0 ? [`${armor} Armor, and magic goes through it`] : []),
      ...(monster.combatClass?.moves ?? []).map((move) => `${move.name}: ${moveLine(move, style)}`),
    ],
  }
}
