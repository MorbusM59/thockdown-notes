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
import { compactRemainingText, durationText, remainingText, type TimerSettings } from '../schedule/timer'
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
import { AudioOutputIcon } from './OutputPicker'
import { encodeTooltip } from '@thockdown/interaction/tooltipContent'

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
 * The song that plays, across the title field: its title (two lines while the
 * field has three rows, one when the filter or the sort row takes its third),
 * then "artist (album)" on one line. Tapping it brings the playing song into
 * view in the pool list, returning to that list if another pane is open
 * (dashboardPage.ts, PoolSongList.tsx). The pool list is the dashboard's
 * default pane, so this is a way back to it rather than a toggle, and is
 * never drawn as pressed.
 */
/**
 * The playing song's field. Tall (row 4 is the title's), it gives its third
 * line to `sources`, how the pool was built (shared/poolSources.ts): always,
 * even when it only names the sets (Joe, 2026-12-20), so the pool is named
 * where the reader looks for what plays. The desktop publishes no narrowing,
 * so its field has no third line.
 */
function SongName({ song, tall, sources, style, onOpenPool }: { song: MusicSongEntry | null; tall: boolean; sources: string | null; style: CSSProperties; onOpenPool: (songId: number | null) => void }) {
  const title = song ? songTitleText(song) : 'no song'
  const detail = song ? `${songArtistText(song)} (${songAlbumText(song)})` : null
  const shownSources = tall ? sources : null
  return (
    <div
      role="button"
      style={style}
      className={`options-curve-cell options-curve-display options-dock-entry-name soundkeeper-dock-song ui-btn${detail ? ' has-detail' : ''}${tall ? ' is-tall' : ''}`}
      aria-label={[title, detail, shownSources ? `playing ${shownSources}` : null].filter(Boolean).join(', ')}
      onClick={() => onOpenPool(song?.id ?? null)}
    >
      <span className="options-dock-entry-title">{title}</span>
      {detail ? <span className="options-dock-entry-detail">{detail}</span> : null}
      {shownSources ? <span className="options-dock-entry-detail soundkeeper-dock-sources">{shownSources}</span> : null}
    </div>
  )
}

/**
 * The song's position, between chips stepping to the previous and the next
 * song. It ticks as often as moves the thumb about a pixel (the song's length
 * over the track's width, between 50 ms and a second), so it glides rather
 * than jumping once a second. A drag shows where the finger is and seeks
 * once, on release; until the music reports a time near the seek, the thumb
 * stays where it was let go rather than snapping back. Keyed by the song, so
 * a new song starts with nothing held.
 */
