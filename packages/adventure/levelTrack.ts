// The level as a line of stops, and which one the run stands on: the road
// (a region is chosen), the outpost, then the level's ten encounters. What
// the phone draws on its scrollbar's track (apps/soundscapes/src/QuestTrack.tsx).
//
// Derived from the record and the director's stack on every call; nothing
// about it is stored.

import { activeGame, type GameSave } from './model/gameState'
import { ENCOUNTER_TRACKS, fixedTypeAt, LEVEL_ENCOUNTER_COUNT } from './model/encounterOffers'
import { currentEncounter, displayEncounter } from './stages/levelProgress'
import {
  COMBAT_STAGE_ID, ENCOUNTER_SELECT_STAGE_ID, HUNT_STAGE_ID, LOOT_STAGE_ID, MARKET_STAGE_ID, OUTPOST_STAGE_ID, REGION_SELECT_STAGE_ID,
} from './stages/ids'

export interface LevelStop {
  key: string
  /** Icon classes for the level marker. */
  icon: string
  label: string
  /** Behind the run: an encounter spent, or a stop the run has moved on from. */
  passed: boolean
}

export interface LevelTrack {
  stops: LevelStop[]
  /** The stop the run stands on, or null before it has set out. */
  current: number | null
}

const ROAD = 0
const OUTPOST = 1
/** The first encounter's place in the line. */
const ENCOUNTERS = 2

const MINI_BOSS_ICON = 'tq-icon tq-actors-mini-boss'
const BOSS_ICON = 'tq-icon tq-actors-boss'
/** An open encounter whose track has not been chosen yet. */
const OPEN_ICON = 'tq-icon tq-journey-open-encounter'

/**
 * Which stop a stage belongs to, or null for one that is not on the road:
 * the camp and character creation, and the two screens a gauge opens over
 * whatever is underneath (fame, stat points).
 */
function stopOf(stageId: string, encounter: number): number | null {
  switch (stageId) {
    case REGION_SELECT_STAGE_ID: return ROAD
    case OUTPOST_STAGE_ID:
    case MARKET_STAGE_ID: return OUTPOST
    case ENCOUNTER_SELECT_STAGE_ID:
    case HUNT_STAGE_ID:
    case COMBAT_STAGE_ID:
    case LOOT_STAGE_ID: return ENCOUNTERS + encounter - 1
    default: return null
  }
}

export function levelTrack(save: GameSave): LevelTrack {
  const game = activeGame(save)
  const tracked = game?.trackedPools ?? []
  // The topmost screen that stands on a stop. Everything over it (a gauge's
  // screen, the camp a reopened game starts at) leaves the run where it is.
  let current: number | null = null
  if (game) {
    for (let index = save.director.stack.length - 1; index >= 0 && current === null; index -= 1) {
      current = stopOf(save.director.stack[index].stageId, displayEncounter(game))
    }
  }

  const spent = game ? currentEncounter(game) - 1 : 0
  const encounters: LevelStop[] = []
  // `trackedPools` holds one entry per OPEN encounter, in the order they were
  // followed, so an open encounter's icon is found by counting only those.
  let open = 0
  for (let encounter = 1; encounter <= LEVEL_ENCOUNTER_COUNT; encounter += 1) {
    const fixed = fixedTypeAt(encounter)
    const track = fixed ? undefined : ENCOUNTER_TRACKS.find((candidate) => candidate.id === tracked[open])
    if (!fixed) open += 1
    encounters.push({
      key: `encounter:${encounter}`,
      icon: fixed === 'boss' ? BOSS_ICON : fixed ? MINI_BOSS_ICON : track?.icon ?? OPEN_ICON,
      label: `Encounter ${encounter}${fixed === 'boss' ? ', boss' : fixed ? ', mini boss' : track ? `, ${track.label}` : ''}`,
      passed: encounter <= spent,
    })
  }

  return {
    stops: [
      { key: 'road', icon: 'tq-icon tq-journey-the-road', label: 'The road', passed: current !== null && current > ROAD },
      { key: 'outpost', icon: 'tq-icon tq-journey-outpost', label: 'Outpost', passed: current !== null && current > OUTPOST },
      ...encounters,
    ],
    current,
  }
}
