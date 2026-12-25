import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import { describe, it, expect } from 'vitest'
import { splitPreviewBlockRangesProgressively } from './PreviewBlockSplit'
import {
  appendProjectionNodes,
  createPreviewVisibleTextAccumulator,
  finishPreviewVisibleTextProjection,
  projectionNeedsWholeDocumentParse,
} from './PreviewVisibleText'
import { buildPreviewVisibleTextProjection, mapVisibleOffsetToSourceOffset } from './PreviewVisibleText'
import { buildDocumentFindHits, buildPreviewVisibleDocumentFindHits, findSnippetOf, findSourceMatches, findVisibleMatches, MAX_FIND_HITS, replaceMatches } from './FindReplaceEngine'
import {
  createPreviewSearchHighlightRehypePlugin, createPreviewSourceAnchorRehypePlugin, PREVIEW_MARKDOWN_REMARK_PLUGINS, type RehypeAstNode,
} from './PreviewMarkdown'

describe('buildPreviewVisibleTextProjection', () => {
  it('drops a link target while keeping its label', () => {
    const source = 'See the [anchor](#anchor) below.'
    const { visibleText } = buildPreviewVisibleTextProjection(source)
    expect(visibleText.trim()).toBe('See the anchor below.')
  })

  it('maps a visible offset back onto the matching source offset', () => {
    const source = 'See the [anchor](#anchor) below.'
    const projection = buildPreviewVisibleTextProjection(source)
    const visibleIndex = projection.visibleText.indexOf('anchor')
    const sourceIndex = mapVisibleOffsetToSourceOffset(projection, visibleIndex)
    expect(source.slice(sourceIndex, sourceIndex + 6)).toBe('anchor')
    // The label, not the target -- the target starts two characters later.
    expect(sourceIndex).toBe(source.indexOf('[anchor]') + 1)
  })

  it('keeps emphasis/heading/code content and drops their syntax', () => {
    const source = '# Heading\n\nSome **bold** and `code` text.\n'
    const { visibleText } = buildPreviewVisibleTextProjection(source)
    expect(visibleText).toContain('Heading')
    expect(visibleText).toContain('bold')
    expect(visibleText).toContain('code')
    expect(visibleText).not.toContain('**')
    expect(visibleText).not.toContain('#')
    expect(visibleText).not.toContain('`')
  })

  it('separates blocks so a query cannot match across two of them', () => {
    const source = 'alpha\n\nbeta\n'
    const { visibleText } = buildPreviewVisibleTextProjection(source)
    expect(visibleText.includes('alpha beta')).toBe(false)
    expect(visibleText.split('\n').filter(Boolean)).toEqual(['alpha', 'beta'])
  })

  it('omits image URLs, which render as an attribute rather than as text', () => {
    const source = 'Look: ![alt](https://example.com/anchor.png)\n'
    const { visibleText } = buildPreviewVisibleTextProjection(source)
    expect(visibleText).not.toContain('anchor')
  })
})

describe('raw HTML', () => {
  const render = (source: string) => renderToStaticMarkup(createElement(ReactMarkdown, {
    remarkPlugins: PREVIEW_MARKDOWN_REMARK_PLUGINS,
    rehypePlugins: [createPreviewSourceAnchorRehypePlugin(0)],
    children: source,
  }))
  const shownText = (markup: string) => markup.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')

  it.each([
    'a Vec<T> and <b>bold</b> end',
    '<div>\nhello\n</div>',
    'x\n\n<!-- a comment -->\n\ny',
    '- <i>one</i>\n- two',
    '> <p>\n> quoted',
  ])('is searchable exactly as the Reader shows it: %j', (source) => {
    const words = (text: string) => text.split(/\s+/).filter(Boolean)
    expect(words(buildPreviewVisibleTextProjection(source).visibleText)).toEqual(words(shownText(render(source))))
  })

  it('gives an HTML block a source line', () => {
    expect(render('x\n\n<div>\nhello\n</div>')).toContain('<p data-source-line="2" data-source-line-start="2" data-source-line-end="4">&lt;div&gt;')
  })

  it('maps a hit inside a tag back onto the source', () => {
    const source = 'some *text* and Vec<String> here'
    const projection = buildPreviewVisibleTextProjection(source)
    const sourceIndex = mapVisibleOffsetToSourceOffset(projection, projection.visibleText.indexOf('String'))
    expect(source.slice(sourceIndex, sourceIndex + 6)).toBe('String')
  })
})

