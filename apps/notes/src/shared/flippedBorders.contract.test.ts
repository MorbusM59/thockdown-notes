// verify: reads-repository (scripts/verify.mjs, "what a test reads from disk")
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// A dark layout is the light one with the whole scene inverted, so a dark line
// comes out light by itself. `.app-shell.shadow-flip` turns some tokens white
// for such a layout; a border drawn with one of those is inverted twice and
// comes out dark on a dark surface. No border may use one.

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url))
const withoutComments = (path: string) => readFileSync(join(repositoryRoot, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const stylesheets = ['apps/notes/src', 'apps/soundscapes/src', 'packages'].flatMap((folder) =>
  readdirSync(join(repositoryRoot, folder), { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.css') && !path.includes('node_modules'))
    .map((path) => `${folder}/${path}`))

describe('borders', () => {
  it('use no token that a dark layout flips', () => {
    const flipBlock = /\.app-shell\.shadow-flip\s*\{([^}]*)\}/.exec(withoutComments('packages/look/tokens.css'))?.[1] ?? ''
    const flipped = new Set([...flipBlock.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))
    expect(flipped).toContain('--color-border-dark-20')

    const borders = stylesheets.flatMap((path) =>
      [...withoutComments(path).matchAll(/(?<![\w-])border(?:-(?:top|right|bottom|left))?(?:-color)?\s*:\s*([^;}]+)/g)]
        .map((match) => ({ path, value: match[1].trim() })))
    expect(borders.length).toBeGreaterThan(50)

    const inverted = borders.filter(({ value }) => [...value.matchAll(/var\((--[\w-]+)/g)].some((match) => flipped.has(match[1])))
    expect(inverted).toEqual([])
  })
})
