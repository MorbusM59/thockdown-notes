// The only React in the adventure module, and the only file that knows the
// game is played through the escape-hold ring.
//
// Everything above it (core/, model/, content/, stages/) is pure data and
// pure functions; everything below it (EscapeHoldPanel.tsx and the two
// bars) knows about modes, cells and status but nothing about adventures.
// This file is the hinge, and it is deliberately the only file that would
// have to change to play the same game somewhere else.
//
// Only the desktop's temporary scrollback lives here. The save lives in App.tsx alongside every other
// persisted value, because it must reach disk the moment it changes
// (CLAUDE.md, on the two halves of state persistence) and a hook keeping
// its own copy would be a second source of truth for it. Whether the game
// is on screen is not this hook's either: that is App's `adventureView`, a
// slot-level view exactly like the User Guide's, which is what makes the
// game appear over an EMPTY editor rather than on top of somebody's note.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  EMPTY_ESCAPE_MENU_CONTRIBUTION,
  type EscapeMenuCell,
  type EscapeMenuContribution,
  type EscapeMenuMode,
} from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { catalogFor, THOCKQUEST } from './content'
import { buildContext, choose, currentScreen, enterEntryScreen, enterInterlude, type DirectorDeps } from './core/director'
import { activeGame, emptySave, withKeepMark, type GameSave } from './model/gameState'
import { boundaryKeyFor } from './model/autoAdvance'
import { COMBAT_STAGE_ID } from './stages/ids'
import { roundFromJson } from './model/combat'
import type { Modifier, ModifierKind } from './model/modifiers'
import { createSeed } from './core/rng'
import { ROOT_STAGE_ID, STAGES } from './stages'
import { FAME_STAGE_ID, STAT_POINT_STAGE_ID } from './stages/ids'
import { desktopChrome, desktopNarration, chromeGauges, chromeIdentity, chromeMeters, chromeStrip, statusReadouts } from './chrome'

const DEPS: DirectorDeps = {
  stages: STAGES,
  content: THOCKQUEST,
  rootStageId: ROOT_STAGE_ID,
}

/**
 * The catalog of the run currently open. NOT a module constant, which is what
 * it was: items are rolled from the run's own seed (content/index.ts's
 * `catalogFor`), so one built at import time would describe whichever game
 * happened to be open first and go on describing it forever. `catalogFor`
 * memoizes per seed, so asking every render costs a map lookup.
 */
function catalogOf(save: GameSave): ReadonlyMap<string, Modifier> {
  const game = save.games.find((candidate) => candidate.id === save.activeGameId)
  return catalogFor(THOCKQUEST, game?.seed ?? 0)
}

export interface AdventureEscapeMenuOptions {
  /**
   * Whether the game currently owns an editor slot (App's `adventureView`).
   * Everything this hook produces is gated on it: the ring's takeover, and
   * the status the tab and chapter bars show around the empty editor.
   */
  isAdventureViewActive: boolean
  desktop?: boolean
  /** The persisted save, or null before anything has ever been played. */
  save: GameSave | null
  /**
   * Commits a save. Called after every choice, and the caller persists
   * immediately -- a choice the player made and the app then forgot is the
   * one failure this module cannot recover from.
   */
  onCommitSave: (save: GameSave) => void
  /**
   * Closes the whole adventure view, giving the slot back whatever it held.
   * Leaving is a slot-level act, not a menu-level one: dismissing the ring
   * alone just lowers it over a game still in progress. The save is
   * untouched -- the same right-click drops straight back into the same
   * screen, which is the whole promise the persisted stack exists to keep.
   */
  onLeave: () => void
}

/**
 * WHICH ROUND THE FIGHT IS ON, or null when there is no fight.
 *
 * Read out of the combat frame's own state rather than tracked beside it:
 * the round belongs to the fight, and a copy kept here would be a second
 * answer that goes stale the moment a round turns over without this hook
 * re-rendering. Null is the honest answer everywhere else and is what makes
 * a combat-scoped hold decline to start outside one.
 */
function roundNumberOf(save: GameSave, stageId: string): number | null {
  if (stageId !== COMBAT_STAGE_ID) return null
  const frame = save.director.stack[save.director.stack.length - 1]
  if (!frame || frame.stageId !== COMBAT_STAGE_ID) return null
  return roundFromJson(frame.state.round as never).roundNumber
}

