/**
 * THE DASHBOARD, the phone's first tab: where what plays is PICKED. The other
 * tabs create and edit the choices (sets, soundscapes, schedules,
 * soundstages); here each is one grid of the choices, a tap making one the
 * active one. Its dock (DashboardDock) holds the transport and the volumes.
 *
 * The phone has no right press, so the desktop music bar's right-click skip
 * is a button of its own here.
 */
import { type CSSProperties, type ReactElement, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { PresetMark } from '@thockdown/interaction/PresetMark'
import type { Preset } from '@thockdown/interaction/presetList'
import { compactRemaining, durationText, remainingText, type TimerSettings } from '../schedule/timer'
import { SetMark } from '@thockdown/visualizer/library/MusicSetRow'
import { pressMusicSet } from '@thockdown/visualizer/sound/setPress'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { SoundscapeMark } from '@thockdown/soundscape/SoundscapeOptions'
import { orderedSoundscapePresets, type SoundscapePreferences, type SoundscapePreset } from '@thockdown/soundscape/soundscape'
import { applyPoolFilterOn, clearPoolFilter, endPoolFilterEdit, readShownPoolFilter, setPoolFilterQuery, subscribePoolFilterDraft, togglePoolFilter } from '@thockdown/visualizer/visualizer/poolFilterDraft'
import { useLeaveFieldOnPressOutside } from '@thockdown/visualizer/visualizer/useLeaveFieldOnPressOutside'
import { songAlbumText, songArtistText, songTitleText, type MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'
import { poolIsNarrowed } from '@thockdown/visualizer/shared/poolSources'
import { PLAY_MODE_CHOICES, playModeOf, type PlayMode, type PlayOrder } from '@thockdown/visualizer/shared/musicPool'
import { musicListening, subscribeMusicDuration } from '@thockdown/visualizer/sound/musicListening'
import { mixHeard, switchMusicChannel, switchSoundscapeChannel, toggleMix } from '@thockdown/visualizer/sound/mixTransport'
import type { RegularMode } from '@thockdown/visualizer/sound/mixTransport'
import { readAudioConnection, subscribeAudioConnection } from '@thockdown/visualizer/sound/audioConnection'
import { readDockFolds, setDockFolds, subscribeDashboardPage, toggleDashboardPage, toggleDockBottom, type DashboardPage } from './dashboardPage'
import { PLAY_PRESET_SLOTS, type PlayPreset, type PlayPresetList, type PlayPresetsPort } from './playPresets'
import { DockInfoButton } from './InfoDock'
import { jumpPlayGroup } from '@thockdown/visualizer/shared/poolQueue'
import { AudioOutputIcon } from './OutputPicker'
import { encodeTooltip } from '@thockdown/interaction/tooltipContent'
import { armPressHold, holdOnSecondaryPress } from '@thockdown/interaction/pressHold'

const PLAY_MODES = PLAY_MODE_CHOICES

/** The music sets: a tap puts a set in the pool or takes it out, a hold makes it the only one (setPress.ts, as everywhere); neither starts playback. */
export function DashboardSets() {
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const active = nowPlaying.pool?.active ?? []
  if (nowPlaying.musicSets.length === 0) return null
  return (
    <OptionsFixedSection heading="Song Sets" iconClass="fa-compact-disc">
      <div className="options-loadout-grid" role="group" aria-label="Song Sets">
        {nowPlaying.musicSets.map((set) => {
          const isActive = active.includes(set.slot)
          return (
            <button
              key={set.slot}
              type="button"
              className={`btn-icon options-chip options-loadout-btn${isActive ? ' is-active' : ''}`}
              aria-label={`${set.name}, ${isActive ? 'in the pool' : 'not in the pool'}: tap to toggle, hold to make it the only set`}
              aria-pressed={isActive}
              data-tooltip={encodeTooltip({ intention: set.name, description: 'Tap: in or out of the pool. Hold: only this set.' })}
              data-secondary-press="none"
              onPointerDown={(event) => pressMusicSet(event.nativeEvent, {
                toggle: () => nowPlaying.selectSlot(set.slot, 'toggle'),
                hold: () => nowPlaying.selectSlot(set.slot, 'solo'),
              })}
              onContextMenu={(event) => event.preventDefault()}
            >
              <SetMark set={set} />
            </button>
          )
        })}
      </div>
    </OptionsFixedSection>
  )
}

/** The soundscapes: a tap picks the one the play button starts, and crossfades into it while a soundscape is heard. */
export function DashboardSoundscapes({ preferences, onPick }: { preferences: SoundscapePreferences; onPick: (preset: SoundscapePreset) => void }) {
  return (
    <OptionsFixedSection heading="Soundscape" iconClass="fa-podcast">
      <div className="options-loadout-grid" role="group" aria-label="Soundscapes">
        {orderedSoundscapePresets(preferences).map((preset) => {
          const isActive = preferences.activePresetId === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              className={`btn-icon options-chip options-loadout-btn${isActive ? ' is-active' : ''}`}
              aria-label={preset.name}
              aria-pressed={isActive}
              data-tooltip={encodeTooltip({ intention: preset.name, description: 'Picks what play starts; crossfades if heard.' })}
              onClick={() => onPick(preset)}
            >
              <SoundscapeMark preset={preset} />
            </button>
          )
        })}
      </div>
    </OptionsFixedSection>
  )
}


/** Seconds as the music bar reads them: m:ss, or h:mm:ss from an hour. */
function clockText(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const sec = String(whole % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/**
 * THE DOCK'S GRID: twelve columns of square CHIPS a toolbar gap apart, so two
 * chips and the gap between them are exactly one cell of the six-column
 * grid every other dock and pane uses. A full button is 2 x 2 chips. Every
 * piece of the dock is placed on it by `at`, so the whole layout is the
 * table of placements in DashboardDock and nothing else.
 */
const at = (row: number, column: number, width = 1, height = 1): CSSProperties => ({
  gridArea: `${row} / ${column} / span ${height} / span ${width}`,
})

const CHIP = 'btn-icon options-chip options-loadout-btn'

/**
 * The desktop's play order, as two settings on row 4's chips: MIX, on or off,
 * and the ORDER, artist or folder, which a tap switches and which shows the
 * order it is in; it is never drawn as pressed, being a choice rather than a
 * state. The order is kept while the mix plays (`pool.playOrder`), so a tap
 * on it then only changes what the mix returns to.
 */
function DesktopPlayOrder({ playMode, playOrder, setPlayMode }: { playMode: PlayMode; playOrder: PlayOrder; setPlayMode: (mode: PlayMode, order?: PlayOrder) => void }) {
  const mix = playMode === 'mix'
  const other: PlayOrder = playOrder === 'artist' ? 'folder' : 'artist'
  const choice = (mode: PlayMode) => PLAY_MODES.find((entry) => entry.mode === mode)!
  return (
    <>
      <button
        type="button"
        className={`${CHIP}${mix ? ' is-active' : ''}`}
        style={at(4, 1, 2)}
        aria-pressed={mix}
        aria-label={mix ? 'Mix on: tap to play in order' : 'Mix off: tap to mix'}
        onClick={() => setPlayMode(playModeOf(!mix, playOrder))}
      >
        <span className={`fa-solid ${choice('mix').icon}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={CHIP}
        style={at(4, 11, 2)}
        aria-label={`${choice(playOrder).label}: tap for ${choice(other).label.toLowerCase()}`}
        onClick={() => setPlayMode(playModeOf(mix, other), other)}
      >
        <span className={`fa-solid ${choice(playOrder).icon}`} aria-hidden="true" />
      </button>
    </>
  )
}

/**
 * The song that plays, in the title field: its title on one line and "artist
 * (album)" on the next, neither wrapped, each ending in an ellipsis when it
 * runs out of room, so the field holds at any font. Tapping it brings the
 * playing song into view in the pool list, returning to that list if another
 * pane is open (dashboardPage.ts, PoolSongList.tsx). The pool list is the
 * dashboard's default pane, so this is a way back to it rather than a toggle,
 * and is never drawn as pressed.
 */
function SongName({ song, style, onOpenPool }: { song: MusicSongEntry | null; style: CSSProperties; onOpenPool: (songId: number | null) => void }) {
  const title = song ? songTitleText(song) : 'no song'
  const detail = song ? `${songArtistText(song)} (${songAlbumText(song)})` : null
  return (
    <div
      role="button"
      style={style}
      className={`options-curve-cell options-curve-display options-dock-entry-name soundkeeper-dock-song ui-btn${detail ? ' has-detail' : ''}`}
      aria-label={[title, detail].filter(Boolean).join(', ')}
      onClick={() => onOpenPool(song?.id ?? null)}
    >
      <span className="options-dock-entry-title">{title}</span>
      {detail ? <span className="options-dock-entry-detail">{detail}</span> : null}
    </div>
  )
}

/**
 * How the pool was built (shared/poolSources.ts), on a row of its own across
 * the dock: always, even when it only names the sets (Joe, 2026-12-20), so the
 * pool is named where the reader looks for what plays. One line, ending in an
 * ellipsis when it runs out of room.
 *
 * A TAP opens the pool's Thockdown Tags as the dashboard's page
 * (SongTagsPage.tsx's PoolTagPicker), a tap on one narrowing the pool to the
 * songs carrying it; a tap on the line again closes them, and it shows
 * pressed while they are open. A HOLD drops every tag narrowing the pool (the
 * car's genres too), leaving its sets, library choice and filter as they are;
 * neither starts or changes what plays (NowPlaying's `clearPoolTags`).
 */
function PoolSources({ sources, open, style }: { sources: string; open: boolean; style: CSSProperties }) {
  return (
    <div
      role="button"
      style={style}
      className={`options-curve-cell options-curve-display soundkeeper-dock-sources ui-btn${open ? ' is-active' : ''}`}
      aria-pressed={open}
      aria-label={`Playing ${sources}: tap to ${open ? 'close the tags' : 'narrow it by tag'}, hold to drop every tag`}
      data-secondary-press="action"
      onClick={() => toggleDashboardPage('tags')}
      onPointerDown={(event) => armPressHold(event.nativeEvent, () => readNowPlaying().clearPoolTags())}
      onContextMenu={(event) => holdOnSecondaryPress(event, () => readNowPlaying().clearPoolTags())}
    >
      <span>{sources}</span>
    </div>
  )
}

/**
 * The song's position. It ticks as often as moves the thumb about a pixel
 * (the song's length over the track's width, between 50 ms and a second), so
 * it glides rather than jumping once a second. A drag shows where the finger
 * is and seeks once, on release; until the music reports a time near the
 * seek, the thumb stays where it was let go rather than snapping back. Keyed
 * by the song, so a new song starts with nothing held.
 */
function SongProgress({ style, playing }: { style: CSSProperties; playing: boolean }) {
  const listening = musicListening()
  // Followed, not read once: the length becomes known after the song starts.
  const duration = useSyncExternalStore(subscribeMusicDuration, () => musicListening().currentDurationSec)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [, setTick] = useState(0)
  // Where the thumb is held: during a drag, and after a seek until the music catches up.
  const [held, setHeld] = useState<number | null>(null)
  const heldRef = useRef<number | null>(null)
  const draggingRef = useRef(false)
  const hold = (seconds: number | null) => {
    heldRef.current = seconds
    setHeld(seconds)
  }
  useEffect(() => {
    if (!playing || duration <= 0) return
    const trackPx = Math.max(1, trackRef.current?.offsetWidth ?? 1)
    const intervalMs = Math.min(1000, Math.max(50, (duration * 1000) / trackPx))
    const timer = window.setInterval(() => {
      // A seek has landed once the music reports a time within a second of it.
      const target = heldRef.current
      if (target !== null && !draggingRef.current && Math.abs(musicListening().currentTime - target) < 1) hold(null)
      setTick((tick) => tick + 1)
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [playing, duration])
  const heard = Math.min(listening.currentTime, duration)
  const seek = (seconds: number) => {
    hold(seconds)
    if (duration > 0) listening.setCurrentTimeFraction(seconds / duration)
  }
  const position = held ?? heard
  return (
    <div ref={trackRef} className="soundkeeper-dock-slider" style={style} role="group" aria-label="Song position">
      <CompactScrollbarSlider
        id="mobile-dashboard-song-position"
        value={position}
        min={0}
        max={Math.max(1, duration)}
        step={1}
        trackLabel={duration > 0 ? `${clockText(position)} / ${clockText(duration)}` : ''}
        ariaLabel="Song position"
        formatValue={clockText}
        disabled={duration <= 0}
        onDraggingChange={(dragging) => {
          draggingRef.current = dragging
          if (!dragging && heldRef.current !== null) seek(heldRef.current)
        }}
        onCommit={(seconds) => {
          if (draggingRef.current) hold(seconds)
          else seek(seconds)
        }}
      />
    </div>
  )
}

/**
 * Previous or next, beside the play button: a tap steps one song (back
 * through what played, or on to the queue's next); a HOLD steps one folder or
 * artist in folder or artist order (poolQueue.ts's `jumpPlayGroup`), and one
 * song in the mix, which has no groups.
 */
function SongStepButton({ direction, playMode, style }: { direction: -1 | 1; playMode: PlayMode; style: CSSProperties }) {
  const song = direction < 0 ? 'Previous song' : 'Next song'
  const group = playMode === 'folder' ? 'folder' : playMode === 'artist' ? 'artist' : null
  return (
    <TapHoldButton
      hold="confirm"
      style={style}
      active={false}
      label={group ? `${song}: hold for the ${direction < 0 ? 'previous' : 'next'} ${group}` : song}
      onTap={() => readNowPlaying().jumpSong(direction)}
      onHold={() => { void jumpPlayGroup(direction) }}
    >
      <span className={`fa-solid ${direction < 0 ? 'fa-backward-step' : 'fa-forward-step'}`} aria-hidden="true" />
    </TapHoldButton>
  )
}

/** A dock row holding only the info button, for a dock with no button row of its own (or a tab with no dock). */
export function DockInfoRow(props: { active: boolean; onToggle: () => void }) {
  return (
    <div className="options-loadout-grid" role="group" aria-label="Info">
      <DockInfoButton {...props} />
    </div>
  )
}

/**
 * The phone's filter field, in the position's row open only while the filter is being written (a
 * tap on the filter button): Enter applies it switched on and closes the
 * field, Escape clears it and closes it, and leaving it any other way drops
 * the edit and closes it. The filter stays active with the field closed; the
 * button's icon, dimmed while no filter is applied, says so.
 */
function DashboardFilter({ style, onClose }: { style: CSSProperties; onClose: () => void }) {
  const filter = useSyncExternalStore(subscribePoolFilterDraft, readShownPoolFilter)
  const input = useRef<HTMLInputElement | null>(null)
  useLeaveFieldOnPressOutside(input)
  useEffect(() => { input.current?.focus() }, [])
  return (
    <input
      ref={input}
      style={style}
      className="options-curve-cell options-curve-field soundkeeper-dock-field"
      type="text"
      value={filter.query}
      placeholder="Filter songs..."
      aria-label="Filter songs"
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setPoolFilterQuery(event.currentTarget.value)}
      onBlur={() => {
        endPoolFilterEdit()
        onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault()
          if (event.key === 'Enter') applyPoolFilterOn()
          else clearPoolFilter()
          event.currentTarget.blur()
        }
      }}
    />
  )
}

/** A dock chip that is one cell of a fold's row: pressed while it is the active choice. */
export interface DockChoice {
  id: string
  label: string
  active: boolean
  face: ReactNode
  onPick: () => void
}

function ChoiceChip({ choice, style }: { choice: DockChoice; style?: CSSProperties }) {
  return (
    <button
      type="button"
      className={`${CHIP}${choice.active ? ' is-active' : ''}`}
      style={style}
      aria-label={choice.label}
      aria-pressed={choice.active}
      onClick={choice.onPick}
    >
      {choice.face}
    </button>
  )
}

/**
 * What the dock's play preset row needs, from either app: the app's port
 * (playPresets.ts) and the soundstages and soundscapes a preset's face
 * names by id.
 */
export interface PlayPresetRow {
  port: PlayPresetsPort
  stages: readonly Pick<Preset<unknown>, 'id' | 'name' | 'icon'>[]
  soundscapes: readonly SoundscapePreset[]
}

/**
 * A play preset's face (DashboardDock's preset row): the soundstage, the play
 * order, the music and the soundscape, two by two. A soundstage or soundscape
 * the preset names that no longer exists shows as the kind's generic icon.
 */
function PlayPresetFace({ preset, row }: { preset: PlayPreset; row: PlayPresetRow }) {
  const order = PLAY_MODE_CHOICES.find((choice) => choice.mode === preset.playMode) ?? PLAY_MODE_CHOICES[0]!
  const stage = row.stages.find((entry) => entry.id === preset.stage)
  const scene = row.soundscapes.find((entry) => entry.id === preset.scene)
  return (
    <span className="soundkeeper-preset-face" aria-hidden="true">
      <span>{stage ? <PresetMark preset={stage} /> : <span className="fa-solid fa-sliders" />}</span>
      <span><span className={`fa-solid ${order.icon}`} /></span>
      <span className={preset.musicOn ? '' : 'is-dimmed'}><span className="fa-solid fa-compact-disc" /></span>
      <span className={preset.sceneOn ? '' : 'is-dimmed'}>{scene ? <SoundscapeMark preset={scene} /> : <span className="fa-solid fa-podcast" />}</span>
    </span>
  )
}

/**
 * The dashboard's dock, on one grid of twelve chip columns (`at`), rows top
 * to bottom:
 *
 *   1      phone: music volume (4 chips), OPTIONS (2), the AUDIO OUTPUT (2),
 *          soundscape volume (4); desktop: music volume (5), the TIMER (2),
 *          soundscape volume (5)
 *   2-3    SONG SETS (2 x 2), the title field (8 x 2: title, then
 *          "artist (album)", one line each), SOUNDSCAPES (2 x 2)
 *   4      FILTER and SORT under them (desktop: Mix and the order); between
 *          them the song's position, or the filter's field while the filter
 *          is being written, or the three play orders while Sort is open
 *   5      how the pool was built, across the whole row (PoolSources: a
 *          tap opens the tags to narrow it by, a hold drops them)
 *   6-7    phone: VISUALIZER (2 x 2, starts it), schedule
 *          over layouts, PREVIOUS (1 x 2), the PLAY button (2 x 2), NEXT
 *          (1 x 2), timer over soundstages, info; desktop (no `phone`):
 *          VISUALIZER (2 x 2, a toggle), SCHEDULE (2 x 2), previous, play,
 *          next, and the six factory soundstages as a 3 x 2 grid (4 x 2),
 *          each half a row tall and three quarters of a cell wide
 *
 * PREVIOUS and NEXT step one song on a tap, and on a hold one folder or one
 * artist in folder or artist order (SongStepButton).
 *
 * Layouts and soundstages are toggles that give row 7 to their choices:
 * previous, play and next shrink to row 6, and row 7 holds the pressed toggle, as
 * wide as before, and six chips in the rest of the row (the other toggle's
 * place included): the layout's light/dark switch and its five looks after
 * it, or the six factory soundstages before it (dashboardPage.ts's `bottom`).
 *
 * SONG SETS and SOUNDSCAPES each open their choices as the dashboard's page
 * on a tap (pressed while it is open) and, on a hold, switch their channel
 * in or out of the mix (dashed while it is in): switched out, a channel is
 * silent whoever plays it, and carries on unheard.
 *
 * The PLAY button is the whole mix's (mixTransport.ts): a tap plays or pauses
 * the music and the soundscape together, a pause during a scheduled run
 * switching the schedule off. It shows what a tap WILL DO: pause while
 * anything is heard (the timer's time left in its place while one runs),
 * play while nothing is.
 *
 * It also carries the AUDIO DEVICE CONNECTION (audioRoute.ts): while the
 * output it was heard on is disconnected, everything heard is halted,
 * whatever plays, and the button shows a broken link; a tap resumes on the
 * output available, and changes nothing else.
 *
 * A HOLD of play (or a right press) replaces rows 6 and 7 with the PLAY
 * PRESETS (playPresets.ts; on the phone the ones the car saves and recalls),
 * six full buttons, one per numbered slot: a tap on a preset selects it
 * (what plays changes, nothing starts) and returns the rows, a hold writes
 * the current settings to it, at the longer hold, since what the slot held
 * is gone; an empty slot is a "+", which a tap or a hold writes. A preset
 * whose settings are the current ones shows pressed. Its face is four icons,
 * two by two: the soundstage, the play order, the music (dimmed while out of
 * the mix) and the soundscape (dimmed while out of the mix). A press anywhere
 * outside the row returns the rows, as does the dock going away (another
 * tab, another sidebar view) and, on the phone, the back gesture.
 *
 * The AUDIO OUTPUT button (both apps; the desktop's is
 * desktopAudioConnection.ts) shows the output media plays through
 * (its icon dimmed while disconnected), and a tap opens the outputs, named,
 * as the dashboard's page (OutputPicker.tsx): the one output picker.
 */
/** What only the phone's dock has below the play button (DashboardDock's `phone`). */
export interface PhoneDockRow {
  /** The layout and soundstage toggles' faces and names, and the layouts' six choices for row 7. */
  layoutFace: ReactNode
  layoutLabel: string
  layoutChoices: readonly DockChoice[]
  stageFace: ReactNode
  stageLabel: string
  info: boolean
  onInfoToggle: () => void
  onInfoHold?: () => void
}

/** The play button's countdown: the number large, its unit below at 60% (compactRemaining). */
function CountdownFace({ ms }: { ms: number }) {
  const { value, unit } = compactRemaining(ms)
  return (
    <span className="soundkeeper-dock-transport-time" aria-hidden="true">
      <span>{value}</span>
      <span className="soundkeeper-dock-transport-unit">{unit}</span>
    </span>
  )
}

export function DashboardDock({ page, onOpenPool, timeLeftMs, timer, onTimerToggle, stageChoices, phone, playPresets, soundscape, soundscapeHeard, onSoundscapeTransport, onPause, soundscapeChannel, onSoundscapeChannel, soundscapeVolume, onSoundscapeVolume, onSoundscapeVolumeDragging, schedule, scheduleHeard, onScheduleToggle, visualizer }: {
  /** The dashboard's page (dashboardPage.ts), which the buttons opening one show as pressed. */
  page: DashboardPage
  onOpenPool: (songId: number | null) => void
  /** The timer's time left, in ms, or null without one (the play button shows it short, compactRemaining). */
  timeLeftMs: number | null
  /** The timer: a tap on its button opens the picker, a hold switches it on or off (dimmed while off). */
  timer: TimerSettings
  onTimerToggle: () => void
  /** The six factory soundstages: row 7's choices on the phone, the soundstage grid on the desktop. */
  stageChoices: readonly DockChoice[]
  /**
   * The phone's bottom rows: layouts, the soundstage toggle and the info dock. Absent
   * on the desktop, where layouts and tooltips live outside the Soundkeeper, the
   * timer sits between the volumes, and the bottom row is the visualizer,
   * schedule, play and the soundstage grid.
   */
  phone?: PhoneDockRow
  /** The play presets a hold of play shows (both apps). */
  playPresets: PlayPresetRow
  /**
   * The VISUALIZER button (rows 6-7, first): whether the visualizer is up, and
   * what a press does. The phone's starts it (its modes are on the Visualizer
   * tab); the desktop's enters or leaves it, as the music bar's and F5 do.
   */
  visualizer: { active: boolean; onToggle: () => void }
  /** The schedule is on; it plays now (it is what is heard). */
  schedule: boolean
  scheduleHeard: boolean
  onScheduleToggle: () => void
  /** Regular mode, and whether a soundscape is heard (the listener's or the schedule's). */
  soundscape: RegularMode
  soundscapeHeard: boolean
  onSoundscapeTransport: (mode: 'playing' | 'paused') => void
  /** The listener's pause of the soundscape (the transport pauses the music with it). */
  onPause: () => void
  soundscapeChannel: boolean
  onSoundscapeChannel: (on: boolean) => void
  soundscapeVolume: number
  onSoundscapeVolume: (volume: number) => void
  /** Told when a drag of the soundscape volume starts and ends, so what only needs the resting volume waits for it. */
  onSoundscapeVolumeDragging: (dragging: boolean) => void
}) {
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const { musicPlaying, musicChannel } = nowPlaying
  const filter = useSyncExternalStore(subscribePoolFilterDraft, readShownPoolFilter)
  const connection = useSyncExternalStore(subscribeAudioConnection, readAudioConnection)
  const folds = useSyncExternalStore(subscribeDashboardPage, readDockFolds)
  const [presetList, setPresetList] = useState<PlayPresetList | null>(null)
  const [sorting, setSorting] = useState(false)
  // The phone's filter field is open while the filter is being written, not while it is on.
  const [filtering, setFiltering] = useState(false)
  // Whether the field was open when the current press began: a press on the
  // filter button first blurs the field (useLeaveFieldOnPressOutside), which
  // closes it, and the tap that follows must not open it again. Registered at
  // the dock's mount, before any field's own listener, so it runs first.
  const filteringRef = useRef(filtering)
  filteringRef.current = filtering
  const fieldOpenAtPressRef = useRef(false)
  useEffect(() => {
    const onPress = () => { fieldOpenAtPressRef.current = filteringRef.current }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [])
  const filterOn = useSyncExternalStore(subscribeNowPlaying, () => readNowPlaying().pool?.filter.enabled ?? false)
  const swallowClickRef = useRef(false)
  const presetsOpen = folds.presets
  const presetPort = playPresets.port
  // The presets are read when the dock mounts and again each time the row
  // opens (the car saves and deletes them with the page away). The row opens
  // on the list last read rather than waiting for the read: a layout change
  // lands in one frame (working-rules 8.6), and the six slots take the same
  // cells whatever they hold, so a fresher list only repaints their faces.
  useEffect(() => {
    let current = true
    void presetPort.read().then((list) => { if (current) setPresetList(list) }, () => {})
    return () => { current = false }
  }, [presetsOpen, presetPort])
  const writePreset = (index: number) => {
    void presetPort.write(index).then(setPresetList, () => {})
  }
  // While the row is open, a press anywhere outside it returns the rows (the
  // press still does what it does), and so does the dock going away: the
  // row is a fold of this dock, never a state to come back to.
  const presetRowRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!presetsOpen) return undefined
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && presetRowRef.current?.contains(event.target)) return
      setDockFolds({ presets: false })
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [presetsOpen])
  useEffect(() => () => { if (readDockFolds().presets) setDockFolds({ presets: false }) }, [])
  const heard = mixHeard(musicPlaying, soundscapeHeard)
  const disconnected = !connection.connected
  // The output the dock's output button shows: the one media plays through (dimmed while disconnected).
  const activeOutput = connection.outputs.find((output) => output.active)
  const playMode = nowPlaying.pool?.playMode ?? 'mix'
  const currentPlayMode = PLAY_MODES.find((entry) => entry.mode === playMode) ?? PLAY_MODES[0]!
  // Whether an artist, album, folder or tags narrow the pool beyond its sets
  // (shared/poolSources.ts): the play order button's icon is full (dimmed otherwise), says
  // how the pool was built, and a hold on it plays the whole pool again.
  const narrowing = nowPlaying.pool?.narrowing
  const narrowed = narrowing ? poolIsNarrowed(narrowing) : false
  // Row 4 between its two chips. On the phone: the open sort choices, else the
  // filter's field while it is being written, else the song's position. The
  // desktop filters from its search bar, so there row 4 is always the
  // position: its chips are Mix and the order (DesktopPlayOrder).
  const row4 = !phone ? 'position' : sorting ? 'sort' : filtering ? 'filter' : 'position'
  // The bottom rows, below how the pool was built (PoolSources, row 5).
  const bottom = 6
  const split = phone !== undefined && folds.bottom !== 'playback'
  const bottomChoices = !phone ? [] : folds.bottom === 'layouts' ? phone.layoutChoices : folds.bottom === 'soundstages' ? stageChoices : []
  const toggleMusicChannel = () => switchMusicChannel(!musicChannel, heard)
  // The timer's button: over the soundstage toggle on the phone, between the volumes on the desktop.
  const timerButton = (style: CSSProperties) => (
    <TapHoldButton
      hold="confirm"
      style={style}
      active={page === 'timer'}
      dimmed={!timer.enabled}
      label={`Timer ${timer.enabled ? durationText(timer.seconds) : 'off'}: tap to choose, hold to switch it ${timer.enabled ? 'off' : 'on'}`}
      onTap={() => toggleDashboardPage('timer')}
      onHold={onTimerToggle}
    >
      <span className="fa-solid fa-stopwatch" aria-hidden="true" />
    </TapHoldButton>
  )
  return (
    <div className="soundkeeper-dashboard-dock" role="group" aria-label="Dashboard">
      <div className="soundkeeper-dock-slider" style={at(1, 1, 4)}>
        <CompactScrollbarSlider
          id="mobile-dashboard-music-volume"
          value={Math.round((nowPlaying.levels?.volume ?? 1) * 100)}
          min={0}
          max={100}
          step={1}
          trackLabel="music"
          ariaLabel="Music volume"
          formatValue={(value) => `${value}%`}
          onCommit={(value) => nowPlaying.setLevel('volume', value / 100)}
        />
      </div>
      {phone ? <button
        type="button"
        className={`${CHIP}${page === 'options' ? ' is-active' : ''}`}
        style={at(1, 5, 2)}
        aria-pressed={page === 'options'}
        aria-label={page === 'options' ? 'Close the options' : 'Options'}
        onClick={() => toggleDashboardPage('options')}
      >
        <span className="fa-solid fa-gear" aria-hidden="true" />
      </button> : timerButton(at(1, 5, 2))}
      <button
        type="button"
        className={`${CHIP}${page === 'outputs' ? ' is-active' : ''}${disconnected ? ' is-dimmed' : ''}`}
        style={at(1, 7, 2)}
        aria-pressed={page === 'outputs'}
        aria-label={page === 'outputs'
          ? 'Close the audio outputs'
          : `Audio output: ${disconnected ? 'disconnected' : activeOutput?.name ?? 'the system\'s'}. Tap to choose one`}
        onClick={() => toggleDashboardPage('outputs')}
      >
        {activeOutput ? <AudioOutputIcon kind={activeOutput.kind} /> : <span className="fa-solid fa-volume-high" aria-hidden="true" />}
      </button>
      <div className="soundkeeper-dock-slider" style={at(1, 9, 4)}>
        <CompactScrollbarSlider
          id="mobile-dashboard-soundscape-volume"
          value={Math.round(soundscapeVolume * 100)}
          min={0}
          max={100}
          step={1}
          trackLabel="soundscape"
          ariaLabel="Soundscape volume"
          formatValue={(value) => `${value}%`}
          onCommit={(value) => onSoundscapeVolume(value / 100)}
          onDraggingChange={onSoundscapeVolumeDragging}
        />
      </div>

      <TapHoldButton
        hold="confirm"
        className="soundkeeper-dock-full"
        style={at(2, 1, 2, 2)}
        active={page === 'sets'}
        dimmed={!musicChannel}
        label={`Song sets: tap to choose them, hold to switch the music ${musicChannel ? 'out of' : 'into'} the mix`}
        onTap={() => toggleDashboardPage('sets')}
        onHold={toggleMusicChannel}
      >
        <span className="fa-solid fa-compact-disc" aria-hidden="true" />
      </TapHoldButton>
      <SongName song={nowPlaying.song} style={at(2, 3, 8, 2)} onOpenPool={onOpenPool} />
      <TapHoldButton
        hold="confirm"
        className="soundkeeper-dock-full"
        style={at(2, 11, 2, 2)}
        active={page === 'soundscapes'}
        dimmed={!soundscapeChannel}
        label={`Soundscapes: tap to choose one, hold to switch the soundscape ${soundscapeChannel ? 'out of' : 'into'} the mix`}
        onTap={() => toggleDashboardPage('soundscapes')}
        onHold={() => switchSoundscapeChannel(!soundscapeChannel, heard, soundscape, onSoundscapeTransport, onSoundscapeChannel)}
      >
        <span className="fa-solid fa-podcast" aria-hidden="true" />
      </TapHoldButton>
      {!phone ? <DesktopPlayOrder playMode={playMode} playOrder={nowPlaying.pool?.playOrder ?? 'folder'} setPlayMode={nowPlaying.setPlayMode} /> : (
        <>
          <TapHoldButton
            hold="confirm"
            style={at(4, 1, 2)}
            active={filtering}
            dimmed={!filterOn}
            label={`Filter${filterOn ? ' on' : filter.query.trim() ? ' off' : ''}: tap to write it, hold to switch it ${filterOn ? 'off' : 'on'}`}
            onTap={() => {
              setSorting(false)
              setFiltering(!fieldOpenAtPressRef.current)
            }}
            onHold={() => {
              setFiltering(false)
              togglePoolFilter()
            }}
          >
            <span className="fa-solid fa-filter" aria-hidden="true" />
          </TapHoldButton>
          {row4 === 'filter' ? <DashboardFilter style={at(4, 3, 8)} onClose={() => setFiltering(false)} /> : null}
          {row4 === 'sort' ? (
            <div className="soundkeeper-dock-sort" style={at(4, 3, 8)} role="group" aria-label="Play order">
              {PLAY_MODES.map(({ mode, label, icon }) => (
                <button
                  key={mode}
                  type="button"
                  className={`${CHIP}${playMode === mode ? ' is-active' : ''}`}
                  aria-label={label}
                  aria-pressed={playMode === mode}
                  onClick={() => {
                    nowPlaying.setPlayMode(mode)
                    setSorting(false)
                  }}
                >
                  <span className={`fa-solid ${icon}`} aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : null}
          <TapHoldButton
            hold="confirm"
            style={at(4, 11, 2)}
            active={sorting}
            dimmed={!narrowed}
            label={(sorting ? 'Close play order choices' : `Choose play order: ${currentPlayMode.label}`) + (narrowed ? `. Playing ${narrowing!.sources}: hold to play the whole pool` : '')}
            onTap={() => {
              setFiltering(false)
              setSorting((open) => !open)
            }}
            onHold={() => {
              if (narrowed) nowPlaying.clearPoolNarrowing?.()
            }}
          >
            <span className={`fa-solid ${currentPlayMode.icon}`} aria-hidden="true" />
          </TapHoldButton>
        </>
      )}

      {row4 === 'position' ? <SongProgress key={nowPlaying.song?.id ?? 'none'} style={at(4, 3, 8)} playing={musicPlaying} /> : null}
      <PoolSources sources={narrowing?.sources ?? ''} open={page === 'tags'} style={at(5, 1, 12)} />

      {presetsOpen ? (
        <div ref={presetRowRef} className="soundkeeper-dock-presets" role="group" aria-label="Play presets" onClickCapture={(event) => {
          // The click that ends the hold opening this row is not a choice.
          if (!swallowClickRef.current) return
          swallowClickRef.current = false
          event.preventDefault()
          event.stopPropagation()
        }} onPointerDownCapture={() => { swallowClickRef.current = false }}>
          {Array.from({ length: PLAY_PRESET_SLOTS }, (_, index) => {
            // Before the first read has answered, a slot is an inert chip in
            // its cell, so the row's geometry never waits on the read.
            if (!presetList) {
              return <button key={`slot-${index}`} type="button" className={`${CHIP} soundkeeper-dock-full`} style={at(6, 1 + 2 * index, 2, 2)} aria-label={`Preset ${index + 1}`} disabled />
            }
            const preset = presetList.presets[index]
            if (!preset) {
              return (
                <TapHoldButton
                  hold="confirm"
                  key={`slot-${index}`}
                  className="soundkeeper-dock-full"
                  style={at(6, 1 + 2 * index, 2, 2)}
                  active={false}
                  label={`Preset ${index + 1}, empty: tap to save the current settings here`}
                  onTap={() => writePreset(index)}
                  onHold={() => writePreset(index)}
                >
                  <span className="fa-solid fa-plus" aria-hidden="true" />
                </TapHoldButton>
              )
            }
            return (
              <TapHoldButton
                hold="commit"
                key={preset.id}
                className="soundkeeper-dock-full"
                style={at(6, 1 + 2 * index, 2, 2)}
                active={presetList.active === index}
                label={`Preset ${index + 1}: tap to select it, hold to save the current settings to it`}
                onTap={() => {
                  presetPort.recall(preset.id)
                  setDockFolds({ presets: false })
                }}
                onHold={() => writePreset(index)}
              >
                <PlayPresetFace preset={preset} row={playPresets} />
              </TapHoldButton>
            )
          })}
        </div>
      ) : (<>
        <button
          type="button"
          className={`${CHIP} soundkeeper-dock-full${visualizer.active ? ' is-active' : ''}`}
          style={at(bottom, 1, 2, 2)}
          aria-pressed={phone ? undefined : visualizer.active}
          aria-label={visualizer.active ? 'Leave the visualizer' : 'Start the visualizer'}
          onClick={visualizer.onToggle}
        >
          <span className="fa-solid fa-eye" aria-hidden="true" />
        </button>
        <TapHoldButton
          hold="confirm"
          className={phone ? '' : 'soundkeeper-dock-full'}
          style={phone ? at(bottom, 3, 2) : at(bottom, 3, 2, 2)}
          active={scheduleHeard}
          dimmed={!schedule}
          label={scheduleHeard
            ? 'Schedule playing: tap or hold to switch it off'
            : `Schedule ${schedule ? 'on' : 'off'}: hold to switch it ${schedule ? 'off' : 'on'}`}
          onTap={() => { if (scheduleHeard) onScheduleToggle() }}
          onHold={onScheduleToggle}
        >
          <span className="fa-solid fa-clock" aria-hidden="true" />
        </TapHoldButton>
        <SongStepButton direction={-1} playMode={playMode} style={at(bottom, 5, 1, split ? 1 : 2)} />
        <TapHoldButton
          hold="confirm"
          className="soundkeeper-dock-transport"
          style={at(bottom, 6, 2, split ? 1 : 2)}
          active={heard && !disconnected}
          label={disconnected
            ? 'Disconnected: tap to resume on the output available, hold for the play presets'
            : `${heard ? `Pause${timeLeftMs !== null ? `, ${remainingText(timeLeftMs)} left` : ''}` : 'Play'}: hold for the play presets`}
          onTap={() => { toggleMix(heard, onSoundscapeTransport, onPause) }}
          onHold={() => {
            swallowClickRef.current = true
            setDockFolds({ presets: true })
          }}
        >
          {disconnected
            ? <span className="fa-solid fa-link-slash" aria-hidden="true" />
            : heard && timeLeftMs !== null
              ? <CountdownFace ms={timeLeftMs} />
              : <span className={`fa-solid ${heard ? 'fa-pause' : 'fa-play'}`} aria-hidden="true" />}
        </TapHoldButton>
        <SongStepButton direction={1} playMode={playMode} style={at(bottom, 8, 1, split ? 1 : 2)} />
        {phone ? <>
        {timerButton(at(6, 9, 2))}
        {folds.bottom === 'soundstages' ? null : <button
          type="button"
          className={`${CHIP}${folds.bottom === 'layouts' ? ' is-active' : ''}`}
          style={at(7, 3, 2)}
          aria-pressed={folds.bottom === 'layouts'}
          aria-label={phone.layoutLabel}
          onClick={() => toggleDockBottom('layouts')}
        >
          {phone.layoutFace}
        </button>}
        {bottomChoices.map((choice, index) => <ChoiceChip key={choice.id} choice={choice} style={at(7, (folds.bottom === 'layouts' ? 5 : 3) + index)} />)}
        {folds.bottom === 'layouts' ? null : <button
          type="button"
          className={`${CHIP}${folds.bottom === 'soundstages' ? ' is-active' : ''}`}
          style={at(7, 9, 2)}
          aria-pressed={folds.bottom === 'soundstages'}
          aria-label={phone.stageLabel}
          onClick={() => toggleDockBottom('soundstages')}
        >
          {phone.stageFace}
        </button>}
        {phone.onInfoHold ? (
          <TapHoldButton className="soundkeeper-dock-info" style={at(6, 11, 2, 2)} active={phone.info}
            label={phone.info ? 'Close help. Hold for ThockQuest' : 'Help. Hold for ThockQuest'}
            hold="confirm" onTap={phone.onInfoToggle} onHold={phone.onInfoHold}>
            <span className="fa-solid fa-circle-info" aria-hidden="true" />
          </TapHoldButton>
        ) : <DockInfoButton active={phone.info} onToggle={phone.onInfoToggle} style={at(6, 11, 2, 2)} />}
        </> : (
          <div className="soundkeeper-dock-stages" style={at(bottom, 9, 4, 2)} role="group" aria-label="Soundstage">
          {stageChoices.map((choice) => <ChoiceChip key={choice.id} choice={choice} />)}
        </div>
        )}
      </>)}
    </div>
  )
}

/**
 * Owns the countdown's one-second clock, so only what shows the time left
 * re-renders each second: held in the app, it re-rendered every tab and the
 * glaze once a second for as long as a timer ran.
 */
export function CountdownDock({ countdown, render }: { countdown: { endsAtMs: number }; render: (timeLeftMs: number) => ReactElement }) {
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    if (countdown.endsAtMs < 0) return undefined
    const tick = window.setInterval(() => setClock(Date.now()), 1000)
    setClock(Date.now())
    return () => window.clearInterval(tick)
  }, [countdown.endsAtMs])
  return render(countdown.endsAtMs >= 0 ? countdown.endsAtMs - clock : -1)
}
