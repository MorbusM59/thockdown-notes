/**
 * The weekly schedule: a list of ENTRIES, each a soundscape played from a
 * start time to a stop time on chosen days, and what that means as playback.
 *
 * - An entry plays on each of its DAYS from its start; a stop earlier than
 *   the start runs into the next day (22:00 to 06:00 on Friday plays from
 *   Friday 22:00 to Saturday 06:00), and a stop equal to the start is the
 *   whole day from it.
 * - Its days are the SAVED days unless an OVERRIDE is on: `all` (the
 *   calendar chip tapped) or `none` (held). Turning the override off brings
 *   the saved days back; changing a day while it is on saves the override's
 *   days with that change (`toggleDay`).
 * - An entry is a whole SOUND: a soundscape, a song set (either may be
 *   none), the MIX they play at (the phone's volume and each channel's) and
 *   the soundstage the music plays through. Only ACTIVE entries play, and
 *   where two overlap the one HIGHER in the list owns ALL of the sound:
 *   entries never mix, so an owner with no song set plays no music even
 *   where a lower entry has one. Scheduled playback is played exactly as
 *   the entry says, whatever the live volumes, channel switches and
 *   soundstage are.
 *
 * This module is the only place those rules are written. The native
 * session, which must run the schedule with the app closed, is handed the
 * EVENTS they come to (scheduleEvents), at minutes of the WEEK from Monday
 * 00:00, and plays those, so the rules are not restated on the native side.
 */
import { type SoundscapePreset } from '@thockdown/soundscape/soundscape'
import { FADE_LONG_SEC } from '@thockdown/audio/fades'

export const MINUTES_PER_DAY = 24 * 60
export const DAYS = 7
export const MINUTES_PER_WEEK = DAYS * MINUTES_PER_DAY
/** Times are on a five-minute grid. */
export const MINUTE_STEP = 5

export type DayOverride = 'all' | 'none' | null

export interface ScheduleEntry {
  readonly id: string
  /** Its name, renamed in the dock; a new entry is "Schedule N", N the lowest number no other entry's name has. */
  name: string
  /** The soundscape it plays, or null when that soundscape was deleted. */
  presetId: string | null
  /** The song set it plays (musicLibrary.ts's set slot), or null for none. */
  setId: number | null
  active: boolean
  /** Minutes of the day, on the five-minute grid. */
  start: number
  stop: number
  /** Monday first. */
  days: boolean[]
  override: DayOverride
  /** What it plays at: positions of the volume sliders (volumeLaw.ts), 0..1. */
  mix: ScheduleMix
  /** The soundstage its music plays through (its current settings, by id); a deleted one plays as Neutral. */
  stageId: string
}

export interface ScheduleMix {
  /** The phone's own media volume; null until it is first set, which takes the phone's volume at that moment (withDeviceVolume). */
  device: number | null
  music: number
  soundscape: number
}

/** A new entry's mix: both channels at full, the phone's volume taken from the phone (withDeviceVolume). */
export const FULL_MIX: Readonly<ScheduleMix> = { device: null, music: 1, soundscape: 1 }

/** Whether an entry's phone volume is still to be taken from the phone. */
export const needsDeviceVolume = (schedule: Schedule): boolean => schedule.entries.some((entry) => entry.mix.device === null)

/** Every entry with no phone volume yet given `position`, the phone's volume now. */
export function withDeviceVolume(schedule: Schedule, position: number): Schedule {
  if (!needsDeviceVolume(schedule)) return schedule
  return { ...schedule, entries: schedule.entries.map((entry) => (entry.mix.device === null ? { ...entry, mix: { ...entry.mix, device: position } } : entry)) }
}
/** A new entry's soundstage: Neutral, whose EQ is flat. */
export const DEFAULT_STAGE_ID = 'neutral'

export interface Schedule {
  /** Whether the schedule runs playback (the power button's long press). */
  enabled: boolean
  /** Highest priority first. */
  entries: ScheduleEntry[]
}

/**
 * What the native session does at a minute of the week:
 * - start: begin playing `presetId`, fading in, even if paused by the listener;
 * - switch: crossfade to `presetId` if playing (if paused, it plays when resumed);
 * - stop: fade out and end.
 */
export interface ScheduleEvent {
  minute: number
  kind: 'start' | 'switch' | 'stop'
  /** The entry that owns the sound from `minute` (null for a stop): a change of owner is a switch even to the same soundscape, since its mix may differ. */
  entryId: string | null
  /** The owner's mix (FULL_MIX for a stop). */
  mix: ScheduleMix
  presetId: string | null
  /**
   * How long the change takes (timer.ts's fade rule). A stop or a switch
   * fades out the entry that ENDS, finishing at `minute`, so it begins this
   * long before; a start fades the entry it starts in from `minute`.
   */
  fadeSec: number
}

/** The days an entry plays on: the override's, or the saved ones. */
export function effectiveDays(entry: ScheduleEntry): boolean[] {
  if (entry.override === 'all') return Array.from({ length: DAYS }, () => true)
  if (entry.override === 'none') return Array.from({ length: DAYS }, () => false)
  return entry.days
}

