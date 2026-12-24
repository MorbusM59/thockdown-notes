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
import { carryLimit, holdingsOfKind } from '../model/gameState'
import { describeModifier, type Modifier, type ModifierKind } from '../model/modifiers'
import { profileChanges } from './profileChanges'

/**
 * How many of an exchange's changes the bar shows; the tooltip has them all.
 * One, because two do not fit beside the question (choiceWidth.contract.test.ts).
 */
const CHANGES_SHOWN = 1

/** What giving one up for the other comes to. Exported for choiceWidth.contract.test.ts. */
export function swapPreview(context: StageContext, kind: ModifierKind, outgoingId: string, incomingId: string): { lines: string[]; more: string[] } | null {
  const outgoing = context.catalog.get(outgoingId)
  const incoming = context.catalog.get(incomingId)
  const effects = dropEffects(kind, DROP_PREFIX + outgoingId, incomingId)
  const found = effects && profileChanges(context, effects)
  if (!found || !incoming || !outgoing) return null
  const changes = [...found.health, ...found.armor, ...found.derived, ...found.stats]
  return {
    lines: changes.length > 0 ? changes.slice(0, CHANGES_SHOWN) : ['Compare effects'],
    more: [
      ...changes.slice(CHANGES_SHOWN),
      `Lose ${outgoing.name}`, ...describeModifier(outgoing, context.describe),
      `Gain ${incoming.name}`, ...describeModifier(incoming, context.describe),
    ],
  }
}

function dropDetail(context: StageContext, kind: ModifierKind, modifier: Modifier, incomingId: string) {
  const swap = swapPreview(context, kind, modifier.id, incomingId)
  if (!swap) return { lines: describeModifier(modifier, context.describe) }
  return { ...swap, split: { lines: [...swap.lines, ...swap.more], more: [], readouts: [] } }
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
          ...dropDetail(context, kind, modifier, incomingId),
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
