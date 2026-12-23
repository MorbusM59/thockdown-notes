import { describe, expect, it } from 'vitest'
import { httpByteRange } from './httpByteRange'

describe('httpByteRange', () => {
  it.each([
    ['bytes=0-', 100, { start: 0, end: 99 }],
    ['bytes=10-19', 100, { start: 10, end: 19 }],
    ['bytes=90-500', 100, { start: 90, end: 99 }],
    ['bytes=-30', 100, { start: 70, end: 99 }],
    ['bytes=-500', 100, { start: 0, end: 99 }],
    ['bytes=100-', 100, 'unsatisfiable'],
    ['bytes=0-', 0, 'unsatisfiable'],
    ['bytes=-0', 100, 'unsatisfiable'],
    ['bytes=-', 100, null],
    ['bytes=20-10', 100, null],
    ['bytes=0-1,5-6', 100, null],
    [null, 100, null],
  ] as const)('%s of %i bytes', (header, size, expected) => {
    expect(httpByteRange(header, size)).toEqual(expected)
  })
})