export function useAdventureEscapeMenu(options: AdventureEscapeMenuOptions): EscapeMenuContribution {
  const { desktop, isAdventureViewActive, save, onCommitSave, onLeave } = options

  // Read through refs by the opening effect below, so that effect can depend
  // on the OPENING alone. Depending on the save would re-run it after every
  // choice -- which is the whole failure `enterEntryScreen` documents --
  // and depending on the callback would make correctness hinge on how well
  // the caller memoizes it.
  const saveRef = useRef(save)
  saveRef.current = save
  const commitRef = useRef(onCommitSave)
  commitRef.current = onCommitSave

  /**
   * A SLOT SHOWING THE GAME ALWAYS HAS A SCREEN, and this is what makes that
   * true rather than something each writer has to remember.
   *
   * An empty stack means `currentScreen` returns null, which draws as an
   * occupied slot with nothing in it and a lit window control over it. That
   * is a real state the game can reach while the view stays up: turning TRUE
   * MODE on wipes the run in progress and clears the stack with it
   * (`withTrueMode`), correctly -- a frame parked mid-fight against a run
   * that no longer exists is the one thing the director cannot present. What
   * was missing is that nobody put the entry screen back, so the reader was
   * left looking at the empty state instead of the start screen.
   *
   * So the condition is "the view is up AND there is no screen", which is the
   * impossible state stated directly, and the fix is a DERIVATION rather than
   * a call bolted to the wipe: a future reason for the stack to empty is
   * covered without its author knowing this exists. Depending on the whole
   * SAVE would re-run after every choice, which is the failure
   * `enterEntryScreen` documents; depending on the one boolean re-asks
   * exactly when the answer can have changed. Entering a stage may roll, and
   * a roll during render would make the draw order depend on how many times
   * React re-rendered -- the one thing a replayable game cannot survive
   * (core/rng.ts) -- so it happens here rather than in the render below.
   */
  const hasNoScreen = (save?.director.stack.length ?? 0) === 0
  useEffect(() => {
    if (!isAdventureViewActive) return
    const now = Date.now()
    const current = saveRef.current ?? emptySave(createSeed(now))
    const opened = enterEntryScreen(current, DEPS, now)
    if (opened !== current || saveRef.current === null) commitRef.current(opened)
  }, [isAdventureViewActive, hasNoScreen])

  // Keep old action groups across round and stage boundaries, without adding
  // a growing history to the save. Even identical actions get separate entries.
  const [history, setHistory] = useState<readonly (readonly string[])[]>([])
  const commitAction = useCallback((next: GameSave) => {
    if (!save || next === save) return
    if (desktop) {
      if (next.activeGameId && next.activeGameId !== save.activeGameId) {
        setHistory([])
      } else {
        const previous = desktopNarration(save)
        setHistory(older => previous.length ? [previous, ...older].slice(0, 200) : [...older])
      }
    }
    onCommitSave(next)
  }, [desktop, save, onCommitSave])

  const handleChoice = useCallback(
    (choiceId: string) => {
      if (!save) return
      const result = choose(save, choiceId, DEPS, Date.now())
      commitAction(result.save)
      if (result.hostAction === 'leave') onLeave()
    },
    [save, commitAction, onLeave],
  )

  /**
   * Marking what to carry into the next level. A host action rather than a
   * stage choice -- the strip's pills are pressed directly, and nothing about
   * the game's sequence changes when one is (see escapeMenuContract.ts's
   * `onActivate`).
   */
  const handleKeep = useCallback(
    (kind: ModifierKind, modifierId: string) => {
      if (!save) return
      const next = withKeepMark(save, kind, modifierId)
      if (next !== save) onCommitSave(next)
    },
    [save, onCommitSave],
  )

  /**
   * Pressing one of the rail's two gauges: open the screen where that gauge's
   * points are spent, on top of whatever is on screen.
   *
   * A host action rather than a stage choice, like `handleKeep` beside it --
   * but for a different reason, and the difference is the whole of why the
   * contract admits it (escapeMenuContract.ts's `EscapeMenuChromeGaugeAction`).
   * A keep mark changes nothing about the game's sequence; this does put a
   * screen up. What keeps it out of the ring is that it is not a decision: it
   * is a way IN to where the decision is taken, from the place the quantity
   * is already reported.
   *
   * Which stage each gauge opens is decided HERE rather than in chrome.ts,
   * which assembles numbers and has no business naming stages.
   */
  const handleGaugeOpen = useCallback(
    (gauge: 'fame' | 'statPoint') => {
      if (!save) return
      const next = enterInterlude(save, gauge === 'fame' ? FAME_STAGE_ID : STAT_POINT_STAGE_ID, DEPS, Date.now())
      commitAction(next)
    },
    [save, commitAction],
  )

  const activeMode = useMemo<EscapeMenuMode | null>(() => {
    if (!isAdventureViewActive || !save) return null
    const screen = currentScreen(save, DEPS)
    if (!screen) return null

    const cells: EscapeMenuCell[] = screen.choices.map((choice) => ({
      id: choice.id,
      label: choice.label,
      icon: choice.icon,
      // The stage already computed this, against the state the player is
      // actually in (model/modifiers.ts renders "+10% damage" as "+10% damage
      // (3 held)"). It used to be dropped here for want of anywhere to put
      // it -- see EscapeMenuCellDetail.
      detail: desktop && choice.detail?.split
        ? { title: choice.detail.title, more: choice.detail.more, ...choice.detail.split }
        : desktop && choice.detail?.desktopPreview
          ? { ...choice.detail, preview: choice.detail.desktopPreview }
          : choice.detail,
      // A way back sounds like a backspace rather than an Enter. Carried
      // through from the stage that authored the choice -- the ring never
      // guesses which cells mean back (escapeMenu/menuSounds.ts).
      isBack: choice.isBack,
      // Every cell keeps the menu up: the ring IS the game, and a choice
      // that closed it would end the session rather than advance it. The
      // one exception is leaving, which the director reports as a host
      // action instead -- so even that is not the cell's own decision.
      keepsMenuOpen: true,
      onSelect: () => handleChoice(choice.id),
    }))

    /**
     * HOW FAR HOLDING SPACE CARRIES, as a key that changes when it should
     * stop (model/autoAdvance.ts). Null where the reader asked for nothing,
     * where the scope is a combat one and this is not a fight, or where the
     * run is OVER: the screen after a death offers a new adventure first, and
     * a hold that carried on would start one and play it.
     *
     * The ROUND NUMBER is read out of the combat stage's own frame rather
     * than tracked here: it is the fight's state and the fight is the only
     * thing that can say what round it is on.
     */
    const game = activeGame(save)
    const boundaryKey = game?.status === 'active'
      ? boundaryKeyFor(save.settings.autoAdvanceScope, {
        runId: game.id,
        stageId: screen.stageId,
        level: game.level,
        encounter: game.encounterIndex,
        roundNumber: roundNumberOf(save, screen.stageId),
      })
      : null

    const status = {
      title: 'ThockQuest',
      narration: screen.narration,
      readouts: statusReadouts(save, THOCKQUEST),
      // The stage names itself; the identity line does not keep a table
      // of names that could fall out of step with the registry.
      identity: chromeIdentity(save, STAGES.get(screen.stageId)?.title ?? ''),
      meters: chromeMeters(save),
      strip: chromeStrip(save, catalogOf(save), handleKeep),
      gauges: chromeGauges(save, handleGaugeOpen),
    }
    return {
      id: 'adventure',
      stepKey: screen.screenKey,
      cells,
      ...(boundaryKey === null
        ? {}
        : { autoAdvance: { intervalMs: save.settings.autoAdvanceMs, boundaryKey } }),
      // The ring IS the game, so lowering it leaves the game. Anything else
      // leaves the slot occupied by an empty editor with the toggle lit --
      // a view the player can see the effects of but not reach.
      onDismiss: onLeave,
      status: desktop ? { ...desktopChrome(buildContext(save, DEPS), status), history } : status,
    }
  }, [desktop, history, isAdventureViewActive, save, handleChoice, handleKeep, handleGaugeOpen, onLeave])

  return useMemo<EscapeMenuContribution>(
    () => (activeMode ? { entryCells: [], activeMode } : EMPTY_ESCAPE_MENU_CONTRIBUTION),
    [activeMode],
  )
}
