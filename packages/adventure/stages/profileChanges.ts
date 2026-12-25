// What a choice would change about the character, found by making it.
//
// The choice's own effects are applied to a save nobody keeps, and the
// character is resolved from it exactly as the game resolves it everywhere
// else. So a preview takes in everything that reads the number it moves -- the
// build's tier, a species' share of Health, an item conditional on another --
// and cannot disagree with what the player gets.

import type { StageContext } from '../core/stage'
import { totalArmor } from '../model/armor'
import type { Effect } from '../model/effects'
import { activeGame, applyEffects, armorOf, heldModifiers, profileOf } from '../model/gameState'
import { DERIVED_KEYS, DERIVED_LABELS, formatDerived, STAT_KEYS, STAT_LABELS } from '../model/stats'

export interface ProfileChanges {
  /** The maximum alone: `Health 95 → 110`. */
  maxHealth: string[]
  /** Current and maximum: `Health 60/95 → 75/110`. */
  health: string[]
  armor: string[]
  derived: string[]
  stats: string[]
}

function change(label: string, from: string | number, to: string | number): string[] {
  return from === to ? [] : [`${label} ${from} → ${to}`]
}

/**
 * The context as it will stand once these effects have been applied, or the
 * one given where there is no run to apply them to. A stage's own context is
 * from BEFORE its choice, so whatever it draws for the screen after that
 * choice is drawn from this one.
 */
export function contextAfter(context: StageContext, effects: readonly Effect[]): StageContext {
  if (!context.game) return context
  const save = applyEffects(context.save, effects, context.content, context.game.updatedAtMs)
  const game = activeGame(save)
  if (!game) return context
  return {
    ...context,
    save,
    game,
    held: heldModifiers(save, game.id, context.catalog),
    armor: armorOf(save, game, context.content),
    profile: profileOf(save, game, context.content),
  }
}

export function profileChanges(context: StageContext, effects: readonly Effect[]): ProfileChanges | null {
  const { game, profile: before } = context
  if (!game || !before) return null
  const { game: changed, profile: after, armor } = contextAfter(context, effects)
  if (!changed || !after) return null
  const health = DERIVED_LABELS.maxHitPoints
  return {
    maxHealth: change(health, before.derived.maxHitPoints, after.derived.maxHitPoints),
    health: change(health, `${game.hitPoints}/${before.derived.maxHitPoints}`, `${changed.hitPoints}/${after.derived.maxHitPoints}`),
    armor: change('Armor', totalArmor(context.armor), totalArmor(armor)),
    derived: DERIVED_KEYS.filter((key) => key !== 'maxHitPoints')
      .flatMap((key) => change(DERIVED_LABELS[key], formatDerived(key, before.derived[key]), formatDerived(key, after.derived[key]))),
    stats: STAT_KEYS.flatMap((key) => change(STAT_LABELS[key], before.stats[key], after.stats[key])),
  }
}
