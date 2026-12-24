import { describe, expect, it } from 'vitest'
import { FADE_LONG_SEC } from '@thockdown/audio/fades'
import { musicScheduleEvents, newEntry, scheduleEvents, type Schedule, type ScheduleEntry } from './schedule'
import { runAt, SECONDS_PER_WEEK } from './scheduleClock'

const HOUR = 60
function entry(id: string, start: number, stop: number, plays: { presetId?: string; setId?: number }): ScheduleEntry {
  return { ...newEntry(plays.presetId ?? null), id, start: start * HOUR, stop: stop * HOUR, setId: plays.setId ?? null, override: 'all' }
}
const at = (hour: number, seconds = 0) => ((hour * 3600 + seconds) + SECONDS_PER_WEEK) % SECONDS_PER_WEEK
function run(entries: ScheduleEntry[], second: number) {
  const schedule: Schedule = { enabled: true, entries }
  return runAt(scheduleEvents(schedule), musicScheduleEvents(schedule), second)
}

describe('runAt: the one entry the desktop hears (docs/soundkeeper-session.md, R2, R3)', () => {
  const both = entry('a', 8, 9, { presetId: 'rain', setId: 1 })
  const music = entry('b', 9, 10, { setId: 2 })
  const soundscape = entry('b', 9, 10, { presetId: 'wind' })

  it.each([['music only', music], ['soundscape only', soundscape]])('goes over to a following entry of %s from its lead on, never fading to silence first', (_name, next) => {
    for (let before = 1; before < FADE_LONG_SEC; before += 1) {
      expect(run([both, next], at(9, -before))).toEqual({ entryId: 'b', endsInSec: null })
    }
    expect(run([both, next], at(9, -FADE_LONG_SEC - 1))).toEqual({ entryId: 'a', endsInSec: null })
    expect(run([both, next], at(9))).toEqual({ entryId: 'b', endsInSec: null })
  })

  it('ends where no channel carries on, silent at the stop', () => {
    expect(run([both], at(9, -10))).toEqual({ entryId: 'a', endsInSec: 10 })
    expect(run([both], at(9))).toBeNull()
    expect(run([both], at(7))).toBeNull()
    expect(run([], at(7))).toBeNull()
  })
})
