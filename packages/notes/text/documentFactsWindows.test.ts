import { describe, expect, it, vi } from 'vitest'
import { parseKeptWindow, splitPreviewBlockRangesProgressively, type PreviewBlockRange } from './PreviewBlockSplit'
import { buildPreviewVisibleTextProjection, finishPreviewVisibleTextProjection } from './PreviewVisibleText'
import { documentImagesIn } from './DocumentImages'
import { readDocumentFactsInWindows } from './documentFactsWindows'
import { parsePreviewMarkdown } from './previewParser'

const BLOCKS = [
  '# A heading',
  'A paragraph with **bold** and `code`.\nIts second line.',
  '- one\n- two\n\n- three, loose',
  '```js\nconst a = 1\n\nconst b = 2\n```',
  '![picture](one.png "title") and text',
  '> quoted\n> twice',
  '---',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  '<div>\nhtml\n</div>',
  '```\nunclosed fence',
  '\\\nA hard break first.',
]

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return state / 0x7fffffff
  }
}

function read(text: string, firstChunkLines?: number, parse = parseKeptWindow) {
  const ranges: PreviewBlockRange[] = []
  const facts = readDocumentFactsInWindows(text, (next) => { ranges.push(...next) }, firstChunkLines, parse)
  return { ranges, images: facts.images, projection: finishPreviewVisibleTextProjection(facts.projection()) }
}

describe('readDocumentFactsInWindows', () => {
  it('gives the facts of a fresh parse after every edit, whatever windows it remembers', () => {
    const next = random(7)
    const pick = () => BLOCKS[Math.floor(next() * BLOCKS.length)]
    const blocks = Array.from({ length: 24 }, pick)
    for (let step = 0; step < 80; step += 1) {
      const at = Math.floor(next() * blocks.length)
      const kind = next()
      if (kind < 0.4) blocks[at] = `${blocks[at]} x${step}`
      else if (kind < 0.6) blocks[at] = pick()
      else if (kind < 0.8) blocks.splice(at, 0, pick())
      else if (blocks.length > 5) blocks.splice(at, 1)
      const text = blocks.join('\n\n')
      const got = read(text, 8)
      expect(got.ranges).toEqual([...splitPreviewBlockRangesProgressively(text, 8)].flatMap((chunk) => chunk.ranges))
      expect(got.projection).toEqual(buildPreviewVisibleTextProjection(text))
      expect(got.images).toEqual(documentImagesIn(text, splitPreviewBlockRangesProgressively))
    }
    // A few hundred whole parses, as long as it takes on a loaded machine.
  }, 30_000)

  it('shows references as the whole document defines them, wherever the definitions are', () => {
    const labels = ['one', 'Two Words', '\u00dfharp', 'esc\\]aped', '1']
    const pieces = [
      ...BLOCKS,
      ...labels.flatMap((label) => [`See [${label}], [text][${label}] and [${label}][].`, `[${label}]: /url`]),
      'A note[^n] and another[^Long].',
      '[^n]: The note.\n\n    Its second paragraph, [one].',
      '[^long]: Short.',
      '    indented code [one]',
      '> [Two\n> words]: /quoted\n\n> See [two words].',
      '- [one]\n- [^n]\n\n  [1]: /in-a-list',
      '```\n[1]: /not-one\n```',
      '![alt][one] and [^one] and [n]',
    ]
    const next = random(11)
    const pick = () => pieces[Math.floor(next() * pieces.length)]
    for (let round = 0; round < 40; round += 1) {
      const blocks = Array.from({ length: 16 }, pick)
      for (let step = 0; step < 6; step += 1) {
        blocks[Math.floor(next() * blocks.length)] = pick()
        const text = blocks.join('\n\n')
        expect(read(text, 4).projection, text).toEqual(buildPreviewVisibleTextProjection(text))
      }
    }
  }, 30_000)

  it('reads again only the windows that hold a bracket, and those once', () => {
    const lines = Array.from({ length: 12_000 }, (_, i) => (i % 2 === 0 ? `Paragraph number ${i}.` : ''))
    lines[6000] = 'See [ref].'
    lines.push('[ref]: /url')
    const parse = vi.fn(parsePreviewMarkdown)
    const project = () => readDocumentFactsInWindows(lines.join('\n'), () => {}, undefined, undefined, parse).projection()
    expect(finishPreviewVisibleTextProjection(project()).visibleText).toContain('See ref.')
    expect(parse.mock.calls.length).toBe(2)
    parse.mockClear()
    lines[2000] += ' Edited.'
    project()
    expect(parse.mock.calls.length).toBe(0)
  })

  it('does not begin a window with a line that reads differently under the definition before it', () => {
    for (let lead = 0; lead < 24; lead += 1) {
      const text = [
        ...Array.from({ length: lead }, (_, i) => `Lead ${i}.\n`),
        ...Array.from({ length: 60 }, (_, i) => `Paragraph ${i}.\n\n[ref${i}]: /url${i}\n2. not a list ${i}\n`),
      ].join('\n')
      const whole = [...splitPreviewBlockRangesProgressively(text, 100_000)].flatMap((chunk) => chunk.ranges)
      expect(read(text, 32).ranges).toEqual(whole)
    }
  })

  it('parses only the windows an edit reached', () => {
    const lines = Array.from({ length: 12_000 }, (_, i) => (i % 2 === 0 ? `Paragraph number ${i}.` : ''))
    const parse = vi.fn(parseKeptWindow)
    read(lines.join('\n'), undefined, parse)
    const whole = parse.mock.calls.length
    expect(whole).toBeGreaterThan(8)

    parse.mockClear()
    lines[6000] += ' Edited.'
    read(lines.join('\n'), undefined, parse)
    expect(parse.mock.calls.length).toBe(1)

    parse.mockClear()
    read(lines.join('\n'), undefined, parse)
    expect(parse.mock.calls.length).toBe(0)

    // Lines added: the windows after the edit begin where they did.
    lines.splice(3001, 0, '', 'A new paragraph.')
    read(lines.join('\n'), undefined, parse)
    expect(parse.mock.calls.length).toBeLessThanOrEqual(3)
  })
})
