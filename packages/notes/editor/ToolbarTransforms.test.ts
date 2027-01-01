import { describe, expect, it } from 'vitest'
import type { EditorSelectionState, EditorTransformResult } from './EditorContract'
import {
  applyHeadingLevel,
  insertHorizontalRule,
  toggleBlockquoteLines,
  toggleCodeBlock,
  toggleInlineCode,
  toggleLineHeading,
  toggleList,
  toggleTextDecoration,
  toggleWrappedMarker,
} from './ToolbarTransforms'

/**
 * A case is written as the reader sees it: `|` is the caret, or two of them
 * the ends of the selection.
 */
function apply(marked: string, transform: (text: string, selection: EditorSelectionState) => EditorTransformResult): string {
  const anchor = marked.indexOf('|')
  const focus = marked.indexOf('|', anchor + 1) - 1
  const [from, to] = focus < 0 ? [anchor, anchor] : [anchor, focus]
  const { text, selection, edit } = transform(marked.replaceAll('|', ''), { anchor: from, focus: to, start: from, end: to, isCollapsed: from === to })
  expect(edit.from).toBeLessThanOrEqual(edit.to)
  return selection.isCollapsed
    ? `${text.slice(0, selection.focus)}|${text.slice(selection.focus)}`
    : `${text.slice(0, selection.start)}|${text.slice(selection.start, selection.end)}|${text.slice(selection.end)}`
}

describe('bold, italic and strikethrough', () => {
  const toggle = (format: 'bold' | 'italic' | 'strikethrough') => (marked: string) => apply(marked, (text, selection) => toggleTextDecoration(text, selection, format))

  it('takes the whole word the caret is in, in any script', () => {
    expect(toggle('bold')('ein grö|ßeres Haus')).toBe('ein **|größeres|** Haus')
    expect(toggle('bold')('слово|')).toBe('**|слово|**')
    expect(toggle('italic')('a | b')).toBe('a *|* b')
  })

  it('takes the marks away again', () => {
    expect(toggle('bold')('ein **grö|ßeres** Haus')).toBe('ein |größeres| Haus')
    expect(toggle('strikethrough')('~~|a b|~~')).toBe('|a b|')
  })

  it('unmarks a longer passage from inside it', () => {
    expect(toggle('bold')('**foo b|ar baz**')).toBe('foo |bar| baz')
    expect(toggle('italic')('**x** *foo b|ar*')).toBe('**x** foo |bar|')
    expect(toggle('bold')('***foo b|ar***')).toBe('*foo |bar|*')
  })

  it('unmarks inside a list item, whose text is indented', () => {
    expect(toggle('bold')('1. one\n\n    - **foo b|ar**')).toBe('1. one\n\n    - foo |bar|')
    expect(toggle('bold')('- a\n\n    **foo b|ar** baz')).toBe('- a\n\n    foo |bar| baz')
    expect(toggle('bold')('- a\n\n\tx\n\t**foo\n  b|ar** baz')).toBe('- a\n\n\tx\n\tfoo\n  |bar| baz')
  })

  it('marks inside another format', () => {
    expect(toggle('italic')('**foo b|ar**')).toBe('**foo *|bar|***')
  })

  it('unmarks underscores, and a passage over two lines', () => {
    expect(toggle('bold')('__foo b|ar__')).toBe('foo |bar|')
    expect(toggle('italic')('a *b\nc |d|*')).toBe('a b\nc |d|')
  })

  it('takes no mark that is not the passage\'s', () => {
    expect(toggle('italic')('* buy mi|lk and *bread* today')).toBe('* buy *|milk|* and *bread* today')
    expect(toggle('italic')('my_var is *big* and wo|rd is *small*')).toBe('my_var is *big* and *|word|* is *small*')
    expect(toggle('italic')('2 * 3 is s|ix and 4 * 5 is twenty')).toBe('2 * 3 is *|six|* and 4 * 5 is twenty')
    expect(toggle('italic')('*see `a*b` fo|r it*')).toBe('see `a*b` |for| it')
    expect(toggle('bold')('**use `2 ** 3` wh|en needed**')).toBe('use `2 ** 3` |when| needed')
    expect(toggle('bold')('**a** b|c **d**')).toBe('**a** **|bc|** **d**')
    expect(toggle('bold')('```\n**a b|c**\n```')).toBe('```\n**a **|bc|****\n```')
  })

  it('unmarks a passage that begins or ends with an address', () => {
    expect(toggle('bold')('**a@b.co fo|r c@d.co**')).toBe('a@b.co |for| c@d.co')
    expect(toggle('strikethrough')('~a@b.co fo|o~')).toBe('a@b.co |foo|')
  })

  it('takes marks that hold nothing away again', () => {
    expect(toggle('bold')('a | b')).toBe('a **|** b')
    expect(toggle('bold')('a **|** b')).toBe('a | b')
    expect(toggle('italic')('a **|** b')).toBe('a ***|*** b')
    expect(toggle('bold')('a ***|*** b')).toBe('a *|* b')
    expect(toggle('bold')('a **| b |** c')).toBe('a | b | c')
  })

  it('costs no more on a long line', () => {
    const line = `${'漢'.repeat(100_000)} wo|rd`
    const startedAt = performance.now()
    expect(toggle('bold')(line).endsWith(' **|word|**')).toBe(true)
    expect(performance.now() - startedAt).toBeLessThan(1000)
  })
})

