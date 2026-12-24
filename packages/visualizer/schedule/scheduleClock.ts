import { MINUTES_PER_WEEK, type MusicScheduleEvent, type ScheduleEvent } from './schedule'

/**
 * Which schedule event HOLDS at a second of the week: the rule the phone's
 * `SoundscapeSchedule.holdingAt` plays by, for the desktop, which has no
 * native session to ask. A start begins at its minute; a switch or a stop
 * begins `fadeSec` earlier, so that it is complete at its minute
 * (SoundscapeSchedule.Event.at). The latest event to have begun holds, round
 * the week's end. Both apps run `scheduleCases.json` against this rule
 * (docs/soundkeeper-session.md, R1).
 */
export const SECONDS_PER_WEEK = MINUTES_PER_WEEK * 60

type Timed = Pick<ScheduleEvent, 'minute' | 'kind' | 'fadeSec'>

/** The second of the week an event begins at. */
export function eventBegins(event: Timed): number {
  const lead = event.kind === 'start' ? 0 : Math.round(event.fadeSec)
  return (((event.minute * 60 - lead) % SECONDS_PER_WEEK) + SECONDS_PER_WEEK) % SECONDS_PER_WEEK
}

/** The event holding at `second` of the week, or null when there are none. */
export function holdingAt<E extends Timed>(events: readonly E[], second: number): E | null {
  if (events.length === 0) return null
  const ordered = [...events].sort((a, b) => eventBegins(a) - eventBegins(b))
  let latest = ordered[ordered.length - 1]
  for (const event of ordered) if (eventBegins(event) <= second) latest = event
  return latest
}

/** The soundscape the schedule plays at `second` of the week, or null. */
export function soundscapeAt(events: readonly ScheduleEvent[], second: number): string | null {
  const event = holdingAt(events, second)
  return event === null || event.kind === 'stop' ? null : event.presetId
}

/** The song set the schedule plays at `second` of the week, or null. */
export function musicSetAt(events: readonly MusicScheduleEvent[], second: number): number | null {
  const event = holdingAt(events, second)
  return event === null || event.kind === 'stop' ? null : event.setId
}

type Owned = Timed & Pick<ScheduleEvent, 'entryId'>

/** The entry heard on one channel at `second`, and in how many seconds it falls silent with nothing after it on that channel (null: it does not). */
function channelRunAt(events: readonly Owned[], second: number): ScheduleRun | null {
  const held = holdingAt(events, second)
  if (held === null) return null
  if (held.kind !== 'stop') return held.entryId === null ? null : { entryId: held.entryId, endsInSec: null }
  // During a stop's lead the entry it ends is still heard, fading out.
  const into = (second - eventBegins(held) + SECONDS_PER_WEEK) % SECONDS_PER_WEEK
  const lead = Math.round(held.fadeSec)
  if (into >= lead) return null
  const ending = holdingAt(events, (eventBegins(held) - 1 + SECONDS_PER_WEEK) % SECONDS_PER_WEEK)
  return ending === null || ending.kind === 'stop' || ending.entryId === null ? null : { entryId: ending.entryId, endsInSec: lead - into }
}

export interface ScheduleRun {
  entryId: string
  /** Seconds until the run is over with nothing after it, while its last fade-out runs; null otherwise. */
  endsInSec: number | null
}

/**
 * The run in force at `second` of the week, over both channels: the desktop
 * plays ONE entry at a time (docs/soundkeeper-session.md, R2). Where one
 * channel is on its way out and the other has already gone over to the next
 * entry, that next entry is the run (R3: a crossfade), so the run ends only
 * where no channel carries on.
 */
export function runAt(soundscape: readonly Owned[], music: readonly Owned[], second: number): ScheduleRun | null {
  const runs = [channelRunAt(soundscape, second), channelRunAt(music, second)].filter((run) => run !== null)
  return runs.find((run) => run.endsInSec === null) ?? runs[0] ?? null
}