function SongProgress({ row, playing, jumpSong }: { row: number; playing: boolean; jumpSong: (direction: -1 | 1) => void }) {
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
  return (<>
    <button type="button" className={CHIP} style={at(row, 1)} aria-label="Previous song" onClick={() => jumpSong(-1)}>
      <span className="fa-solid fa-chevron-left" aria-hidden="true" />
    </button>
    <div ref={trackRef} className="soundkeeper-dock-slider" style={at(row, 2, 10)} role="group" aria-label="Song position">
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
    <button type="button" className={CHIP} style={at(row, 12)} aria-label="Next song" onClick={() => jumpSong(1)}>
      <span className="fa-solid fa-chevron-right" aria-hidden="true" />
    </button>
  </>)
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
 * The pool filter's field, in the title field's third row while the filter is
 * on. Typing reaches the song list at once; Enter applies the filter to
 * playback and Escape clears it, and any other way out (a press elsewhere,
 * the field closing) puts back the filter that was applied (poolFilterDraft.ts).
 */
/**
 * The phone's filter field, open only while the filter is being written (a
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

/** A play preset's face (DashboardDock's preset row): the soundstage, the play order, the music and the soundscape, two by two. */
function PlayPresetFace({ preset, stageMark, sceneMark }: { preset: PlayPreset; stageMark: (id: string) => ReactNode; sceneMark: (id: string) => ReactNode }) {
  const order = PLAY_MODE_CHOICES.find((choice) => choice.mode === preset.playMode) ?? PLAY_MODE_CHOICES[0]!
  return (
    <span className="soundkeeper-preset-face" aria-hidden="true">
      <span>{stageMark(preset.stage)}</span>
      <span><span className={`fa-solid ${order.icon}`} /></span>
      <span className={preset.musicOn ? '' : 'is-dimmed'}><span className="fa-solid fa-compact-disc" /></span>
      <span className={preset.sceneOn ? '' : 'is-dimmed'}>{sceneMark(preset.scene)}</span>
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
 *   2-3    SONG SETS (2 x 2), the title field (8 wide), SOUNDSCAPES (2 x 2)
 *   4      FILTER and SORT under them; between them the title field's third
 *          row, or the filter's field while the filter is on, or the three
 *          play orders while Sort is open
 *   5      previous, the song's position, next
 *   6-7    phone: VISUALIZER (2 x 2, starts it), schedule over
 *          layouts, the PLAY button (4 x 2), timer over soundstages, info;
 *          desktop (no `phone`): VISUALIZER (2 x 2, a toggle), SCHEDULE (2 x 2), the PLAY
 *          button (4 x 2) and the six factory soundstages as a 3 x 2 grid
 *          (4 x 2), each half a row tall and three quarters of a cell wide
 *
 * Layouts and soundstages are toggles that give row 7 to their choices:
 * the play button shrinks to row 6, and row 7 holds the pressed toggle, as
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
 * On the phone a HOLD of play replaces rows 6 and 7 with the PLAY PRESETS
 * the car saves and recalls (playPresets.ts), six full buttons: a tap on a
 * preset selects it (what plays changes, nothing starts) and returns the
 * rows, a hold writes the current settings to it; a slot past the last
 * preset is a "+", written by a tap. A preset whose settings are the current
 * ones shows pressed. Its face is four icons, two by two: the soundstage,
 * the play order, the music (dimmed while out of the mix) and the
 * soundscape (dimmed while out of the mix). The back gesture returns the rows.
 *
 * The phone's AUDIO OUTPUT button shows the output media plays through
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
  /** The play presets a hold of play shows, and the marks of a preset's soundstage and soundscape by id. */
  playPresets: PlayPresetsPort
  stageMark: (id: string) => ReactNode
  sceneMark: (id: string) => ReactNode
}

export function DashboardDock({ page, onOpenPool, timeLeftMs, timer, onTimerToggle, stageChoices, phone, soundscape, soundscapeHeard, onSoundscapeTransport, onPause, soundscapeChannel, onSoundscapeChannel, soundscapeVolume, onSoundscapeVolume, onSoundscapeVolumeDragging, schedule, scheduleHeard, onScheduleToggle, visualizer }: {
  /** The dashboard's page (dashboardPage.ts), which the buttons opening one show as pressed. */
  page: DashboardPage
  onOpenPool: (songId: number | null) => void
  /** The timer's time left, in ms, or null without one (the play button shows it short, compactRemainingText). */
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
  const presetsOpen = phone !== undefined && folds.presets
  const playPresets = phone?.playPresets
  // The presets are read each time the row opens: the car saves and deletes them with the page away.
  useEffect(() => {
    if (!presetsOpen || !playPresets) return undefined
    let current = true
    setPresetList(null)
    void playPresets.read().then((list) => { if (current) setPresetList(list) }, () => {})
    return () => { current = false }
  }, [presetsOpen, playPresets])
  const writePreset = (index: number) => {
    if (!playPresets) return
    void playPresets.write(index).then(setPresetList, () => {})
  }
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
  // filter's field while it is on, else the title's third row. The desktop
  // filters from its search bar, so there row 4 is always the title's: its
  // chips are Mix and the order (DesktopPlayOrder).
  const row4 = !phone ? 'title' : sorting ? 'sort' : filtering ? 'filter' : 'title'
  const split = phone !== undefined && folds.bottom !== 'playback'
  const bottomChoices = !phone ? [] : folds.bottom === 'layouts' ? phone.layoutChoices : folds.bottom === 'soundstages' ? stageChoices : []
  const toggleMusicChannel = () => switchMusicChannel(!musicChannel, heard)
  // The timer's button: over the soundstage toggle on the phone, between the volumes on the desktop.
  const timerButton = (style: CSSProperties) => (
    <TapHoldButton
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
      <div className="soundkeeper-dock-slider" style={phone ? at(1, 1, 4) : at(1, 1, 5)}>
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
      </button> : timerButton(at(1, 6, 2))}
      {phone ? <button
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
      </button> : null}
      <div className="soundkeeper-dock-slider" style={phone ? at(1, 9, 4) : at(1, 8, 5)}>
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
      <SongName song={nowPlaying.song} tall={row4 === 'title'} sources={narrowing?.sources ?? null} style={at(2, 3, 8, row4 === 'title' ? 3 : 2)} onOpenPool={onOpenPool} />
      <TapHoldButton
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

      <SongProgress key={nowPlaying.song?.id ?? 'none'} row={5} playing={musicPlaying} jumpSong={nowPlaying.jumpSong} />

      {presetsOpen && phone ? (
        <div className="soundkeeper-dock-presets" style={{ gridArea: '6 / 1 / span 2 / span 12' }} role="group" aria-label="Play presets" onClickCapture={(event) => {
          // The click that ends the hold opening this row is not a choice.
          if (!swallowClickRef.current) return
          swallowClickRef.current = false
          event.preventDefault()
          event.stopPropagation()
        }} onPointerDownCapture={() => { swallowClickRef.current = false }}>
          {presetList ? Array.from({ length: PLAY_PRESET_SLOTS }, (_, index) => {
            const preset = presetList.presets[index]
            if (!preset) {
              return (
                <button key={`slot-${index}`} type="button" className={CHIP} aria-label={`Preset ${index + 1}: tap to save the current settings`} onClick={() => writePreset(index)}>
                  <span className="fa-solid fa-plus" aria-hidden="true" />
                </button>
              )
            }
            return (
              <TapHoldButton
                key={preset.id}
                active={presetList.active === index}
                label={`Preset ${index + 1}: tap to select it, hold to save the current settings to it`}
                onTap={() => {
                  phone.playPresets.recall(preset.id)
                  setDockFolds({ presets: false })
                }}
                onHold={() => writePreset(index)}
              >
                <PlayPresetFace preset={preset} stageMark={phone.stageMark} sceneMark={phone.sceneMark} />
              </TapHoldButton>
            )
          }) : null}
        </div>
      ) : (<>
        <button
          type="button"
          className={`${CHIP} soundkeeper-dock-full${visualizer.active ? ' is-active' : ''}`}
          style={at(6, 1, 2, 2)}
          aria-pressed={phone ? undefined : visualizer.active}
          aria-label={visualizer.active ? 'Leave the visualizer' : 'Start the visualizer'}
          onClick={visualizer.onToggle}
        >
          <span className="fa-solid fa-eye" aria-hidden="true" />
        </button>
        <TapHoldButton
          className={phone ? '' : 'soundkeeper-dock-full'}
          style={phone ? at(6, 3, 2) : at(6, 3, 2, 2)}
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
        <TapHoldButton
          className="soundkeeper-dock-transport"
          style={at(6, 5, 4, split ? 1 : 2)}
          active={heard && !disconnected}
          label={disconnected
            ? `Disconnected: tap to resume on the output available${phone ? ', hold for the play presets' : ''}`
            : `${heard ? `Pause${timeLeftMs !== null ? `, ${remainingText(timeLeftMs)} left` : ''}` : 'Play'}${phone ? ': hold for the play presets' : ''}`}
          onTap={() => { toggleMix(heard, onSoundscapeTransport, onPause) }}
          onHold={() => {
            if (!phone) return
            swallowClickRef.current = true
            setDockFolds({ presets: true })
          }}
        >
          {disconnected
            ? <span className="fa-solid fa-link-slash" aria-hidden="true" />
            : heard && timeLeftMs !== null
              ? <span className="soundkeeper-dock-transport-time" aria-hidden="true">{compactRemainingText(timeLeftMs)}</span>
              : <span className={`fa-solid ${heard ? 'fa-pause' : 'fa-play'}`} aria-hidden="true" />}
        </TapHoldButton>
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
        <DockInfoButton active={phone.info} onToggle={phone.onInfoToggle} style={at(6, 11, 2, 2)} />
        </> : (
          <div className="soundkeeper-dock-stages" style={at(6, 9, 4, 2)} role="group" aria-label="Soundstage">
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
