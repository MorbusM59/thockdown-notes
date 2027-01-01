import { describe, expect, it } from 'vitest'
import { modifiedDateInfo } from './modifiedDate'

const now = new Date(2027, 2, 10, 12, 30).getTime()
const said = (...at: [number, number, number, number, number]) => modifiedDateInfo(new Date(...at).getTime(), now)

describe('when a note was last edited', () => {
  it('is a time today, then how long ago, then a year', () => {
    expect(said(2027, 2, 10, 9, 5)).toEqual({ kind: 'time', text: '09:05' })
    expect(said(2027, 2, 9, 23, 30)).toEqual({ kind: 'relative', text: '13h' })
    expect(said(2027, 2, 8, 12, 30)).toEqual({ kind: 'relative', text: '48h' })
    expect(said(2027, 2, 7, 12, 30)).toEqual({ kind: 'relative', text: '3d' })
    expect(said(2026, 11, 20, 12, 30)).toEqual({ kind: 'relative', text: '2m' })
    expect(said(2026, 6, 1, 12, 30)).toEqual({ kind: 'year', text: '2026' })
  })
})
