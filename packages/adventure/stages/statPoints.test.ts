import { describe, expect, it } from 'vitest'

import { buildContext } from '../core/director'
import { NO_ARMOR } from '../model/armor'
import { activeGame, applyEffects, type GameSave } from '../model/gameState'
import { BASE_STAT_CAP, DERIVED_LABELS, formatDerived, STAT_KEYS, type StatBlock } from '../model/stats'
import { createdRun, DEPS, NOW } from '../testing/run'
import { statPointStage } from './statPoints'

/** A created run with a stat point waiting. */
function withPoint(seed: number, stats: Partial<StatBlock> = {}): GameSave {
  const save = createdRun({ seed })
  return {
    ...save,
    games: save.games.map((game) => game.id !== save.activeGameId ? game : {
      ...game, experienceEarned: game.experienceEarned + 100_000, baseStats: { ...game.baseStats, ...stats },
    }),
  }
}

describe('the stat point screen', () => {
  it('says what the point then does, for whoever the character is', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const save = withPoint(seed)
      const context = { ...buildContext(save, DEPS), armor: NO_ARMOR }
      for (const choice of statPointStage.present({}, context).choices) {
        const stat = STAT_KEYS.find((key) => choice.id === `statPoint:${key}`)
        if (!stat) continue
        const spent = statPointStage.resolve({}, choice.id, context, save.director.rng)
        const after = buildContext(applyEffects(save, spent.effects ?? [], DEPS.content, NOW), DEPS)
        const said = [...(choice.detail?.lines ?? []), ...(choice.detail?.more ?? [])].join('\n')
        for (const key of ['maxHitPoints', 'damageMultiplier', 'actionsPerRound'] as const) {
          const [from, to] = [context.profile!.derived[key], after.profile!.derived[key]].map((value) => formatDerived(key, value))
          const line = `${DERIVED_LABELS[key]} ${from} → ${to}`
          if (from === to) expect(said, `seed ${seed}, ${stat}`).not.toContain(`${DERIVED_LABELS[key]} ${from} → `)
          else expect(said, `seed ${seed}, ${stat}`).toContain(line)
        }
      }
    }
  })

  it('takes no point for a stat at its cap', () => {
    const save = withPoint(1, { might: BASE_STAT_CAP })
    const context = buildContext(save, DEPS)
    expect(statPointStage.present({}, context).choices.map((choice) => choice.id)).not.toContain('statPoint:might')
    expect(statPointStage.resolve({}, 'statPoint:might', context, save.director.rng).effects ?? []).toEqual([])
    expect(activeGame(save)!.baseStats.might).toBe(BASE_STAT_CAP)
  })
})
