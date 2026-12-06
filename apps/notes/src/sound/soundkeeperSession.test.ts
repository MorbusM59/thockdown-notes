import { describe, expect, it } from 'vitest'
import { advance, INITIAL_SESSION, nextDeadline, PAUSE_STOP_MS, pause, play, setScheduleEnabled, soundscapeChanged, sourceOf, stop } from './soundkeeperSession'

// Each case names its rule in docs/soundkeeper-session.md.
const MIN = 60 * 1000
const on = setScheduleEnabled(INITIAL_SESSION, true)

describe('soundkeeper session (docs/soundkeeper-session.md)', () => {
  it('S1: nothing playing and no run is NONE; a run in force is SCHEDULE', () => {
    expect(sourceOf(INITIAL_SESSION)).toBe('none')
    expect(sourceOf(advance(on, 0, 'a'))).toBe('schedule')
    expect(sourceOf(advance(INITIAL_SESSION, 0, 'a'))).toBe('none')
  })
  it('S2: regular play overrules a run in force, paused too', () => {
    const run = advance(on, 0, 'a')
    expect(sourceOf(play(run, 0, null))).toBe('regular')
    expect(sourceOf(pause(play(run, 0, null), 1))).toBe('regular')
  })
  it('P2: pause during regular play pauses', () => {
    expect(pause(play(INITIAL_SESSION, 0, null), 5).regular).toBe('paused')
  })
  it('P3: pause while a run is heard switches the schedule off', () => {
    const paused = pause(advance(on, 0, 'a'), 1)
    expect(paused.scheduleEnabled).toBe(false)
    expect(sourceOf(paused)).toBe('none')
  })
  it('P4: a pause left 30 minutes becomes a stop, handing back to the schedule', () => {
    const paused = pause(play(advance(on, 0, 'a'), 0, null), 0)
    expect(advance(paused, PAUSE_STOP_MS - 1, 'a').regular).toBe('paused')
    const later = advance(paused, PAUSE_STOP_MS, 'a')
    expect(later.regular).toBe('stopped')
    expect(sourceOf(later)).toBe('schedule')
  })
  it('P5: stop hands back to the schedule', () => {
    expect(sourceOf(stop(play(advance(on, 0, 'a'), 0, null)))).toBe('schedule')
  })
  it('P6: a run beginning while paused takes over; one already in force does not', () => {
    const paused = pause(play(on, 0, null), 0)
    expect(advance(paused, MIN, 'a').regular).toBe('stopped')
    const pausedInRun = pause(play(advance(on, 0, 'a'), 0, null), 0)
    expect(advance(pausedInRun, MIN, 'a').regular).toBe('paused')
  })
  it('T2: play counts the whole duration; a change of soundscape restarts it; pause ends it', () => {
    const playing = play(INITIAL_SESSION, 0, 60)
    expect(playing.timerEndsAt).toBe(60 * 1000)
    expect(soundscapeChanged(playing, 30 * 1000, 60).timerEndsAt).toBe(90 * 1000)
    expect(pause(playing, 10).timerEndsAt).toBeNull()
  })
  it('T3: the timer ends regular play, handing back to the schedule', () => {
    const playing = play(advance(on, 0, 'a'), 0, 60)
    expect(advance(playing, 59 * 1000, 'a').regular).toBe('playing')
    const ended = advance(playing, 60 * 1000, 'a')
    expect(ended.regular).toBe('stopped')
    expect(sourceOf(ended)).toBe('schedule')
  })
  it('the next deadline is the timer or the pause stop, whichever is first', () => {
    expect(nextDeadline(INITIAL_SESSION)).toBeNull()
    expect(nextDeadline(play(INITIAL_SESSION, 0, 60))).toBe(60 * 1000)
    expect(nextDeadline(pause(play(INITIAL_SESSION, 0, 60), 10))).toBe(10 + PAUSE_STOP_MS)
  })
})