describe('createPreviewSearchHighlightRehypePlugin', () => {
  it('highlights every match in a dense text node, so every listed hit has a span to mark', () => {
    const tree: RehypeAstNode = { type: 'root', children: [{ type: 'text', value: 'a '.repeat(300) }] }

    createPreviewSearchHighlightRehypePlugin(' ', { caseSensitive: false, wholeWord: false })()(tree)

    const spans = (tree.children ?? []).filter((node) => node.type === 'element')
    expect(spans).toHaveLength(300)
  })

  it('stops at the hit list bound rather than dropping the whole node', () => {
    const tree: RehypeAstNode = { type: 'root', children: [{ type: 'text', value: 'a'.repeat(MAX_FIND_HITS + 5) }] }

    createPreviewSearchHighlightRehypePlugin('a', { caseSensitive: false, wholeWord: false })()(tree)

    const spans = (tree.children ?? []).filter((node) => node.type === 'element')
    expect(spans).toHaveLength(MAX_FIND_HITS)
    expect(tree.children?.at(-1)).toEqual({ type: 'text', value: 'a'.repeat(5) })
  })
})


describe('buildPreviewVisibleDocumentFindHits', () => {
  it('reports one hit where the source has two, for a self-referential anchor link', () => {
    const source = 'See the [anchor](#anchor) below.\n'
    expect(buildDocumentFindHits(source, 'anchor', { caseSensitive: false, wholeWord: false })).toHaveLength(2)

    const previewHits = buildPreviewVisibleDocumentFindHits(source, 'anchor', { caseSensitive: false, wholeWord: false })
    expect(previewHits).toHaveLength(1)
    expect(source.slice(previewHits[0].index, previewHits[0].index + previewHits[0].matchLength)).toBe('anchor')
  })

  it('keeps ordering and source addressability across several blocks', () => {
    const source = [
      '# The anchor chapter',
      '',
      'First [anchor](#anchor) paragraph.',
      '',
      'Second anchor paragraph.',
      '',
    ].join('\n')

    const previewHits = buildPreviewVisibleDocumentFindHits(source, 'anchor', { caseSensitive: false, wholeWord: false })
    // Heading, link label, plain word -- not the link target, not twice.
    expect(previewHits).toHaveLength(3)
    previewHits.forEach((hit) => {
      expect(source.slice(hit.index, hit.index + hit.matchLength)).toBe('anchor')
    })
    const indices = previewHits.map((hit) => hit.index)
    expect([...indices].sort((left, right) => left - right)).toEqual(indices)
    const visibleIndices = previewHits.map((hit) => hit.visibleIndex ?? -1)
    expect([...visibleIndices].sort((left, right) => left - right)).toEqual(visibleIndices)
  })

  it('builds snippets out of rendered text, without markdown syntax', () => {
    const source = 'The **quick** [anchor](#anchor) jumped.\n'
    const [hit] = buildPreviewVisibleDocumentFindHits(source, 'anchor', { caseSensitive: false, wholeWord: false })
    const snippet = findSnippetOf(source, hit)
    expect(`${snippet.snippetBefore}${snippet.snippetMatch}${snippet.snippetAfter}`.trim()).toBe('The quick anchor jumped.')
  })

  it('respects case sensitivity', () => {
    const source = 'Anchor and [anchor](#anchor).\n'
    expect(buildPreviewVisibleDocumentFindHits(source, 'anchor', { caseSensitive: true, wholeWord: false })).toHaveLength(1)
    expect(buildPreviewVisibleDocumentFindHits(source, 'anchor', { caseSensitive: false, wholeWord: false })).toHaveLength(2)
  })

  it('returns nothing for an empty query without parsing the document', () => {
    expect(buildPreviewVisibleDocumentFindHits('# anything', '   ', { caseSensitive: false, wholeWord: false })).toEqual([])
  })
})