describe('headings', () => {
  const toggle = (marked: string, fallback = 1) => apply(marked, (text, selection) => toggleLineHeading(text, selection, fallback))

  it('takes the level of the last heading above, or the fallback', () => {
    expect(toggle('## a\n\ntext\nfo|o')).toBe('## a\n\ntext\n## fo|o')
    expect(toggle('fo|o', 3)).toBe('### fo|o')
    expect(toggle('### a\nb|')).toBe('### a\n### b|')
  })

  it('reads a tag, or hashes alone, for what they are', () => {
    expect(toggle('#tag\nfo|o', 2)).toBe('#tag\n## fo|o')
    expect(toggle('##\nfo|o')).toBe('##\n## fo|o')
    expect(toggle('#t|ag')).toBe('# #t|ag')
  })

  it('toggles back', () => {
    expect(toggle('## fo|o')).toBe('fo|o')
    expect(toggle('> ## fo|o')).toBe('> fo|o')
  })

  it('leaves no indentation in front, which would make it code', () => {
    expect(toggle('    fo|o')).toBe('# fo|o')
    expect(toggle('\tfoo|', 2)).toBe('## foo|')
    expect(toggle('>     fo|o')).toBe('> # fo|o')
  })

  it('works on an empty first line', () => {
    expect(toggle('|\nfoo')).toBe('# |\nfoo')
  })

  it('sets a level for every selected line', () => {
    const level = (marked: string) => apply(marked, (text, selection) => applyHeadingLevel(text, selection, 2))
    expect(level('# f|oo\nb|ar')).toBe('## f|oo\n## b|ar')
    expect(level('## fo|o')).toBe('fo|o')
    expect(level('|')).toBe('## |')
  })
})

describe('lists', () => {
  const list = (kind: 'bulleted' | 'numbered' | 'checklist') => (marked: string) => apply(marked, (text, selection) => toggleList(text, selection, kind))

  it('numbers the lines with text', () => {
    expect(list('numbered')('|a\n\n- b\nc|')).toBe('|1. a\n\n2. b\n3. c|')
    expect(list('numbered')('1. |a\n2. b|')).toBe('|a\nb|')
  })

  it('turns one kind into another, its whole marker with it', () => {
    expect(list('bulleted')('- [x] fo|o')).toBe('- fo|o')
    expect(list('checklist')('1. fo|o')).toBe('- [ ] fo|o')
  })

  it('keeps the marks of items already checked', () => {
    expect(list('checklist')('|- [x] done\nplain|')).toBe('|- [x] done\n- [ ] plain|')
    expect(list('numbered')('- [x] fo|o')).toBe('1. [x] fo|o')
    expect(list('checklist')('1. [x] fo|o')).toBe('- [x] fo|o')
  })

  it('keeps indentation and quotes', () => {
    expect(list('bulleted')('> fo|o')).toBe('> - fo|o')
    expect(list('bulleted')('  - fo|o')).toBe('  fo|o')
  })

  it('starts on an empty line, but skips one between others', () => {
    expect(list('checklist')('a\n|')).toBe('a\n- [ ] |')
    expect(list('bulleted')('|a\n\nb|')).toBe('|- a\n\n- b|')
  })
})

