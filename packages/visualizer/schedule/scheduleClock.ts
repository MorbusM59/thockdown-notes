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