describe('a projection assembled from the block split\'s own windows', () => {
  /**
   * The whole point of deriving the projection from the split's pass is that
   * it produces the SAME projection. A window boundary that dropped a block
   * separator, or shifted a source offset by the wrong amount, would give
   * find hits that land on the wrong text -- silently, since nothing else
   * reads these coordinates.
   *
   * Driven at tiny chunk sizes so even small corpora cross many boundaries,
   * exactly as the range-tiling test does.
   */
  function expectChunkedMatchesWhole(markdown: string, label: string) {
    // The one documented exception. A document with reference definitions is
    // NOT assembled from windows -- the worker parses it whole -- so the
    // property to hold here is that the detector says so, not that the
    // chunked assembly happens to agree (it does not, and cannot).
    if (projectionNeedsWholeDocumentParse(markdown)) {
      throw new Error(`${label}: use expectNeedsWholeDocumentParse for a document with definitions`)
    }
    const whole = buildPreviewVisibleTextProjection(markdown)
    for (const firstChunkLines of [1, 3, 7, 64]) {
      const accumulator = createPreviewVisibleTextAccumulator()
      for (const chunk of splitPreviewBlockRangesProgressively(markdown, firstChunkLines)) {
        appendProjectionNodes(accumulator, chunk.nodes, chunk.sourceOffset)
      }
      const chunked = finishPreviewVisibleTextProjection(accumulator)
      expect(chunked.visibleText, `${label} text @ ${firstChunkLines}`).toBe(whole.visibleText)
      expect(chunked.segments, `${label} segments @ ${firstChunkLines}`).toEqual(whole.segments)
    }
  }

  it('matches on ordinary prose and headings', () => {
    expectChunkedMatchesWhole('', 'empty')
    expectChunkedMatchesWhole('just one paragraph', 'single block')
    expectChunkedMatchesWhole('# Title\n\nBody text.\n\n## Next\n\nMore body.\n\n', 'headings')
  })

  it('matches where the source offsets are what a shift could get wrong', () => {
    // Every block after the first has a non-zero document offset, and the
    // later ones are large -- an off-by-one shift shows as a diff here rather
    // than as a hit landing one character out in the real app.
    let markdown = ''
    for (let i = 0; i < 30; i += 1) markdown += `## Heading ${i}\n\nParagraph ${i} with several words in it.\n\n`
    expectChunkedMatchesWhole(markdown, 'many offset blocks')
  })

  it('matches across the constructs that make chunk boundaries hard', () => {
    const body = Array.from({ length: 40 }, (_, i) => `line ${i} inside`).join('\n')
    expectChunkedMatchesWhole(`Intro.\n\n\`\`\`js\n${body}\n\`\`\`\n\nAfter.\n`, 'long fence')
    expectChunkedMatchesWhole(`Intro.\n\n\`\`\`js\n${body}\n`, 'unclosed fence')
    expectChunkedMatchesWhole('A paragraph\n===\n\nAnother\n---\n\nEnd.\n', 'setext')
    expectChunkedMatchesWhole('> quoted\n> continued\nlazy tail\n\nOut.\n', 'lazy blockquote')
    expectChunkedMatchesWhole('- a\n- b\n\nText **bold** and `code` and [link](#x).\n\n', 'inline runs')
    // Definitions are the exception, asserted as such below.
  })

  it('refuses to assemble a document whose references resolve document-wide', () => {
    // `[ref]` is the word "ref" when the definition exists and the literal
    // text "[ref]" when it does not, so a window parsed before reaching the
    // definition projects text the reader never sees. Caught by this suite,
    // not by reasoning: the projection was believed to have no document-wide
    // dependency at all.
    const withDefinition = 'See [ref] and [^fn].\n\nBody.\n\n[ref]: https://example.com\n\n[^fn]: A note.\n'
    expect(projectionNeedsWholeDocumentParse(withDefinition)).toBe(true)
    expect(buildPreviewVisibleTextProjection(withDefinition).visibleText).toContain('See ref and')

    expect(projectionNeedsWholeDocumentParse('Plain text with [an inline link](#x).\n')).toBe(false)
    expect(projectionNeedsWholeDocumentParse('# Heading\n\nBody.\n')).toBe(false)
    // Conservative on purpose: a definition-shaped line inside a fence is not
    // a definition, and costing a whole parse for it is the safe direction.
    expect(projectionNeedsWholeDocumentParse('```\n[ref]: not really\n```\n')).toBe(true)
  })

  it('matches on a randomized mixed corpus', () => {
    let seed = 20260913
    const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
    const out: string[] = []
    for (let i = 0; i < 60; i += 1) {
      const roll = rng()
      if (roll < 0.3) out.push(`Paragraph ${i} with filler words.`)
      else if (roll < 0.45) out.push(`## Heading ${i}`)
      else if (roll < 0.6) out.push('- item a\n- item b')
      else if (roll < 0.72) out.push(`\`\`\`js\nconst x = ${i}\n\`\`\``)
      else if (roll < 0.8) out.push(`> quoted ${i}\n> more`)
      else if (roll < 0.88) out.push(`Setext ${i}\n===`)
      // No reference definitions in this corpus: they are the documented
      // exception and have their own case.
      else out.push(`| a | b |\n| - | - |\n| ${i} | ${i + 1} |`)
    }
    expectChunkedMatchesWhole(`${out.join('\n\n')}\n`, 'mixed corpus')
  })
})

