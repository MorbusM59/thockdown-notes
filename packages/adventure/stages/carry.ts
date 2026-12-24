// Taking something when your hands are full.
//
// A run carries three of each kind (`carryLimit`). At the limit, taking
// something new is not refused -- it is a CHOICE about what to give up, made
// in the ring, because giving up a trait to make room for another is a step
// in the game rather than a standing preference (which is what the strip's
// keep marks are, and why those are pressed on the chrome instead).
//
// WHY THIS IS A HELPER AND NOT A STAGE. Every acquiring stage would like to
// push a "what do you drop" stage and carry on afterwards -- and a pushed
// stage cannot change its parent's state (core/stage.ts: `push` carries no
// `state`). So the parent could not have recorded that the offer was taken
// before handing over, and popping back would land on the same screen with
// the same offer still on it. The alternative is one SHARED STEP that each
// acquiring stage runs inside its own frame: the stage keeps `pendingId` in
// its own state, this module builds the screen and the effects, and the flow
// stays where the flow's state already lives.
//
// The whole rule is here rather than at each caller, which is the point: three
// stages acquire things (loot, the trader, the Oracle) and none of them should
// be able to disagree about what happens when the hands are full.

import type { Choice } from '../core/screen'
import type { Effect } from '../model/effects'
import type { StageContext } from '../core/stage'
import { totalArmor } from '../model/armor'
import { DERIVED_KEYS, DERIVED_LABELS, formatDerived, STAT_KEYS, STAT_LABELS } from '../model/stats'
import { activeGame, applyEffects, armorOf, profileOf, carryLimit, holdingsOfKind } from '../model/gameState'
import { describeModifier, type ModifierKind } from '../model/modifiers'

// Resolve the same pair of effects as accepting, on a disposable save.
// This includes conditional bonuses and worn armor without advancing the run.
function swapPreview(context: StageContext, kind: ModifierKind, outgoingId: string, incomingId: string) {
  const outgoing = context.catalog.get(outgoingId)
  const incoming = context.catalog.get(incomingId)
  const before = context.profile
  const effects = dropEffects(kind, DROP_PREFIX + outgoingId, incomingId)
  if (!context.game || !before || !effects || !incoming || !outgoing) return null
  const save = applyEffects(context.save, effects, context.content, context.game.updatedAtMs)
  const game = activeGame(save)
  if (!game) return null
  const after = profileOf(save, game, context.content)
  const changes: string[] = []
  function compare(label: string, from: string | number, to: string | number) {
    if (from !== to) changes.push(label + ' ' + from + ' → ' + to)
  }
  compare('Health', context.game.hitPoints + '/' + before.derived.maxHitPoints, game.hitPoints + '/' + after.derived.maxHitPoints)
  compare('Armor', totalArmor(context.armor), totalArmor(armorOf(save, game, context.content)))
  for (const key of DERIVED_KEYS) {
    if (key === 'maxHitPoints') continue
    compare(DERIVED_LABELS[key], formatDerived(key, before.derived[key]), formatDerived(key, after.derived[key]))
  }
  for (const key of STAT_KEYS) compare(STAT_LABELS[key], before.stats[key], after.stats[key])
  const lost = describeModifier(outgoing, context.describe)
  const gained = describeModifier(incoming, context.describe)
  const count = changes.slice(0, 2).join(' · ').length > 32 ? 1 : 2
  return {
    lines: changes.length ? changes.slice(0, count) : ['Compare effects'],
    more: [...changes.slice(count), 'Lose ' + outgoing.name, ...lost, 'Gain ' + incoming.name, ...gained],
  }
}

/** The cell id a drop choice carries, so a stage can recognise one. */
export const DROP_PREFIX = 'drop:'

/** Changing your mind. Costs nothing, because nothing has been taken yet. */
export const DROP_CANCEL = 'drop:cancel'

export function readPendingId(state: { pendingId?: unknown }): string | null {
  return typeof state.pendingId === 'string' && state.pendingId.length > 0 ? state.pendingId : null
}

/** Whether taking one more of this kind means giving something up first. */
export function handsAreFull(context: StageContext, kind: ModifierKind): boolean {
  const game = context.game
  if (!game) return false
  return holdingsOfKind(context.save, game.id, kind).length >= carryLimit(game, kind)
}

/**
 * The screen: one cell per thing held of that kind, and a way back.
 *
 * The cell NAMES THE ACT, not the thing -- "Drop Whetstone", "Lose Patient
 * Hunter" -- because the ring's centre shows that label and nothing else
 * while the dial sits on it (escapeMenuContract.ts). A list of the things you
 * are carrying, on a screen that follows a purchase, reads as a second offer;
 * the verb is the only thing that says which way round this question is. An
 * item is DROPPED, a trait is LOST: you put one down and the other leaves you.
 *
 * CANCELLING IS FREE, and that is a property of the flow rather than a
 * kindness: the offer is not applied until this screen is answered (the
 * acquiring stage holds it as `pendingId` and spends nothing), so backing out
 * returns exactly the state that was there before. The first version of this
 * screen had no way back, on the reasoning that the choice was already made
 * -- which was wrong about its own design.
 */
export function dropChoices(context: StageContext, kind: ModifierKind, incomingId: string): Choice[] {
  const incoming = context.catalog.get(incomingId)
  const verb = kind === 'item' ? 'Drop' : 'Lose'
  return [
    ...context.held
      .filter((modifier) => modifier.kind === kind)
      .map((modifier) => ({
        id: `${DROP_PREFIX}${modifier.id}`,
        label: `${verb} ${modifier.name}`,
        icon: modifier.icon,
        detail: {
          title: `${verb} ${modifier.name}`,
          ...(swapPreview(context, kind, modifier.id, incomingId) ?? { lines: describeModifier(modifier, context.describe) }),
        },
      })),
    {
      id: DROP_CANCEL,
      label: incoming ? `Leave ${incoming.name}` : 'Leave it',
      icon: 'fa-solid fa-rotate-left',
      isBack: true,
      detail: { title: 'Change your mind', lines: ['Nothing given up or taken'] },
    },
  ]
}

/** What a drop choice is worth: the one given up, then the one taken. */
export function dropEffects(kind: ModifierKind, choiceId: string, incomingId: string): Effect[] | null {
  if (choiceId === DROP_CANCEL) return null
  if (!choiceId.startsWith(DROP_PREFIX)) return null
  const droppedId = choiceId.slice(DROP_PREFIX.length)
  return [
    // RELEASE FIRST: the acquisition would otherwise be the fourth of three,
    // and `acquireModifier` has no opinion about the limit -- the limit is a
    // rule about what a player may CHOOSE to hold, enforced where the choice
    // is offered, not a guard buried in the effect that applies it.
    { kind: 'releaseModifier', modifierKind: kind, modifierId: droppedId },
    { kind: 'acquireModifier', modifierKind: kind, modifierId: incomingId },
  ]
}

/** What the bar says while the question is up. */
export function dropNarration(incomingName: string): string {
  return `**${incomingName}.** *No room: give one up?*`
}

/** What the bar says when the question is waved away. */
export function dropCancelledNarration(incomingName: string): string {
  return `**${incomingName}** left behind.`
}
