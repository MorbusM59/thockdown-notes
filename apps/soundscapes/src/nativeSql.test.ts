import { describe, expect, it } from 'vitest'
import { answerOf, messageOf } from './nativeSql'

describe('nativeSql', () => {
  it('sends texts as they are, behind a line that says how long each is', () => {
    const message = messageOf(7, [{ sql: 'A' }, { sql: 'B ?', values: ['zwei\nZeilen 🎉', null, 1.5, new Uint8Array([0, 255])] }])
    const end = message.indexOf('\n')
    expect(JSON.parse(message.slice(0, end))).toEqual([7, [['A', []], ['B ?', [{ text: 14 }, null, 1.5, { blob: 4 }]]]])
    expect(message.slice(end + 1)).toBe('zwei\nZeilen 🎉AP8=')
  })

  it('reads every kind of value, and throws a failure', () => {
    const text = [...new TextEncoder().encode('漢🎉')]
    const half = [...new Uint8Array(new Float64Array([0.5]).buffer)].reverse()
    const bytes = [1, 0, 0, 0, 2, 0, 0, 0, 1, 97, 0, 0, 0, 1, 98, 1, 2, 0, 0, 0, text.length, ...text, 1, ...half, 1, 0, 3, 0, 0, 0, 1, 9, 0]
    expect(answerOf(new Uint8Array(bytes).buffer)).toEqual({ columns: ['a', 'b'], rows: [['漢🎉', 0.5], [null, new Uint8Array([9])]] })
    expect(() => answerOf(new Uint8Array([0, 110, 111]).buffer)).toThrow('no')
  })
})