it('quotes and unquotes lines', () => {
  expect(apply('fo|o', toggleBlockquoteLines)).toBe('> fo|o')
  expect(apply('|> a\n\n> b|', toggleBlockquoteLines)).toBe('|a\n\nb|')
})

it('wraps, with a placeholder where nothing is selected', () => {
  const link = (marked: string) => apply(marked, (text, selection) => toggleWrappedMarker(text, selection, '[', '](url)', 'link'))
  expect(link('a |b| c')).toBe('a [|b|](url) c')
  expect(link('a [|b|](url) c')).toBe('a |b| c')
  expect(link('|')).toBe('[|link|](url)')
})

describe('inline code', () => {
  it('goes around the selection, with a placeholder where there is none', () => {
    expect(apply('a |b| c', toggleInlineCode)).toBe('a `|b|` c')
    expect(apply('a | c', toggleInlineCode)).toBe('a `|code|` c')
  })

  it('comes off with the caret, or a part of it selected, inside', () => {
    expect(apply('a `sh|ort` b', toggleInlineCode)).toBe('a sh|ort b')
    expect(apply('a `|short|` b', toggleInlineCode)).toBe('a |short| b')
    expect(apply('a `s|hor|t` b', toggleInlineCode)).toBe('a s|hor|t b')
    expect(apply('- **x `sh|ort` y**', toggleInlineCode)).toBe('- **x sh|ort y**')
    expect(apply('a `|` b', toggleInlineCode)).toBe('a | b')
  })

  it('takes the spaces with it that belong to longer marks', () => {
    expect(apply('a `` `s|h` `` b', toggleInlineCode)).toBe('a `s|h` b')
  })

  it('takes no mark that is another\'s', () => {
    expect(apply('`a`|x|`b`', toggleInlineCode)).toBe('`a``|x|``b`')
  })
})

describe('a code block', () => {
  it('stands on lines of its own', () => {
    expect(apply('say |x = 1| here', toggleCodeBlock)).toBe('say \n```\n|x = 1|\n```\n here')
    expect(apply('a\n|', toggleCodeBlock)).toBe('a\n```\n|code|\n```')
  })

  it('holds code that has fences itself', () => {
    expect(apply('|```\na\n```|', toggleCodeBlock)).toBe('````\n|```\na\n```|\n````')
    expect(apply('````\n|```\na\n```|\n````', toggleCodeBlock)).toBe('|```\na\n```|')
  })

  it('is taken away again', () => {
    expect(apply('a\n```\n|x|\n```\nb', toggleCodeBlock)).toBe('a\n|x|\nb')
  })

  it('is taken away with the caret, or a part of it selected, inside', () => {
    expect(apply('a\n```js\nx\nlo|ng\n```\nb', toggleCodeBlock)).toBe('a\nx\nlo|ng\nb')
    expect(apply('```\nx\n|lo|ng\n```', toggleCodeBlock)).toBe('x\n|lo|ng')
    expect(apply('~~~\n```\na|\n~~~\nb', toggleCodeBlock)).toBe('```\na|\nb')
    expect(apply('```\na\n```\n\nb|\n\n```\nc\n```', toggleCodeBlock)).toBe('```\na\n```\n\nb\n```\n|code|\n```\n\n```\nc\n```')
  })

  it('is taken away from its fences, and when it was never closed', () => {
    expect(apply('```js|\nx\n```', toggleCodeBlock)).toBe('|x')
    expect(apply('a\n```\nx|', toggleCodeBlock)).toBe('a\nx|')
    expect(apply('```\n|', toggleCodeBlock)).toBe('|')
  })
})

describe('a horizontal rule', () => {
  it('leaves a blank line below text, which it would make a heading', () => {
    expect(apply('text|', insertHorizontalRule)).toBe('text\n\n---|')
    expect(apply('text\n|', insertHorizontalRule)).toBe('text\n\n---|')
    expect(apply('text\n\n|\nmore', insertHorizontalRule)).toBe('text\n\n---|\nmore')
    expect(apply('|', insertHorizontalRule)).toBe('---|')
    expect(apply('one| two', insertHorizontalRule)).toBe('one\n\n---\n| two')
  })
})
