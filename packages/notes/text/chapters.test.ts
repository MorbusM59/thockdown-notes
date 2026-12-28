import { describe, expect, it } from 'vitest'
import { chapterAt, lastLineOfText, listChapters } from './chapters'

const shape = (text: string) => listChapters(text).map(({ label, line, sections }) => [label, line, sections.map((section) => section.label)])

describe('listChapters', () => {
  it('takes the headings under a single title, and the deeper ones as their sections', () => {
    expect(shape('# Book\n\n## One\n### A\n### B\n## Two\n')).toEqual([['Book', 0, []], ['One', 2, ['A', 'B']], ['Two', 5, []]])
  })
  it('takes a # for every chapter', () => {
    expect(shape('# One\n## A\n# Two\n## B\n')).toEqual([['One', 0, ['A']], ['Two', 2, ['B']]])
  })
  it('begins where the text does', () => {
    expect(shape('\n\nA foreword.\n\n## One\n\n## Two')).toEqual([[null, 2, []], ['One', 4, []], ['Two', 6, []]])
  })
  it('keeps a lesser heading that stands before the first chapter', () => {
    expect(shape('### Note\n## One\n## Two')).toEqual([['Note', 0, []], ['One', 1, []], ['Two', 2, []]])
    expect(shape('Text\n### Note\n## One\n## Two')).toEqual([[null, 0, ['Note']], ['One', 2, []], ['Two', 3, []]])
  })
  it('lets every heading stand for itself where no level repeats', () => {
    expect(shape('# Title\n\n## Only')).toEqual([['Title', 0, []], ['Only', 2, []]])
  })
  it('is the one beginning of a text without headings, and nothing of an empty one', () => {
    expect(shape('\nJust text.')).toEqual([[null, 1, []]])
    expect(shape(' \n')).toEqual([])
  })
  it('passes over code', () => {
    expect(shape('# One\n```\n# not\n```\n# Two')).toEqual([['One', 0, []], ['Two', 4, []]])
  })
})

it('chapterAt finds the chapter a line is in', () => {
  const chapters = listChapters('# One\n\ntext\n# Two\n')
  expect([0, 2, 3, 99].map((line) => chapterAt(chapters, line))).toEqual([0, 0, 1, 1])
})

it('lastLineOfText passes over the blank lines at the end', () => {
  expect([lastLineOfText('a\nb\n\n'), lastLineOfText('')]).toEqual([1, 0])
})
