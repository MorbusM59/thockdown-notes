import { describe, expect, it } from 'vitest'
import { keepFileText } from './keepFileText'
import { normalizeInternalText } from './TextPolicy'

const edit = (file: string, change: (shown: string) => string, ending = '\n') => {
  const edited = change(normalizeInternalText(file))
  const written = keepFileText(file, edited, ending)
  expect(normalizeInternalText(written)).toBe(edited)
  return written
}

describe('keepFileText', () => {
  it('leaves an unedited file as it is', () => {
    const file = '\t日本 one\r\ntwo 🎉\nthree\u2028end\r'
    expect(edit(file, (text) => text, '\r\n')).toBe(file)
  })
  it('changes only the edited line', () => {
    expect(edit('🎉 a\n\tb\n日本 c', (text) => text.replace('b', 'bb'))).toBe('🎉 a\n\tbb\n日本 c')
  })
  it('keeps every line between two edits', () => {
    expect(edit('one\n🎉 a\n🎉 a\nfour', (text) => text.replace('one', '1').replace('four', '4'))).toBe('1\n🎉 a\n🎉 a\n4')
  })
  it('keeps what stands beside an edit in its line', () => {
    expect(edit('🎉 Party 🎈 on', (text) => text.replace('Party', 'Parties'))).toBe('🎉 Parties 🎈 on')
    expect(edit('ab 🎉', (text) => `${text}!`)).toBe('ab 🎉!')
    expect(edit('cafe\u0301 🎉 x', (text) => text.replace('x', 'y'))).toBe('cafe\u0301 🎉 y')
  })
  it('keeps what stands between two edits of one line', () => {
    const both = (text: string) => text.replace('one', 'ONE').replace('two', 'TWO')
    expect(edit('one 🎉 two', both)).toBe('ONE 🎉 TWO')
    expect(edit('one 日本 two', both)).toBe('ONE 日本 TWO')
    expect(edit('one\ttwo', both)).toBe('ONE\tTWO')
    expect(edit('foo日本bar', (text) => text.replace('f', 'F').replace('r', 'R'))).toBe('Foo日本baR')
    expect(edit('one 🎉 mid 日本 two 🎈 end', (text) => both(text).replace('mid', 'middle').replace('end', 'END'))).toBe('ONE 🎉 middle 日本 TWO 🎈 END')
  })
  it('keeps what stands between two edits when lines are split or joined too', () => {
    expect(edit('one 🎉 mid 日本 two', (text) => text.replace('one', 'ONE\n').replace('two', 'TWO'))).toBe('ONE\n 🎉 mid 日本 TWO')
    expect(edit('one 🎉 x\n日本 two', (text) => text.replace('one', 'ONE').replace('\n', '').replace('two', 'TWO'))).toBe('ONE 🎉 x日本 TWO')
  })
  it('takes away what a text deleted between two edits held', () => {
    expect(edit('one 🎉 mid rest 日本 two', (text) => text.replace('one', 'ONE').replace('  mid', '').replace('two', 'TWO'))).toBe('ONE rest 日本 TWO')
  })
  it('keeps everything between the words of a line, whichever of them are changed', () => {
    const hidden = ['🎉', '日本', '\t', '🎈🎈']
    for (let changed = 1; changed < 64; changed += 1) {
      const line = (word: (index: number) => string) => Array.from({ length: 6 }, (_, index) => word(index)).join('|').replace(/\|/g, () => ` ${hidden[at++ % 4]} `)
      let at = 0
      const file = line((index) => `word${index}`)
      at = 0
      const wanted = line((index) => (changed & (1 << index) ? `New${index}x` : `word${index}`))
      expect(edit(file, () => normalizeInternalText(wanted))).toBe(wanted)
    }
  })
  it('takes away what a deleted text held', () => {
    expect(edit('a\n🎉 b\nc', (text) => text.replace(' b\n', ''))).toBe('a\nc')
    expect(edit('a\n🎉 b\nc', (text) => text.replace(' b', ''))).toBe('a\n\nc')
    expect(edit('one 🎉 two three', (text) => text.replace('  two', ''))).toBe('one three')
  })
  it('splits and joins lines', () => {
    expect(edit('🎉 one two\n日本 x', (text) => text.replace(' two', '\n two'))).toBe('🎉 one\n two\n日本 x')
    expect(edit('🎉 one\n日本 x', (text) => text.replace('\n', ''))).toBe('🎉 one日本 x')
  })
  it('gives new lines the ending of the file and keeps the others', () => {
    expect(edit('a\r\nb\nc\r\n', (text) => text.replace('b', 'b\nnew'), '\r\n')).toBe('a\r\nb\nnew\r\nc\r\n')
    expect(edit('a\r\nb', (text) => `${text}\nc`, '\r\n')).toBe('a\r\nb\r\nc')
  })
  it('reads back as edited, whatever the edit', () => {
    const pieces = ['a', 'b c', ' ', '\n', '\n', '🎉', '日本', '\t', '\r\n', '\r', 'e\u0301', '\u200d', '\u2028', 'x']
    let seed = 7
    const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * below) }
    const some = (length: number) => Array.from({ length }, () => pieces[random(pieces.length)]).join('')
    for (let round = 0; round < 3000; round += 1) {
      edit(some(random(30)), (text) => {
        let edited = text
        for (let index = random(4); index > 0; index -= 1) {
          const from = random(edited.length + 1)
          edited = edited.slice(0, from) + normalizeInternalText(some(random(4))) + edited.slice(from + random(6))
        }
        return normalizeInternalText(edited)
      })
    }
  })
  it('keeps the lines of a long note rewritten in many places', () => {
    const lines = Array.from({ length: 6000 }, (_, index) => `🎉 line ${index}`)
    const written = edit(lines.join('\n'), (text) => text.split('\n').map((line, index) => (index % 3 === 0 ? `new ${index}` : line)).join('\n')).split('\n')
    expect(written.filter((line) => line.startsWith('🎉'))).toHaveLength(4000)
  })
})
