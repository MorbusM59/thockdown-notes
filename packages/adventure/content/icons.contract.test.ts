// verify: reads-repository (scripts/verify.mjs, "what a test reads from disk")
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { readdirSync, readFileSync } from 'node:fs'

import { parseNarration } from '@thockdown/interaction/escapeMenu/narrationMarkup'
import { STAT_ICONS, STAT_KEYS, STAT_LABELS, statTerm } from '../model/stats'
import { describeEffect } from '../model/modifiers'
import { describeMove } from '../model/moves'
import { THOCKQUEST, catalogFor } from './index'
import { fileURLToPath } from 'node:url'

const PACKAGE = fileURLToPath(new URL('../', import.meta.url))
const icons = path.join(PACKAGE, 'icons')
const keys = readdirSync(icons).filter(file => file.endsWith('.svg')).map(file => file.slice(0, -4)).sort()

/** Every non-test source under a directory, however deep. */
function sourcesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourcesUnder(full)
    if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) return []
    if (entry.name.includes('.test.')) return []
    return [full]
  })
}

function collectIcons(): { icon: string; where: string }[] {
  const found: { icon: string; where: string }[] = []
  // ALL FOUR VECTORS' worth, and every MOVE: a class's moves each name an
  // icon of their own and they are what the ring actually shows in a fight,
  // so a Pro-only glyph on a move would reach a player exactly as fast as one
  // on the class itself.
  for (const build of THOCKQUEST.builds) found.push({ icon: build.icon, where: `build ${build.id}` })
  for (const species of THOCKQUEST.species) found.push({ icon: species.icon, where: `species ${species.id}` })
  for (const cls of THOCKQUEST.combatClasses) {
    found.push({ icon: cls.icon, where: `class ${cls.id}` })
    for (const move of cls.moves) found.push({ icon: move.icon, where: `move ${move.id}` })
  }
  for (const region of THOCKQUEST.regions) found.push({ icon: region.icon, where: `region ${region.id}` })
  for (const modifier of [...THOCKQUEST.items, ...THOCKQUEST.traits]) {
    found.push({ icon: modifier.icon, where: `modifier ${modifier.id}` })
  }
  return found
}

describe('every icon the adventure names', () => {
  it.each(STAT_KEYS)('ships the %s initial and preserves its name in narration', (key) => {
    expect(STAT_ICONS[key]).toBe(`tq-icon tq-stats-${key}`)
    expect(parseNarration(statTerm(key, 'concise'))).toEqual([
      { kind: 'icon', icon: STAT_ICONS[key], label: STAT_LABELS[key] },
    ])
  })

  it('keeps the catalog, masks and assets in one-to-one correspondence', () => {
    const css = readFileSync(path.join(icons, 'icons.css'), 'utf8')
    const doc = readFileSync(path.join(PACKAGE, '../../docs/thockquest-icons.md'), 'utf8')
    expect([...css.matchAll(/\.tq-([a-z0-9-]+) \{ --tq-icon: url\('\.\/\1\.svg\?inline'\);/g)].map(m => m[1]).sort()).toEqual(keys)
    expect([...doc.matchAll(/src="\.\.\/packages\/adventure\/icons\/([a-z0-9-]+)\.svg".*?`\1`/g)].map(m => m[1]).sort()).toEqual(keys)
    for (const key of keys) {
      const svg = readFileSync(path.join(icons, key + '.svg'), 'utf8')
      expect(svg, key).toContain('viewBox="0 0 120 110"')
      expect(svg, key).toContain('currentColor')
    }
  })

  it('resolves content and inline narration to shipped assets', () => {
    const classes = new Set(keys.map(key => 'tq-icon tq-' + key))
    for (const { icon, where } of collectIcons()) expect(classes.has(icon), where + ': ' + icon).toBe(true)
    const lines = [
      ...[...catalogFor(THOCKQUEST, 1234).values(), ...THOCKQUEST.species, ...THOCKQUEST.regions.map(r => r.hazard)]
        .flatMap(row => row.effects.map(effect => describeEffect(effect, 'concise'))),
      ...THOCKQUEST.combatClasses.flatMap(cls => cls.moves.flatMap(move => describeMove(move, 'concise'))),
    ]
    for (const line of lines) {
      for (const span of parseNarration(line)) {
        if (span.kind === 'icon') expect(classes.has(span.icon), line).toBe(true)
      }
    }
    for (const file of sourcesUnder(PACKAGE)) {
      const source = readFileSync(file, 'utf8')
      for (const [icon] of source.matchAll(/tq-icon tq-[a-z0-9-]+(?=['"|`])/g)) expect(classes.has(icon), file + ': ' + icon).toBe(true)
    }
  })
})
