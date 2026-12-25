import { afterEach, describe, expect, it, vi } from 'vitest'
import { readStored, writeStored } from './storedText'

describe('stored texts', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('writes a text only when it differs from the one there', () => {
    const texts = new Map([['kept', 'a'], ['migrated', 'old']])
    const setItem = vi.fn((key: string, text: string) => { texts.set(key, text) })
    vi.stubGlobal('localStorage', { getItem: (key: string) => texts.get(key) ?? null, setItem })
    readStored('kept')
    readStored('migrated')
    readStored('missing')
    writeStored('kept', 'a')
    expect(setItem).not.toHaveBeenCalled()
    writeStored('migrated', 'new')
    writeStored('missing', 'first')
    writeStored('missing', 'first')
    writeStored('kept', 'b')
    writeStored('kept', 'a')
    expect(setItem.mock.calls).toEqual([['migrated', 'new'], ['missing', 'first'], ['kept', 'b'], ['kept', 'a']])
  })
})
