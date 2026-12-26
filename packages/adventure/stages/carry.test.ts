import { describe, expect, it } from 'vitest'

import { catalogFor, rolledPool, THOCKQUEST } from '../content'
import { buildContext } from '../core/director'
import { createdRun, DEPS, NOW, withVectors } from '../testing/run'
import { NO_ARMOR, totalArmor } from '../model/armor'
import { applyEffects, emptySave } from '../model/gameState'
import { describeModifier, resolveProfile, type Modifier } from '../model/modifiers'
import { createStatBlock } from '../model/stats'
import type { StageContext } from '../core/stage'
import { narrationPills, narrationText, parseNarration } from '@thockdown/interaction/escapeMenu/narrationMarkup'
import { DROP_CANCEL, dropChoices, dropEffects } from './carry'

const CATALOG = catalogFor(THOCKQUEST, 0)

function contextHolding(ids: readonly string[]): StageContext {
  const held = ids.flatMap((id) => {
    const modifier = CATALOG.get(id)
    return modifier ? [modifier] : []
  })
  return {
    save: emptySave(1),
    game: null,
    content: THOCKQUEST,
    catalog: CATALOG,
    items: rolledPool(THOCKQUEST, 0, 'item'),
    traits: rolledPool(THOCKQUEST, 0, 'trait'),
    armor: NO_ARMOR,
    describe: 'verbose',
    profile: resolveProfile(createStatBlock(0), held, { items: 0, traits: 0 }),
    held,
  }
}

describe('the question when your hands are full', () => {
  it.each([
    // Wears armor, and cannot (`noDecayingArmor`): a buckler is worth nothing to the second.
    { species: 'masurian', wearsArmor: true },
    { species: 'mertok', wearsArmor: false },
  ])('previews the armor every exchange results in for a $species, without applying one', ({ species, wearsArmor }) => {
    // Every item against the one held: what a piece is worth is rolled per
    // run, so any one exchange may happen to leave the armor as it was.
    const save = withVectors(createdRun(), { species })
    const original = JSON.stringify(save)
    const context = buildContext(save, DEPS)
    let changed = 0
    for (const incoming of context.items.filter((item) => !context.held.includes(item))) {
      const choice = dropChoices(context, 'item', incoming.id)[0]
      const effects = dropEffects('item', choice.id, incoming.id)!
      const after = buildContext(applyEffects(save, effects, THOCKQUEST, NOW), DEPS)
      const all = [...choice.detail!.lines, ...choice.detail!.more!]
      const from = totalArmor(context.armor)
      const to = totalArmor(after.armor)
      expect(all.filter((line) => line.startsWith('Armor ') && line.includes('→')))
        .toEqual(from === to ? [] : [`Armor ${from} → ${to}`])
      if (from !== to) changed += 1
    }
    expect(changed > 0).toBe(wearsArmor)
    expect(JSON.stringify(save)).toBe(original)
  })

  it.each(['item', 'trait'] as const)('shows the %s gained and the one given up as six pills, in either style', kind => {
    const verbose = buildContext(createdRun(), DEPS)
    const incoming = (kind === 'item' ? verbose.items : verbose.traits).find(modifier => !verbose.held.includes(modifier))!
    for (const describe of ['concise', 'verbose'] as const) {
      const context: StageContext = { ...verbose, describe }
      const held = context.held.find(modifier => modifier.kind === kind)!
      const choices = dropChoices(context, kind, incoming.id)
      const desktop = choices[0].detail!.desktopPreview!
      expect(desktop.panels.leading).toEqual(describeModifier(incoming, 'concise'))
      expect(desktop.panels.trailing).toEqual(describeModifier(held, 'concise'))
      expect(narrationPills(desktop.entry).map(({ line }) => line.split('|')[0]))
        .toEqual(['[' + incoming.icon, '[tq-icon tq-controls-swap', '[' + held.icon])
      const pills = narrationPills(choices[0].detail!.preview!.entry)
      const words = pills.map(({ line }) => narrationText(parseNarration(line)))
      const effects = (modifier: Modifier) => describeModifier(modifier, 'concise').map(line => narrationText(parseNarration(line))).join(' | ')
      const [take, drop] = kind === 'item' ? ['Pick up', 'Drop'] : ['Gain', 'Lose']
      expect(words).toEqual([`${take} ${incoming.name}`, effects(incoming), take, drop, effects(held), `${drop} ${held.name}`])
      expect(pills[2].line).toContain('tq-controls-gain')
      expect(pills[3].line).toContain('tq-controls-lose')
      expect(pills[1].detail).toEqual(describe === 'verbose' ? describeModifier(incoming, 'verbose') : [])
      expect(pills[2].detail).toEqual(choices[0].detail!.lines)
      expect(choices.at(-1)?.detail?.preview).toBeUndefined()
    }
  })

  it('names the ACT, and the act differs by kind', () => {
    // The ring's centre shows this label and nothing else while the dial sits
    // on the cell, so a list of the things you are carrying -- on a screen
    // that follows a purchase -- would read as a second offer. The verb is
    // the only thing that says which way round the question is.
    const items = dropChoices(contextHolding(['whetstone']), 'item', 'iron-buckler')
    expect(items[0].label).toBe('Drop Whetstone')

    const traits = dropChoices(contextHolding(['second-skin']), 'trait', 'opportunist')
    expect(traits[0].label).toBe('Lose Second Skin')
  })

  it('offers a way back, naming what would be left behind', () => {
    const choices = dropChoices(contextHolding(['whetstone']), 'item', 'iron-buckler')
    expect(choices[choices.length - 1].id).toBe(DROP_CANCEL)
    expect(choices[choices.length - 1].label).toBe('Leave Iron Buckler')
  })

  it('gives up the one chosen BEFORE taking the new one', () => {
    // The other order would be the fourth of three, and the limit is a rule
    // about what a player may choose to hold rather than a guard buried in
    // the effect that applies it.
    expect(dropEffects('item', 'drop:whetstone', 'iron-buckler')).toEqual([
      { kind: 'releaseModifier', modifierKind: 'item', modifierId: 'whetstone' },
      { kind: 'acquireModifier', modifierKind: 'item', modifierId: 'iron-buckler' },
    ])
  })

  it('reads a cancel as no effects at all, not as a drop of nothing', () => {
    expect(dropEffects('item', DROP_CANCEL, 'iron-buckler')).toBeNull()
  })
})
