import { describe, expect, it } from 'vitest'
import { imageUsesIn } from '@thockdown/notes/images/images'

describe('imageUsesIn', () => {
  it('lists images in order with their headings, skipping code', () => {
    const text = [
      '![lead](&1)',
      '## Cats',
      'text ![tom](&2 "left 10em") and `![no](&9)`',
      '### Tabby',
      '![again](&1)',
      '```',
      '## Not a heading ![x](&8)',
      '```',
      '## Dogs ##',
      '![rex](<&3>) ![web](https://e.com/a.png) ![file](<C:/my pics/a.png>) ![]()',
    ].join('\n')
    expect(imageUsesIn(text).map((use) => [use.id, use.src, use.alt, use.section, use.subsection])).toEqual([
      ['&1', '&1', 'lead', null, null],
      ['&2', '&2', 'tom', 'Cats', null],
      ['&1', '&1', 'again', 'Cats', 'Tabby'],
      ['&3', '&3', 'rex', 'Dogs', null],
      [null, 'https://e.com/a.png', 'web', 'Dogs', null],
      [null, 'C:/my pics/a.png', 'file', 'Dogs', null],
    ])
    expect(text.slice(imageUsesIn(text)[1].from).startsWith('![tom]')).toBe(true)
  })
  it('finds the real end of a destination with parentheses or a title holding one', () => {
    const text = 'a ![w](https://e.org/Foo_(bar).png)![t](&1 "x)y") c'
    const uses = imageUsesIn(text)
    expect(uses.map((use) => [use.src, text.slice(use.from, use.to)])).toEqual([
      ['https://e.org/Foo_(bar).png', '![w](https://e.org/Foo_(bar).png)'],
      ['&1', '![t](&1 "x)y")'],
    ])
  })
})
