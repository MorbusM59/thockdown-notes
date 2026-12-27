// verify: reads-repository (scripts/verify.mjs, "what a test reads from disk")
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// A dark layout is the light one with the whole scene inverted, so a dark line
// comes out light by itself. `.app-shell.shadow-flip` turns some tokens white
// for such a layout; a border drawn with one of those is inverted twice and
// comes out black on black. No border in a rendered note may use one.

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url))
const withoutComments = (path: string) => readFileSync(join(repositoryRoot, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('the borders of a rendered note', () => {
  it('use no token that a dark layout flips', () => {
    const flipBlock = /\.app-shell\.shadow-flip\s*\{([^}]*)\}/.exec(withoutComments('packages/look/tokens.css'))?.[1] ?? ''
    const flipped = new Set([...flipBlock.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))
    expect(flipped).toContain('--color-border-dark-20')

    const borders = [...withoutComments('apps/notes/src/styles/components/markdown.css').matchAll(/^\s*border(?:-(?:top|right|bottom|left))?(?:-color)?\s*:\s*([^;]+);/gm)]
      .map((match) => match[1])
    expect(borders.length).toBeGreaterThan(5)

    const inverted = borders.filter((value) => [...value.matchAll(/var\((--[\w-]+)/g)].some((match) => flipped.has(match[1])))
    expect(inverted).toEqual([])
  })
})
