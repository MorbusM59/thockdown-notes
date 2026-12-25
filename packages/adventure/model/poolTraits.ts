// WHAT A KIND OF MONSTER TENDS TO BE LIKE, for the screen that asks which
// kind to follow: what its members have more of than an ordinary fighter, and
// what they have less of. Read off the species themselves
// (content/species.ts), so it cannot describe a pool other than the one the
// hunt draws from.

import type { ModifierEffect } from './modifiers'
import { DERIVED_ICONS, DERIVED_LABELS } from './stats'
import type { EncounterPoolId, Species } from './vectors'

/** The share of a pool that must lean one way, those leaning the other taken off, for the pool to. */
const TENDENCY_SHARE = 1 / 4

const ARMOR = '[fa-solid fa-shield-halved|Armor]'

/** The quantity an effect moves, as its glyph, and which way; null where it moves none monsters are compared by. */
function leaning(effect: ModifierEffect): { term: string; push: number } | null {
  switch (effect.kind) {
    case 'derivedPercent':
    case 'derivedPercentOnAction':
    case 'derivedPercentWhileHealth':
      return { term: `[${DERIVED_ICONS[effect.derived]}|${DERIVED_LABELS[effect.derived]}]`, push: effect.percent }
    case 'naturalArmor':
      return { term: ARMOR, push: effect.amount }
    case 'noDecayingArmor':
      return { term: ARMOR, push: -1 }
    default:
      return null
  }
}

/**
 * What these species tend to have more of and less of, each as a glyph in
 * narration markup, the most widely shared first.
 */
export function poolTendencies(species: readonly Species[]): { up: string[]; down: string[] } {
  const net = new Map<string, number>()
  for (const one of species) {
    // A species has one say per quantity, however many effects move it.
    const own = new Map<string, number>()
    for (const effect of one.effects) {
      const lean = leaning(effect)
      if (lean) own.set(lean.term, (own.get(lean.term) ?? 0) + lean.push)
    }
    for (const [term, push] of own) net.set(term, (net.get(term) ?? 0) + Math.sign(push))
  }
  const tending = (direction: 1 | -1) => [...net]
    .filter(([, count]) => count * direction >= species.length * TENDENCY_SHARE)
    .sort((left, right) => (right[1] - left[1]) * direction)
    .map(([term]) => term)
  return { up: tending(1), down: tending(-1) }
}

export function speciesInPool(species: readonly Species[], pool: EncounterPoolId): Species[] {
  return species.filter((one) => !one.playable && one.encounterPool === pool)
}