/** "Schedule N" for the lowest N from 1 that no name in `taken` already is. */
export function nextEntryName(taken: readonly string[]): string {
  const names = new Set(taken)
  let number = 1
  while (names.has(`Schedule ${number}`)) number += 1
  return `Schedule ${number}`
}

/** A new entry for `presetId`, named after `taken` (the other entries' names): 00:00 to 00:00, no days, active. */
export function newEntry(presetId: string | null, taken: readonly string[] = []): ScheduleEntry {
  return {
    id: `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: nextEntryName(taken),
    presetId,
    setId: null,
    active: true,
    start: 0,
    stop: 0,
    days: Array.from({ length: DAYS }, () => false),
    override: null,
    mix: { ...FULL_MIX },
    stageId: DEFAULT_STAGE_ID,
  }
}

/** Change one day: from an override, its days with that change become the saved days. */
export function toggleDay(entry: ScheduleEntry, day: number): ScheduleEntry {
  const days = effectiveDays(entry).map((on, index) => (index === day ? !on : on))
  return { ...entry, days, override: null }
}

/** The calendar chip: a tap turns an override off, or on as `all`; a hold makes it `none`. */
export function calendarPress(entry: ScheduleEntry, held: boolean): ScheduleEntry {
  if (held) return { ...entry, override: 'none' }
  return { ...entry, override: entry.override === null ? 'all' : null }
}

/** `time` with its hour (`unit` hour, 0..23) or its minute (`unit` minute, a multiple of MINUTE_STEP) set to `value`, the other part kept. */
export function setTimePart(time: number, unit: 'hour' | 'minute', value: number): number {
  return unit === 'hour' ? (value * 60) + (time % 60) : (Math.floor(time / 60) * 60) + value
}

/** Move `draggedId` to `targetId`'s place, the way every reorder in the app does. */
export function moveEntry(schedule: Schedule, draggedId: string, targetId: string): Schedule {
  const from = schedule.entries.findIndex((entry) => entry.id === draggedId)
  const to = schedule.entries.findIndex((entry) => entry.id === targetId)
  if (from < 0 || to < 0 || from === to) return schedule
  const entries = [...schedule.entries]
  const [moved] = entries.splice(from, 1)
  entries.splice(to, 0, moved)
  return { ...schedule, entries }
}

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
  && value >= 0 && value < MINUTES_PER_DAY && value % MINUTE_STEP === 0

/** `schedule` as stored, made safe: known soundscapes only (a deleted one leaves its entry empty), times on the grid. Anything else starts empty. */
export function sanitizeSchedule(input: unknown, presets: readonly SoundscapePreset[]): Schedule {
  const known = new Set(presets.map((preset) => preset.id))
  const record = (input ?? {}) as { enabled?: unknown; entries?: unknown }
  const entries = Array.isArray(record.entries) ? record.entries : []
  const isName = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
  // Names already saved first, so one given to an unnamed entry cannot repeat them.
  const names: string[] = entries.flatMap((raw) => (isName((raw as Partial<ScheduleEntry> | null)?.name) ? [(raw as ScheduleEntry).name] : []))
  return {
    enabled: record.enabled === true,
    entries: entries.flatMap((raw): ScheduleEntry[] => {
      const entry = (raw ?? {}) as Partial<ScheduleEntry>
      if (typeof entry.id !== 'string') return []
      const days = Array.isArray(entry.days) ? entry.days : []
      // An entry saved before names existed takes the next free one, in priority order.
      const name = isName(entry.name) ? entry.name : nextEntryName(names)
      if (!isName(entry.name)) names.push(name)
      return [{
        id: entry.id,
        name,
        presetId: typeof entry.presetId === 'string' && known.has(entry.presetId) ? entry.presetId : null,
        setId: typeof entry.setId === 'number' && Number.isInteger(entry.setId) ? entry.setId : null,
        active: entry.active === true,
        start: isTime(entry.start) ? entry.start : 0,
        stop: isTime(entry.stop) ? entry.stop : 0,
        days: Array.from({ length: DAYS }, (_, day) => days[day] === true),
        override: entry.override === 'all' || entry.override === 'none' ? entry.override : null,
        mix: sanitizeMix(entry.mix),
        stageId: typeof entry.stageId === 'string' && entry.stageId !== '' ? entry.stageId : DEFAULT_STAGE_ID,
      }]
    }),
  }
}

/**
 * `schedule` with the soundscapes that no longer exist taken out of its
 * entries, and the same object when none is: an edit of a soundscape (every
 * step of its sliders) changes `presets` too, and a new schedule would have
 * its events worked out, stored and handed over again on every step.
 */
export function withKnownSoundscapes(schedule: Schedule, presets: readonly SoundscapePreset[]): Schedule {
  const known = new Set(presets.map((preset) => preset.id))
  return schedule.entries.every((entry) => entry.presetId === null || known.has(entry.presetId)) ? schedule : sanitizeSchedule(schedule, presets)
}

const isLevel = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1

function sanitizeMix(input: unknown): ScheduleMix {
  const mix = (input ?? {}) as Partial<ScheduleMix>
  return {
    device: isLevel(mix.device) ? mix.device : null,
    music: isLevel(mix.music) ? mix.music : FULL_MIX.music,
    soundscape: isLevel(mix.soundscape) ? mix.soundscape : FULL_MIX.soundscape,
  }
}

/** How long `entry` plays each time: start to stop, round midnight, the whole day when they are equal. */
function entryMinutes(entry: ScheduleEntry): number {
  return entry.stop > entry.start ? entry.stop - entry.start
    : entry.stop < entry.start ? entry.stop + MINUTES_PER_DAY - entry.start
    : MINUTES_PER_DAY
}

/** A channel of the schedule: what the owning entry plays on it, or null for nothing. */
type Channel<K> = (entry: ScheduleEntry) => K | null

const soundscapeChannel: Channel<string> = (entry) => entry.presetId
const musicChannel: Channel<number> = (entry) => entry.setId

/** The entry that owns the sound at each minute of the week: the highest active one playing then. */
function weekOwners(schedule: Schedule): Array<ScheduleEntry | null> {
  const owner: Array<ScheduleEntry | null> = Array.from({ length: MINUTES_PER_WEEK }, () => null)
  // Lowest priority first, so a higher entry paints over it.
  for (const entry of [...schedule.entries].reverse()) {
    if (!entry.active) continue
    const length = entryMinutes(entry)
    effectiveDays(entry).forEach((on, day) => {
      if (!on) return
      const from = (day * MINUTES_PER_DAY) + entry.start
      for (let offset = 0; offset < length; offset += 1) owner[(from + offset) % MINUTES_PER_WEEK] = entry
    })
  }
  return owner
}

/** What `channel` plays at each minute of the week. */
function timeline<K>(schedule: Schedule, channel: Channel<K>): Array<K | null> {
  return weekOwners(schedule).map((entry) => (entry === null ? null : channel(entry)))
}

interface ChannelEvent<K> {
  minute: number
  kind: ScheduleEvent['kind']
  value: K | null
  entry: ScheduleEntry | null
  fadeSec: number
}

/**
 * The changes `channel` comes to, in order of their minute of the week. The
 * channel changes where its OWNER does (an entry giving way to another is a
 * switch, even to the same soundscape, since the mix is the entry's), and
 * is silent under an owner that plays nothing on it.
 */
function channelEvents<K>(schedule: Schedule, channel: Channel<K>): Array<ChannelEvent<K>> {
  const owners = weekOwners(schedule)
  const playing = (minute: number) => {
    const entry = owners[minute]
    return entry === null || channel(entry) === null ? null : entry
  }
  const events: Array<ChannelEvent<K>> = []
  for (let minute = 0; minute < MINUTES_PER_WEEK; minute += 1) {
    const previous = (minute + MINUTES_PER_WEEK - 1) % MINUTES_PER_WEEK
    const now = playing(minute)
    const before = playing(previous)
    if (now === before) continue
    events.push({
      minute,
      kind: before === null ? 'start' : now === null ? 'stop' : 'switch',
      value: now === null ? null : channel(now),
      entry: now,
      // docs/fades.md: a start fades in from its minute; a stop ends silent AT
      // its minute and a switch's crossfade is complete there, so both begin
      // this long before (SoundscapeSchedule.Event's lead).
      fadeSec: FADE_LONG_SEC,
    })
  }
  // Playing all week through one entry: one switch says what plays.
  const always = playing(0)
  if (events.length === 0 && always !== null) events.push({ minute: 0, kind: 'switch', value: channel(always), entry: always, fadeSec: 0 })
  return events
}

const eventFields = <K>({ minute, kind, entry, fadeSec }: ChannelEvent<K>) => ({
  minute,
  kind,
  entryId: entry?.id ?? null,
  mix: entry?.mix ?? { ...FULL_MIX },
  fadeSec,
})

/** What soundscape plays at each minute of the week. */
export function weekTimeline(schedule: Schedule): Array<string | null> {
  return timeline(schedule, soundscapeChannel)
}

/** What song set plays at each minute of the week. */
export function weekMusicTimeline(schedule: Schedule): Array<number | null> {
  return timeline(schedule, musicChannel)
}

/** The soundscape's events, in order of their minute of the week. */
export function scheduleEvents(schedule: Schedule): ScheduleEvent[] {
  return channelEvents(schedule, soundscapeChannel).map((event) => ({ ...eventFields(event), presetId: event.value }))
}

/** A change of the scheduled song set, as ScheduleEvent is of the soundscape. */
export interface MusicScheduleEvent {
  minute: number
  kind: ScheduleEvent['kind']
  entryId: string | null
  mix: ScheduleMix
  setId: number | null
  /** The owner's soundstage (null for a stop). */
  stageId: string | null
  fadeSec: number
}

/** The song set's events, in order of their minute of the week. */
export function musicScheduleEvents(schedule: Schedule): MusicScheduleEvent[] {
  return channelEvents(schedule, musicChannel).map((event) => ({ ...eventFields(event), setId: event.value, stageId: event.entry?.stageId ?? null }))
}
