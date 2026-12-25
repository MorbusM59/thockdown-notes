// WHAT A KIND OF MONSTER BRINGS TO A FIGHT, for the screen that asks which
// kind to follow. Read off the species themselves (content/species.ts), so it
// cannot describe a pool other than the one the hunt draws from.
//
// Two answers, because the player has two questions. What its members SHARE
// says what following it will be like; each member's SIGNATURE says what
// makes that one different. A species' signature is its first effect: the
// content leads with what the creature is known for.

import { describeEffect, type DescriptionStyle, type ModifierEffect } from './modifiers'
import { DERIVED_LABELS } from './stats'
import type { EncounterPoolId, Species } from './vectors'

/** How many shared traits a summary names, the most widely shared first. */
const SHARED_SHOWN = 3

/** The direction an effect pushes one quantity, in words, or null where it pushes none a player compares monsters by. */
function leaning(effect: ModifierEffect): string | null {
  switch (effect.kind) {
    case 'derivedPercent':
    case 'derivedPercentOnAction':
    case 'derivedPercentWhileHealth':
      return effect.percent === 0 ? null : `${effect.percent > 0 ? 'high' : 'low'} ${DERIVED_LABELS[effect.derived]}`
    case 'naturalArmor':
      return 'Natural Armor'
    case 'noDecayingArmor':
      return 'no Armor'
    default:
      return null
  }
}

/**
 * What at least half of these species, and never fewer than two, have in
 * common: `All: ...` for what every one has and `Often: ...` for the rest.
 */
export function sharedTraits(species: readonly Species[]): string[] {
  const counts = new Map<string, number>()
  for (const one of species) {
    const own = new Set(one.effects.map(leaning).filter((trait): trait is string => trait !== null))
    for (const trait of own) counts.set(trait, (counts.get(trait) ?? 0) + 1)
  }
  const shared = [...counts]
    .filter(([, count]) => count >= 2 && count * 2 >= species.length)
    .sort((left, right) => right[1] - left[1])
    .slice(0, SHARED_SHOWN)
  const named = (word: string, of: typeof shared) => (of.length > 0 ? [`${word}: ${of.map(([trait]) => trait).join(', ')}`] : [])
  return [
    ...named('All', shared.filter(([, count]) => count === species.length)),
    ...named('Often', shared.filter(([, count]) => count < species.length)),
  ]
}

export function speciesInPool(species: readonly Species[], pool: EncounterPoolId): Species[] {
  return species.filter((one) => !one.playable && one.encounterPool === pool)
}

/** One species and what sets it apart. */
export function signatureLine(species: Species, style: DescriptionStyle): string {
  return speciesLine(species, species.effects.slice(0, 1), style)
}

/** One species and everything it does. */
export function fullLine(species: Species, style: DescriptionStyle): string {
  return speciesLine(species, species.effects, style)
}

function speciesLine(species: Species, effects: readonly ModifierEffect[], style: DescriptionStyle): string {
  return `[${species.icon}|] **${species.name}** ${effects.map((effect) => describeEffect(effect, style)).join(', ')}`
}
