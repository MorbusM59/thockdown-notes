import { describe, expect, it } from 'vitest'
import { noteSearchOf } from './noteSearch'

const NOTE = {
  title: 'Summary', fileName: 'example.md', tags: ['ProjectAlpha'],
  readLowerCaseText: () => 'this note contains the secret phrase in the body.',
}
const finds = (query: string) => noteSearchOf(query)?.(NOTE)

describe('noteSearchOf', () => {
  it('is no search at all for a query of nothing but spaces', () => {
    expect(noteSearchOf('   ')).toBeNull()
  })

  it('looks in the title, the file name, the tags and the text, whatever the case', () => {
    expect(['SUMMARY', 'example', 'alpha', ' Secret Phrase '].map(finds)).toEqual([true, true, true, true])
    expect(finds('elsewhere')).toBe(false)
  })

  it('looks at tags alone when the query starts with #', () => {
    expect(finds('#project')).toBe(true)
    expect(finds('#summary')).toBe(false)
    expect(finds('#')).toBe(true)
  })

  it('reads the text only when nothing shorter matches', () => {
    let reads = 0
    const note = { ...NOTE, readLowerCaseText: () => { reads += 1; return '' } }
    noteSearchOf('summary')?.(note)
    expect(reads).toBe(0)
  })
})
