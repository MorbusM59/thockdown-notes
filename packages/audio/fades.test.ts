// verify: reads-repository
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FADE_INSTANT_SEC, FADE_LONG_SEC, FADE_NONE_SEC, FADE_SHORT_SEC, TIMER_SHORT_MAX_SEC, timerEndFadeSec } from './fades'

const JAVA = new URL('../../apps/soundscapes/android/app/src/main/java/com/thockdown/soundscapes/Fades.java', import.meta.url)

describe('the named fades', () => {
  it('are the same numbers on the Android side', () => {
    const java = readFileSync(JAVA, 'utf8')
    const read = (name: string) => Number(new RegExp(`${name}\\s*=\\s*([0-9.]+)`).exec(java)?.[1])
    expect(read('NONE_SEC')).toBe(FADE_NONE_SEC)
    expect(read('INSTANT_SEC')).toBe(FADE_INSTANT_SEC)
    expect(read('SHORT_SEC')).toBe(FADE_SHORT_SEC)
    expect(read('LONG_SEC')).toBe(FADE_LONG_SEC)
  })

  it('end a timer of ten minutes or less instantly, a longer one over the long fade', () => {
    expect(timerEndFadeSec(TIMER_SHORT_MAX_SEC)).toBe(FADE_INSTANT_SEC)
    expect(timerEndFadeSec(TIMER_SHORT_MAX_SEC + 1)).toBe(FADE_LONG_SEC)
  })
})