describe('Replace all', () => {
  const matching = { caseSensitive: false, wholeWord: false }
  const source = 'See [anchor](https://example.com/anchor) and `anchor`, an an**chor**.\n\n![anchor](anchor.png)\n\nAnchor'

  it('takes only what the Reader shows, and leaves addresses, alt texts and words that formatting divides', () => {
    expect(replaceMatches(source, findVisibleMatches(source, 'anchor', matching), 'buoy', true)?.text)
      .toBe('See [buoy](https://example.com/anchor) and `buoy`, an an**chor**.\n\n![anchor](anchor.png)\n\nBuoy')
  })

  it('finds its place in the Markdown behind escapes, in fenced code and in quoted lines', () => {
    const text = '\\*note\\* buy a cat\n\n> a cat\n> and a cat\n\n```cat\na cat\n```'
    expect(replaceMatches(text, findVisibleMatches(text, 'a cat', matching), 'dogs', false)?.text)
      .toBe('\\*note\\* buy dogs\n\n> dogs\n> and dogs\n\n```cat\ndogs\n```')
    for (const hit of buildPreviewVisibleDocumentFindHits(text, 'a cat', matching)) {
      expect(text.slice(hit.index, hit.index + hit.matchLength)).toBe('a cat')
    }
  })

  /** What the Reader shows after Replace all, and what it showed before with the words exchanged. */
  const shownAfter = (text: string, needle: string, replacement: string) => {
    const matches = findVisibleMatches(text, needle, { caseSensitive: true, wholeWord: false })
    const shown = buildPreviewVisibleTextProjection(text).visibleText
    return {
      count: matches.length,
      expected: shown.split(needle).join(replacement),
      result: buildPreviewVisibleTextProjection(replaceMatches(text, matches, replacement, false)?.text ?? text).visibleText,
    }
  }

  it.each([
    ['a fence\'s language', '```js\n// js helpers\n```', 'js', 'ts'],
    ['a fence\'s language, unquoted elsewhere', '> ```bash\n> # bash script\n> echo bash\n> ```', 'bash', 'zsh'],
    ['a fence\'s own characters', '~~~\n~ a ~\n~~~', '~', '-'],
    ['a fence in a list', '- a\n\n  ```js\n  const js = 1\n  ```', 'js', 'ts'],
    ['indented code', 'x\n\n    a  b\n      c  d\n\ny', '  ', '_'],
    ['an entity', 'R&amp;a b and Q&amp;a and a banana', 'a', 'X'],
    ['the character an entity stands for', 'Fish &amp; chips & lamp &#38; oil', '&', 'and'],
    ['angle brackets', '&lt;lt&gt; lt', 'lt', 'gt'],
    ['an entity of an entity', '&amp;amp; amp', 'amp', 'X'],
    ['a name that is no entity', '&foo; foo', 'foo', 'bar'],
    ['an escape', '5 \\* 3 and \\\\* x', '*', 'x'],
    ['a code span\'s backticks', 'say `` a`b `` now', '`', "'"],
    ['a code span over two lines', '> one `a b\n> c a` two', 'a', 'z'],
    ['a quote\'s marks', '> a > b\n> c > d', '>', '<'],
    ['a list item over two lines', '- a  b\n  c  d\n  e  f', '  ', '_'],
    ['a web address with an entity in it', 'https://ab.cd/?a&amp;a=1 and a', 'a', 'X'],
    ['the end of such an address', 'www.ab.cd/?x=1&amp;y=foo foo <https://ab.cd/?x&amp;y=foo>', 'foo', 'bar'],
    ['a table\'s separator', '| a\\|b | `c\\|d` |\n| - | - |\n| x | y |', '|', '/'],
  ])('changes only what is shown: %s', (_what, text, needle, replacement) => {
    const { count, expected, result } = shownAfter(text, needle, replacement)
    expect(result).toBe(expected)
    expect(count).toBe(buildPreviewVisibleDocumentFindHits(text, needle, { caseSensitive: true, wholeWord: false }).length)
  })

  it('leaves the text of a link that is also what finds its address', () => {
    const text = 'ab [ab] [ab][] [**ab**] [ab][ref]\n\n[ab]: http://x.y\n[**ab**]: http://x.y\n[ref]: http://x.y'
    expect(replaceMatches(text, findVisibleMatches(text, 'ab', matching), 'X', false)?.text)
      .toBe('X [ab] [ab][] [**ab**] [X][ref]\n\n[ab]: http://x.y\n[**ab**]: http://x.y\n[ref]: http://x.y')
  })

  it('changes only what is shown, in notes made at random', () => {
    let seed = 20261224
    const pick = <T,>(of: readonly T[]): T => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return of[(seed >> 8) % of.length] }
    const words = ['cat', 'a cat', '&amp;', '&nbsp;cat', '\\*cat', '`cat`', '`` c`cat ``', '[cat](cat.md)', '**cat**', 'x > cat', '&copy;cat', 'concat', '\\\\cat', '&cat;', '<cat@cat.com>', 'https://cat.at/?cat&amp;cat=1', '<http://cat.at/&amp;cat>']
    const line = () => Array.from({ length: 5 }, () => pick(words)).join(' ')
    const blocks = [
      () => line(), () => `${line()}\n${line()}`, () => `> ${line()}\n> ${line()}\n${line()}`, () => `- ${line()}\n  ${line()}\n  - ${line()}`,
      () => `\`\`\`cat\n${line()}\n  ${line()}\n\`\`\``, () => `> - ~~~cat\n>   ${line()}\n>\n>    cat\n>   ~~~`, () => `    ${line()}\n\n      ${line()}`,
      () => `## ${line()} ##`, () => `| cat | ${line()} |\n| - | - |\n| ${line()} | \`cat\\|cat\` |`,
    ]
    for (let note = 0; note < 300; note += 1) {
      const text = Array.from({ length: 4 }, () => pick(blocks)()).join('\n\n')
      const { expected, result, count } = shownAfter(text, 'cat', 'dog')
      expect(result, text).toBe(expected)
      expect(count, text).toBeGreaterThan(0)
    }
  })

  it('takes all of the Markdown in the edit view, and says where the first replacement stands', () => {
    const replaced = replaceMatches(source, findSourceMatches(source, 'anchor', matching), 'buoy', false)
    expect(replaced?.text).toBe('See [buoy](https://example.com/buoy) and `buoy`, an an**chor**.\n\n![buoy](buoy.png)\n\nbuoy')
    expect(replaced?.first).toEqual({ start: 5, end: 9 })
    expect(replaceMatches(source, [], 'buoy', false)).toBeNull()
  })
})
