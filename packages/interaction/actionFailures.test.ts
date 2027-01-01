import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearHealthLog, readHealthLog } from '@thockdown/audio/healthLog'
import { dismissActionFailure, readActionFailure, reportActionFailure, subscribeActionFailure } from './actionFailures'

describe('an action that failed', () => {
  afterEach(() => { dismissActionFailure(); clearHealthLog() })

  it('is told in the reader\'s words, and logged with the error as it came', () => {
    reportActionFailure('PDF not exported', new Error("ENOSPC: no space left on device, write"))
    expect(readActionFailure()).toBe('PDF not exported: the disk is full')
    expect(readHealthLog().at(-1)).toMatchObject({ component: 'app', message: 'PDF not exported: Error: ENOSPC: no space left on device, write' })
  })

  it('names no cause it does not know, and takes one it is given', () => {
    reportActionFailure('PDF not exported', 'printing failed')
    expect(readActionFailure()).toBe('PDF not exported')
    reportActionFailure('a.png not stored', { reason: 'larger than 20 MB' })
    expect(readActionFailure()).toBe('a.png not stored: larger than 20 MB')
  })

  it('shortens a long file name in the notice, never in the log, and keeps the reason', () => {
    const name = `${'holiday-'.repeat(12)}0042.png`
    reportActionFailure('not stored', { reason: 'larger than 20 MB' }, name)
    expect(readActionFailure()).toBe('holiday-holiday…holiday-0042.png not stored: larger than 20 MB')
    expect(readHealthLog().at(-1)?.message).toBe(`${name} not stored: larger than 20 MB`)
  })

  it('is told again when it happens again after it was seen', () => {
    const told = vi.fn()
    const stop = subscribeActionFailure(told)
    reportActionFailure('PDF not exported', 'x')
    dismissActionFailure()
    reportActionFailure('PDF not exported', 'x')
    stop()
    expect(told).toHaveBeenCalledTimes(3)
  })
})
