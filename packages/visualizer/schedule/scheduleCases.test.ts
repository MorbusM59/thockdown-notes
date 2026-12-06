// verify: reads-repository
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { musicScheduleEvents, newEntry, scheduleEvents, type Schedule } from './schedule'
import { musicSetAt, soundscapeAt } from './scheduleClock'

/**
 * THE SHARED SCHEDULE CASES (docs/soundkeeper-session.md, R1). Each case is
 * schedule rows and probes ("what plays at this moment"). This test runs
 * them through the desktop's rule (scheduleClock.ts) and keeps each case's
 * `native` field equal to the events the page sends the phone, which
 * `ScheduleConformanceTest.java` runs through the phone's own
 * SoundscapeSchedule. After changing a case or the event rule, rewrite the
 * `native` fields: THOCKDOWN_WRITE_CASES=1 npx vitest run packages/visualizer/schedule/scheduleCases.test.ts
 */
interface CaseEntry { id: string; preset: string | null; set: number | null; start: string; stop: string; days: string; active?: boolean }
type Probe = [string, string | null, number | null]
interface Case { name: string; entries: CaseEntry[]; probes: Probe[]; native?: unknown }

const FILE = new URL('./scheduleCases.json', import.meta.url)
const DAY_NAMES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

function scheduleOf(entries: readonly CaseEntry[]): Schedule {
  return {
    enabled: true,
    entries: entries.map((row) => ({
      ...newEntry(row.preset),
      id: row.id,
      name: row.id,
      setId: row.set,
      active: row.active ?? true,
      start: minutes(row.start),
      stop: minutes(row.stop),
      days: DAY_NAMES.map((day) => row.days.includes(day)),
      mix: { device: 1, music: 1, soundscape: 1 },
    })),
  }
}

/** "Th 10:59" as a second of the week, Monday 00:00 first. */
const probeSecond = (at: string) => (DAY_NAMES.indexOf(at.slice(0, 2)) * 24 * 60 + minutes(at.slice(3))) * 60

const nativeOf = (schedule: Schedule) => ({ events: scheduleEvents(schedule), musicEvents: musicScheduleEvents(schedule) })

const cases = JSON.parse(readFileSync(FILE, 'utf8')) as Case[]

if (process.env.THOCKDOWN_WRITE_CASES === '1') {
  for (const c of cases) c.native = nativeOf(scheduleOf(c.entries))
  writeFileSync(FILE, `${JSON.stringify(cases, null, 2)}\n`)
}

describe('shared schedule cases', () => {
  for (const c of cases) {
    describe(c.name, () => {
      const schedule = scheduleOf(c.entries)
      it('sends the phone the events the case holds', () => {
        expect(c.native).toEqual(JSON.parse(JSON.stringify(nativeOf(schedule))))
      })
      for (const [at, soundscape, set] of c.probes) {
        it(`plays ${soundscape ?? 'nothing'} / set ${set ?? 'none'} at ${at}`, () => {
          expect(soundscapeAt(scheduleEvents(schedule), probeSecond(at))).toBe(soundscape)
          expect(musicSetAt(musicScheduleEvents(schedule), probeSecond(at))).toBe(set)
        })
      }
    })
  }
})
