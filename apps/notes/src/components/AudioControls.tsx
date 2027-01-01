import { encodeTooltip } from '@thockdown/interaction/tooltipContent'
import { FADE_LONG_SEC } from '@thockdown/audio/fades'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { traceMediaKey } from '../dev/mediaKeyTrace'
import { tapTransport as runTransportTap } from './transportTap'
import { mixHeard, switchMusicChannel, switchSoundscapeChannel } from '@thockdown/visualizer/sound/mixTransport'

import type { MusicPoolFilter, MusicPoolQuery, MusicSet, MusicSongEntry, PlaylistSlot, PlaylistCountsResult } from '@thockdown/visualizer/shared/audioPlayer'
import type { PlayMode, PlayOrder } from '@thockdown/visualizer/shared/musicPool'
import { createPoolMatcher, EMPTY_POOL_FILTER, libraryChoiceFitsPlayMode, samePoolFilter, songAlbumText, songArtistText, songTitleText } from '@thockdown/visualizer/shared/audioPlayer'
import {
  AUDIO_GRID_COLUMNS,
  emptyPlaylistCounts,
  getNextActiveSlotsForSelection,
  type SetSelection,
  isFactoryMusicSet,
} from '@thockdown/visualizer/shared/audioPlayer'
import { activeSoundscape, applySoundscapePreset, nextSoundscapePreset, type SoundscapePreferences } from '@thockdown/soundscape/soundscape'
import {
  fromDisplayLevel,
  SOUND_LEVEL_MAX_DISPLAY,
  toDisplayLevel,
} from '@thockdown/soundscape/musicSoundOptions'
import {
  emptyPlayHistory,
  forgetSong,
  pushPlayed,
  stepBack,
} from '@thockdown/visualizer/shared/musicPlayHistory'
import {
  useHoldToAdjust,
  type HoldToAdjustKeyboardController,
} from '@thockdown/interaction/useHoldToAdjust'
import { openMusicLibrary } from '@thockdown/visualizer/library/musicLibraryView'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { reportFailure } from '@thockdown/audio/healthLog'
import { musicPlayerService, MissingFileError, resolveSeekPress } from '@thockdown/visualizer/sound/MusicPlayerService'
import { publishNowPlaying, type MusicAddSource, type SongTags, type SoundLevels } from '@thockdown/visualizer/sound/nowPlaying'
import { poolTagNames, sameTag, tagsIn, withPoolTag, type PoolTag } from '@thockdown/visualizer/shared/songTags'
import { poolSourcesText, type LibraryChoice } from '@thockdown/visualizer/shared/poolSources'
// Playback resumed from the previous session (the initialWasPlaying restore
// below) starts at silence behind a closed low-pass and ramps up over this span.
import { RESTORE_FADE_IN_SEC } from '@thockdown/soundscape/audioOutputBus'
import { armHold, HOLD_CONFIRM_MS, onPressLeave } from '@thockdown/interaction/holdTiming'
import { isTextEntryElement } from '@thockdown/interaction/focusOwnership'
import { beginBackgroundWork } from '@thockdown/interaction/backgroundWork'
import { songLabel as traceSong, tracePool } from '@thockdown/visualizer/sound/poolTrace'

/** Two routes (the media session's action, the window's keydown) answering one media-key press within this window are one press. */
const MEDIA_KEY_DEDUPE_MS = 400

const VISUALIZER_DOUBLE_PRESS_MS = 300
/** The desktop's native dialogs pick files or a folder, never both in one dialog: one add button each. */
const DESKTOP_ADD_SOURCES: readonly MusicAddSource[] = ['files', 'folder']
const SEEK_HOLD_DELAY_MS = 200
const SEEK_INTERVAL_MS = 100
const SEEK_HOLD_STEP = 0.05
const SEEK_CLICK_STEP = 0.2
/** How far the Music button's right click skips ahead. */
const MUSIC_SKIP_SEC = 4 * 60
/** Less than this left in the song, and the right click plays the next one. */
const MUSIC_SKIP_TO_NEXT_SEC = 6 * 60

type SeekDirection = 1 | -1

async function withMusicIndex<T>(index: () => Promise<T>): Promise<T> {
  const work = beginBackgroundWork('music-index')
  try {
    return await index()
  } finally {
    work.done()
  }
}




/** Latest playback snapshot, kept fresh by AudioControls for the parent to read on save. */
export interface MusicPlaybackSnapshot {
  songId: number | null
  positionSec: number
  wasPlaying: boolean
}

export interface AudioControlsProps {
  /** Whether fullscreen visualizer keyboard controls are active. */
  isVisualizerMode: boolean
  /** Enters or leaves the visualizer, as F5 does. */
  onToggleVisualizer: () => void
  /**
   * 0–1 volume for the music player. This is the LEVEL, not the audibility:
   * it keeps its value while muted (see `isMuted`) so unmuting restores it
   * without a separately remembered copy.
   */
  volume: number
  onVolumeChange: (value: number) => void
  /** Whether volume is currently silenced. The level above is left intact. */
  isMuted: boolean
  onMutedChange: (value: boolean) => void
  /** 0–1 reverb wet mix. Like `volume`, retained while bypassed. */
  reverbAmount: number
  onReverbAmountChange: (value: number) => void
  /** 0–1 reverb room size. */
  reverbRoom: number
  onReverbRoomChange: (value: number) => void
  /**
   * Whether reverb is bypassed. One switch behind two buttons: both the
   * reverb button and the room button toggle it and both show `fa-ban` while
   * it is on, because room size is meaningless with no wet signal.
   */
  isReverbBypassed: boolean
  onReverbBypassedChange: (value: boolean) => void
  /** Which set ids the LISTENER has toggled active: theirs throughout, also while a scheduled run is heard. */
  activeSlots: PlaylistSlot[]
  onActiveSlotsChange: (slots: PlaylistSlot[]) => void
  musicSets: MusicSet[]
  onMusicSetsChange: (sets: MusicSet[]) => void
  /** The pool's filter (the visualizer's fields): which songs of the active slots are picked. */
  poolFilter: MusicPoolFilter
  onPoolFilterChange: (filter: MusicPoolFilter) => void
  /** The tags every song in the pool carries, Thockdown Tags and the file's own (shared/songTags.ts). */
  poolTags: readonly PoolTag[]
  onPoolTagsChange: (tags: PoolTag[]) => void
  /** The library choice narrowing the pool (a pool list divider's artist, album or folder), or null. */
  libraryChoice: LibraryChoice | null
  onLibraryChoiceChange: (choice: LibraryChoice | null) => void
  /** The order the pool plays in (musicPool.ts's PlayMode). */
  playMode: PlayMode
  onPlayModeChange: (mode: PlayMode, order?: PlayOrder) => void
  /** The order kept while the mix plays (musicPool.ts's PlayOrder). */
  playOrder: PlayOrder
  /** Whether the music's channel is in the mix (the phone's model: the transport plays the channels that are in). */
  musicChannel: boolean
  onMusicChannelChange: (on: boolean) => void
  /**
   * Procedural ambience preferences. The player shows only the on/off switch
   * and the master volume (a wheel over that switch); everything else is in
   * the settings panel.
   */
  soundscapePreferences: SoundscapePreferences
  onSoundscapePreferencesChange: (preferences: SoundscapePreferences) => void
  /** The soundscape's CHANNEL switch (the phone's model, mixTransport.ts): off, the soundscape plays silent. */
  soundscapeChannel: boolean
  onSoundscapeChannelChange: (on: boolean) => void
  /** A scheduled run is what is heard: play/pause pauses it by switching the schedule off (docs/soundkeeper-session.md, P3). */
  scheduleHeard: boolean
  /**
   * The schedule entry heard now, or null. When it changes to another entry
   * while music plays (a run following a run, or a run taking over from a
   * timer) and the song leaves the pool, the next song comes in on a LONG
   * crossfade (docs/fades.md) instead of a cut.
   */
  scheduleEntryId: string | null
  /** The set that entry plays, or null when it plays no music (or no entry is heard). */
  scheduleSetId: PlaylistSlot | null
  /** The time constant the reverb mix glides on for this change (a schedule entry's soundstage coming in over a LONG crossfade); the player's own when absent. */
  settingGlideSec?: number
  onScheduleOff: () => void
  /** Opens Soundkeeper's Dashboard in the sidebar (the bar's last button). */
  onOpenDashboard: () => void
  /** DB id of the song that was last active in the previous session, if any. */
  initialSongId?: number | null
  /** Playback position (seconds) to resume the initial song at. */
  initialPositionSec?: number
  /** Whether the initial song was playing when the previous session ended. */
  initialWasPlaying?: boolean
  /**
   * Ref kept up to date with the current song id / position / playing state so
   * the parent can read a fresh snapshot whenever it persists app state,
   * without triggering a re-render on every position tick.
   */
  playbackStateRef?: React.MutableRefObject<MusicPlaybackSnapshot>
  /** The snapshot changed: a track change, a pause or a resume. Saved then, and on quit. */
  onPlaybackStateChange?: () => void
}

export const AudioControls = memo(function AudioControls({
  isVisualizerMode,
  onToggleVisualizer,
  volume,
  onVolumeChange,
  isMuted,
  onMutedChange,
  reverbAmount,
  onReverbAmountChange,
  reverbRoom,
  onReverbRoomChange,
  isReverbBypassed,
  onReverbBypassedChange,
  activeSlots,
  onActiveSlotsChange,
  musicSets,
  onMusicSetsChange,
  poolFilter,
  onPoolFilterChange,
  poolTags,
  onPoolTagsChange,
  libraryChoice,
  onLibraryChoiceChange,
  playMode,
  onPlayModeChange,
  playOrder,
  musicChannel,
  onMusicChannelChange,
  soundscapePreferences,
  onSoundscapePreferencesChange,
  soundscapeChannel,
  onSoundscapeChannelChange,
  scheduleHeard,
  scheduleEntryId,
  scheduleSetId,
  settingGlideSec,
  onScheduleOff,
  onOpenDashboard,
  initialSongId,
  initialPositionSec,
  initialWasPlaying,
  playbackStateRef,
  onPlaybackStateChange,
}: AudioControlsProps) {
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentSong, setCurrentSong] = useState<MusicSongEntry | null>(null)
  const [counts, setCounts] = useState<PlaylistCountsResult>(emptyPlaylistCounts)
  /** The counts as last read; null until the first read, when `counts` says nothing about the library. */
  const countsRef = useRef<PlaylistCountsResult | null>(null)
  const activeSlotsRef = useRef(activeSlots)
  activeSlotsRef.current = activeSlots
  // THE CUE: where a song that is not playing starts when it is next played.
  // It names its song, so a cue never moves another song that plays first.
  const cueRef = useRef<{ songId: number; positionSec: number } | null>(null)
  // Whether the listener's music plays, as of the last call that changed it:
  // read by whatever waits on the library and then acts (a render is too late).
  const isPlayingRef = useRef(false)
  const markPlaying = useCallback((playing: boolean) => {
    isPlayingRef.current = playing
    setIsPlaying(playing)
  }, [])

  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seekIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const isSeekScrubbing = useRef(false)
  const lastVisualizerSeekPressRef = useRef<{ direction: SeekDirection; atMs: number } | null>(null)
  const visualizerKeysDownRef = useRef(new Set<string>())
  // Written at once by setPoolFilter too, so a song chosen in the same
  // gesture that committed a filter is looked up in that filter's pool.
  const filterRef = useRef(poolFilter)
  filterRef.current = poolFilter
  const tagsRef = useRef(poolTags)
  tagsRef.current = poolTags
  const choiceRef = useRef(libraryChoice)
  choiceRef.current = libraryChoice
  // EVERY SONG'S THOCKDOWN TAGS (shared/songTags.ts), read from the library at
  // start and after every change to them or to the songs (`counts`), and
  // published as NowPlaying's songTags.
  const [songTagPairs, setSongTagPairs] = useState<Array<[number, string[]]> | null>(null)
  const setSongTags = useCallback((songId: number, tags: readonly string[]) => {
    void window.thockdownAudioPlayer?.setSongTags(songId, [...tags]).then(setSongTagPairs)
  }, [])
  useEffect(() => {
    if (countsRef.current === null) return
    // The same tags keep their identity: new ones make every list read the pool again.
    void window.thockdownAudioPlayer?.getSongTags().then((next) => {
      setSongTagPairs((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    })
  }, [counts])
  const songTags = useMemo<SongTags | null>(() => {
    if (songTagPairs === null) return null
    const bySong = new Map<number, readonly string[]>(songTagPairs)
    return { bySong, library: tagsIn(bySong.values()), setTags: setSongTags }
  }, [songTagPairs, setSongTags])
  const playModeRef = useRef(playMode)
  playModeRef.current = playMode
  // THE POOL PLAYBACK READS, asked for at the moment it is needed: the
  // listener's own (their sets, filter, tags and library choice), or while a
  // scheduled run is heard that run's set and nothing else, whatever they have
  // chosen (docs/soundkeeper-session.md, R2; the phone's `poolCatalog`).
  // Everything the listener CHANGES is their own pool, which is also the one
  // published: a change made during a run is heard once the run ends.
  const scheduleRef = useRef({ heard: scheduleHeard, setId: scheduleSetId })
  scheduleRef.current = { heard: scheduleHeard, setId: scheduleSetId }
  const playedPool = useCallback((): MusicPoolQuery & { slots: PlaylistSlot[]; mode: PlayMode } => {
    const mode = playModeRef.current
    const { heard, setId } = scheduleRef.current
    if (heard) return { slots: setId === null ? [] : [setId], filter: EMPTY_POOL_FILTER, tags: [], mode, choice: null }
    return { slots: activeSlotsRef.current, filter: filterRef.current, tags: [...tagsRef.current], mode, choice: choiceRef.current }
  }, [])
  // That query as the Pool log names it (poolTrace.ts).
  const poolQueryText = () => {
    const { slots, mode, choice, filter, tags } = playedPool()
    return `sets ${JSON.stringify(slots)}, order ${mode}, choice ${JSON.stringify(choice)}, filter ${filter?.enabled ? JSON.stringify(filter.query) : 'off'}, tags ${JSON.stringify(tags)}`
  }

  const currentSongRef = useRef<MusicSongEntry | null>(null)

  // Back-stack of what has been played, so the rewind button's right-click can
  // walk backwards more than one song. A ref, not state: nothing renders from
  // it (the buttons look the same whether or not a previous song exists), and
  // it is written from async playback paths where a stale closure would lose
  // entries. Session-scoped -- a restart starts a fresh tally, with the
  // restored song as its first entry.
  const historyRef = useRef(emptyPlayHistory())

  // THE TOP OF THE POOL STANDS IN FOR NO SONG (the phone's mobileMusicPlayer.ts,
  // `shownSongEntry`, states the same rule): with no current song, the song the
  // next play starts is shown, and NEXT goes on from it. Never the current
  // song: nothing is cued, and a changed pool shows its new top.
  const [poolTop, setPoolTop] = useState<MusicSongEntry | null>(null)
  const poolTopRef = useRef<MusicSongEntry | null>(null)
  /** What play starts from nothing: the pool's next pick with no song left, which moves nothing in the queue. */
  const readPoolTop = useCallback(async () => await window.thockdownAudioPlayer?.nextSong(playedPool(), null) ?? null, [playedPool])
  /** The saved song whose lookup has ended, found or not; until then the pool's top is not shown in its place. */
  const [restoredSongId, setRestoredSongId] = useState<number | null>(null)
  const isRestoring = initialSongId != null && restoredSongId !== initialSongId

  // Guards the song-crossing that a scrub past either end of a track triggers.
  // The scrub interval keeps firing every 100 ms while the crossing's load is
  // still in flight, and without this each of those ticks would start its own
  // crossing and race the others to set the current song.
  const isCrossingSongRef = useRef(false)

  // AN EMPTY SET IS NEVER ACTIVE, and a set becomes active when its first
  // song arrives. Every change to a set's songs ends in a count refresh, so
  // the rule is applied here, against the counts before and after, and
  // nowhere else. The first read (on mount) has no "before": it only takes
  // the empty sets out of what the last session left active.
  const onActiveSlotsChangeRef = useRef(onActiveSlotsChange)
  onActiveSlotsChangeRef.current = onActiveSlotsChange
  const refreshCountsRef = useRef(async () => {
    const c = await window.thockdownAudioPlayer?.getPlaylistCounts()
    if (!c) return
    const before = countsRef.current
    countsRef.current = c
    setCounts(c)
    const active = activeSlotsRef.current
    const filled = before
      ? (Object.keys(c).map(Number) as PlaylistSlot[]).filter((slot) => (c[slot] ?? 0) > 0 && (before[slot] ?? 0) === 0 && !active.includes(slot))
      : []
    const next = [...active.filter((slot) => (c[slot] ?? 0) > 0), ...filled]
    if (next.length === active.length && next.every((slot, index) => slot === active[index])) return
    activeSlotsRef.current = next
    onActiveSlotsChangeRef.current(next)
  })

  // Sync player config whenever props change. The mute/bypass flags are
  // resolved into the graph's numbers HERE and nowhere else: the service keeps
  // taking plain 0-1 config and knows nothing about toggles, so every one of
  // its own uses of config.volume (the scrub dim, the resume-from-pause gain
  // restore, the fade-in ramp) stays silent while muted without any of them
  // needing to learn about mute.
  const settingGlideSecRef = useRef(settingGlideSec)
  settingGlideSecRef.current = settingGlideSec
  const effectiveVolume = isMuted ? 0 : volume
  const effectiveReverbAmount = isReverbBypassed ? 0 : reverbAmount
  useEffect(() => {
    musicPlayerService.setConfig({
      volume: effectiveVolume,
      reverbAmount: effectiveReverbAmount,
      reverbRoom,
    }, settingGlideSecRef.current)
  }, [effectiveVolume, effectiveReverbAmount, reverbRoom])

  // Refresh playlist counts on mount, and once songs have had their tags read
  // again: new counts are what the pool's lists read the pool afresh on.
  useEffect(() => {
    void refreshCountsRef.current()
    return window.thockdownAudioPlayer?.onTagsRead(() => { void refreshCountsRef.current() })
  }, [])

  // Keep currentSongRef in sync so the onEnded closure can read it without going stale.
  useEffect(() => {
    currentSongRef.current = currentSong
  }, [currentSong])

  // Register "song ended" → auto-advance (the song ended goes back into the queue there).
  useEffect(() => {
    musicPlayerService.onEnded(() => {
      tracePool(() => `next asked by: song ended (${traceSong(currentSongRef.current)})`)
      void advanceToNextSong()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------------- helpers

  /** Where in a track playback should begin, when not at the very start. */
  type StartPosition = { fromStart: number } | { fromEnd: number } | { fromFraction: number }

  /**
   * Start a song and put the player's state behind it.
   *
   * `recordInHistory` is false only when the caller has already moved the
   * back-stack cursor itself (walking backwards); recording there would
   * truncate the very entries being walked.
   */
  const playSong = useCallback(async (
    song: MusicSongEntry,
    options: { position?: StartPosition; recordInHistory?: boolean; crossfadeSec?: number } = {},
  ) => {
    setCurrentSong(song)
    cueRef.current = null
    await musicPlayerService.play(song.filePath, options.crossfadeSec)
    if (options.recordInHistory !== false) {
      historyRef.current = pushPlayed(historyRef.current, song.id)
    }
    const { position } = options
    if (position && 'fromStart' in position) {
      musicPlayerService.setCurrentTime(position.fromStart)
    } else if (position && 'fromEnd' in position) {
      await musicPlayerService.setCurrentTimeFromEnd(position.fromEnd)
    } else if (position && 'fromFraction' in position) {
      await musicPlayerService.setCurrentTimeFraction(position.fromFraction)
    }
    // play() restores gain to the configured volume (it has to, for the
    // resume-from-pause case), which would undo the scrub dim mid-gesture --
    // so a crossing that happens during a hold re-applies it.
    if (isSeekScrubbing.current) musicPlayerService.beginScrub()
    markPlaying(true)
  }, [markPlaying])

  /**
   * A song that failed to start: dropped from the database and the tally
   * only if its file is gone (the main process checks); a song whose file is
   * there stays, and only this attempt is skipped. True when it was dropped.
   */
  const purgeMissingSong = useCallback(async (songId: number): Promise<boolean> => {
    const purged = await window.thockdownAudioPlayer?.purgeSong(songId) ?? false
    tracePool(() => `purge #${songId}: ${purged ? 'REMOVED (file gone)' : 'kept (file there or out of reach)'}`)
    if (!purged) {
      reportFailure('music', `song ${songId} could not be played; its file is there or out of reach (a drive that is not connected), so it was kept`)
      return false
    }
    reportFailure('music', `song ${songId} could not be played and was removed from the library: its file is gone`)
    historyRef.current = forgetSong(historyRef.current, songId)
    await refreshCountsRef.current()
    return true
  }, [])

  /**
   * NEXT (`shared/musicPool.ts`'s `advance`): the song playing is left, going
   * back into the queue by its favorability whether it ended or the listener
   * moved on, and the song now at the queue's head plays (in folder or artist
   * order, the song after it). `failed` is a song that has just failed to
   * start: it is the one left, and is dropped from the library if its file is
   * gone, but only once the song after it is known, because a song that is
   * gone has no place in the order to go on from. `skippedId` is the pool's
   * top shown with no current song, left by a press of next.
   */
  const advanceToNextSong = useCallback(async (
    { startAtSec = 0, crossfadeSec = 0, failed = null, skippedId = null }: { startAtSec?: number; crossfadeSec?: number; failed?: MusicSongEntry | null; skippedId?: number | null } = {},
  ) => {
    // Safety limit on a pool whose songs all fail (a drive that is unplugged).
    const MAX_ATTEMPTS = 50
    const failedIds = new Set<number>()
    let failedId = failed?.id ?? null
    let leftId = failedId ?? currentSongRef.current?.id ?? skippedId
    const goneIds = new Set<number>()
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (failedId !== null) failedIds.add(failedId)
      let next = await window.thockdownAudioPlayer?.nextSong(playedPool(), leftId) ?? null
      // A favoured song returns to the queue ahead of others not tried yet, and
      // two of them would take turns for ever: the first one not tried is next.
      if (next && failedIds.has(next.id)) {
        const pool = await window.thockdownAudioPlayer?.getPool(playedPool()) ?? []
        const untried = pool.find((song) => !failedIds.has(song.id))
        if (!untried) break
        next = await window.thockdownAudioPlayer?.chooseSong(playedPool(), next.id, untried.id) ?? null
      }
      tracePool(() => `next (attempt ${attempt}, left #${leftId ?? '-'}, ${poolQueryText()}): ${traceSong(next)}`)
      if (failedId !== null && await purgeMissingSong(failedId)) goneIds.add(failedId)
      if (!next) {
        // An empty pool (no active set, a filter nothing matches) pauses with the song
        // kept, from its beginning: the next play starts it again (Joe, 2026-12-17).
        // A song just dropped from the library is not kept.
        const kept = currentSongRef.current && !goneIds.has(currentSongRef.current.id) ? currentSongRef.current : null
        setCurrentSong(kept)
        cueRef.current = kept ? { songId: kept.id, positionSec: 0 } : null
        musicPlayerService.pause()
        markPlaying(false)
        return
      }
      if (next.id === currentSongRef.current?.id && next.filePath === musicPlayerService.filePath) {
        // A pool of one: next is this song from its start again.
        if (musicPlayerService.isPlaying) {
          await musicPlayerService.seekWithFade(startAtSec)
          return
        }
        // Paused part-way; a song that ENDED starts again by itself, with no fade.
        if (!isPlayingRef.current) musicPlayerService.setCurrentTime(startAtSec)
      }
      try {
        await playSong(next, startAtSec > 0 ? { position: { fromStart: startAtSec }, crossfadeSec } : { crossfadeSec })
        return
      } catch (err) {
        // Non-file-missing error (e.g. AbortError from rapid pause): surface it.
        if (!(err instanceof MissingFileError)) throw err
        musicPlayerService.stop()
        leftId = failedId = next.id
      }
    }

    // Nothing in the pool can be played — give up.
    if (failedId !== null) await purgeMissingSong(failedId)
    musicPlayerService.stop()
    markPlaying(false)
    setCurrentSong(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poolQueryText only words the trace, from refs
  }, [playSong, purgeMissingSong, playedPool, markPlaying])

  /**
   * Walk one song back through the tally. Returns false when there is nothing
   * behind the current song, so callers can leave the playhead where it is
   * rather than inventing a destination.
   *
   * Songs purged since they were played are skipped over rather than treated
   * as the end of the road -- the loop keeps stepping back past them, which is
   * what a listener means by "the one before this". Where every song behind
   * failed to start, the song they interrupted, which `stepBackTo` put behind
   * them in the queue, plays on.
   */
  const playPreviousSong = useCallback(async (position?: StartPosition): Promise<boolean> => {
    let failed: MusicSongEntry | null = null
    for (;;) {
      const step = stepBack(historyRef.current)
      if (!step) {
        if (failed === null) return false
        await advanceToNextSong({ failed })
        return true
      }
      if (failed !== null) await purgeMissingSong(failed.id)
      failed = null

      const song = await window.thockdownAudioPlayer?.getSongById(step.songId)
      if (!song) {
        historyRef.current = forgetSong(historyRef.current, step.songId)
        continue
      }

      // The interrupted song goes to the queue's head and the one gone back
      // to in front of it, so NEXT returns to the interrupted song.
      await window.thockdownAudioPlayer?.stepBackTo(playedPool(), currentSongRef.current?.id ?? null, song.id)
      // Commit the cursor move before playing, so playSong does not re-record
      // (and thereby truncate) the entries being walked.
      historyRef.current = step.history
      try {
        await playSong(song, { position, recordInHistory: false })
        return true
      } catch (err) {
        if (!(err instanceof MissingFileError)) throw err
        musicPlayerService.stop()
        failed = song
      }
    }
  }, [playSong, purgeMissingSong, advanceToNextSong, playedPool])

  // ---------------------------------------------------------------- restore last session

  // Restore the last-played song (paused, cued at its saved position) once the
  // parent finishes loading app state and supplies a real id. initialSongId
  // only ever transitions from null/undefined to a number once, so this runs
  // a single time per app launch.
  useEffect(() => {
    if (initialSongId == null) return
    let cancelled = false
    void (async () => {
      const song = await window.thockdownAudioPlayer?.getSongById(initialSongId)
      if (cancelled) return
      setRestoredSongId(initialSongId)
      if (!song) return
      cueRef.current = { songId: song.id, positionSec: initialPositionSec ?? 0 }
      setCurrentSong(song)
      // Seed the tally with the restored song, so it is the floor a rewind
      // walks back to rather than a gap before the first song of this session.
      historyRef.current = pushPlayed(historyRef.current, song.id)
      if (initialWasPlaying) {
        try {
          await musicPlayerService.play(song.filePath)
          musicPlayerService.beginFadeIn(RESTORE_FADE_IN_SEC)
          if (initialPositionSec) musicPlayerService.setCurrentTime(initialPositionSec)
          cueRef.current = null
          markPlaying(true)
        } catch {
          // Playback may be refused this early (no user gesture yet). Leave
          // the song cued up and paused rather than treating it as missing.
          musicPlayerService.stop()
        }
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSongId])

  // The parent-owned snapshot follows the moments the position is saved at:
  // a track change and a pause (and a resume, which is the same effect). In
  // between, a save reads the live position itself (App's snapshot), so
  // nothing has to keep the position fresh while a track plays.
  const onPlaybackStateChangeRef = useRef(onPlaybackStateChange)
  onPlaybackStateChangeRef.current = onPlaybackStateChange
  useEffect(() => {
    if (!playbackStateRef) return
    playbackStateRef.current.songId = currentSong?.id ?? null
    playbackStateRef.current.wasPlaying = isPlaying
    // A cued song has no position in the player yet; neither has a song still being opened.
    const cue = cueRef.current
    playbackStateRef.current.positionSec = currentSong === null ? 0
      : cue?.songId === currentSong.id ? cue.positionSec
      : musicPlayerService.filePath === currentSong.filePath ? musicPlayerService.currentTime : 0
    onPlaybackStateChangeRef.current?.()
  }, [playbackStateRef, currentSong, isPlaying])

  // ---------------------------------------------------------------- play / stop

  const pauseMusic = useCallback((fadeSec?: number) => {
    // Music on its way out over a long fade is no longer playing, but a pause still silences it now.
    if (!isPlayingRef.current && !musicPlayerService.isFadingOut) return
    musicPlayerService.pause(fadeSec)
    markPlaying(false)
  }, [markPlaying])

  const handlePlayToggle = useCallback(async () => {
    if (isPlayingRef.current) {
      pauseMusic()
      return
    }
    const song = currentSong
    // A run plays its own set: a song outside it, left cued by the listener, is not resumed.
    if (!song || (scheduleRef.current.heard && !createPoolMatcher(playedPool())(song))) {
      await advanceToNextSong()
      return
    }
    try {
      // Resume the current song, from its cue where it has one.
      const cue = cueRef.current
      await musicPlayerService.play(song.filePath)
      if (cue?.songId === song.id) musicPlayerService.setCurrentTime(cue.positionSec)
      cueRef.current = null
      markPlaying(true)
    } catch (err) {
      if (!(err instanceof MissingFileError)) throw err
      // Its file is gone or out of reach since it was last played: on to the next.
      musicPlayerService.stop()
      await advanceToNextSong({ failed: song })
    }
  }, [currentSong, advanceToNextSong, playedPool, pauseMusic, markPlaying])

  // ---------------------------------------------------------------- seeking
  // The visualizer's arrow keys (below) seek and scrub:
  //   press             seek 20% of the track that way
  //   double press      change song that way (see jumpSong)
  //   hold              scrub 5% per 100 ms after a 200 ms delay
  // A scrub that runs off either end of the track carries the overshoot into
  // the neighbouring song rather than stalling against the file boundary, so a
  // held rewind walks backwards through the tally continuously.

  /**
   * Seek within the current track, continuing into the next or previous song
   * with whatever the track could not absorb.
   *
   * The forward crossing is deliberately the same path a song ending takes,
   * because running off the end of a track IS that track finishing as far as
   * the queue is concerned.
   */
  const seekBy = useCallback(async (fraction: number) => {
    const overshootSec = musicPlayerService.seek(fraction)
    if (overshootSec === 0) return
    // A crossing is already loading; this tick's overshoot belongs to the track
    // being left behind, so dropping it is correct rather than merely safe.
    if (isCrossingSongRef.current) return

    isCrossingSongRef.current = true
    try {
      if (overshootSec > 0) {
        await advanceToNextSong({ startAtSec: overshootSec })
      } else {
        // No previous song: the playhead stays pinned at 0, which is where
        // seek() already left it.
        await playPreviousSong({ fromEnd: -overshootSec })
      }
    } finally {
      isCrossingSongRef.current = false
    }
  }, [advanceToNextSong, playPreviousSong])

  /**
   * Right-click, media keys and the visualizer's repeated arrow press all use
   * this command: forward is NEXT, back walks the history of what played.
   */
  const jumpSong = useCallback(async (direction: SeekDirection) => {
    if (isCrossingSongRef.current) return
    isCrossingSongRef.current = true
    try {
      if (direction > 0) {
        tracePool(() => 'next asked by: next pressed')
        await advanceToNextSong({ skippedId: poolTopRef.current?.id ?? null })
      }
      else await playPreviousSong()
    } finally {
      isCrossingSongRef.current = false
    }
  }, [advanceToNextSong, playPreviousSong])

  /**
   * Play a song chosen from the pool (the visualizer's song list, a song
   * clicked in the Music Library): it goes to the queue's head and the song
   * that was playing back in as NEXT would put it, every other song keeping
   * its place (`shared/musicPool.ts`'s `choose`). A song the pool does not
   * hold (the filter leaves it out; it is of the listener's own sets while a
   * scheduled run is heard) is played as given: the song playing belongs to
   * the pool while it plays, and the next song comes from the pool as usual.
   */
  const playFromPool = useCallback(async (id: number) => {
    if (isCrossingSongRef.current || currentSongRef.current?.id === id) return
    isCrossingSongRef.current = true
    try {
      const song = await window.thockdownAudioPlayer?.chooseSong(playedPool(), currentSongRef.current?.id ?? null, id)
        ?? await window.thockdownAudioPlayer?.getSongById(id)
      tracePool(() => `pick #${id} (playing ${traceSong(currentSongRef.current)}, ${poolQueryText()}): ${traceSong(song)}`)
      if (!song) return
      try {
        await playSong(song)
      } catch (err) {
        if (!(err instanceof MissingFileError)) throw err
        musicPlayerService.stop()
        tracePool(() => `next asked by: a picked song failed (${traceSong(song)})`)
        await advanceToNextSong({ failed: song })
      }
    } finally {
      isCrossingSongRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poolQueryText only words the trace, from refs
  }, [playSong, advanceToNextSong, playedPool])

  const startSeekHold = useCallback((direction: SeekDirection) => {
    seekTimerRef.current = setTimeout(() => {
      seekTimerRef.current = null
      lastVisualizerSeekPressRef.current = null
      isSeekScrubbing.current = true
      musicPlayerService.beginScrub()
      void seekBy(direction * SEEK_HOLD_STEP)
      seekIntervalRef.current = setInterval(() => {
        void seekBy(direction * SEEK_HOLD_STEP)
      }, SEEK_INTERVAL_MS)
    }, SEEK_HOLD_DELAY_MS)
  }, [seekBy])

  const stopSeekScrub = useCallback(() => {
    if (seekTimerRef.current) {
      clearTimeout(seekTimerRef.current)
      seekTimerRef.current = null
    }
    if (seekIntervalRef.current) {
      clearInterval(seekIntervalRef.current)
      seekIntervalRef.current = null
    }
    if (isSeekScrubbing.current) {
      musicPlayerService.endScrub()
    }
    isSeekScrubbing.current = false
  }, [])



  /**
   * A 20% press. Unlike the scrub above this never carries a leftover into the
   * neighbouring song -- resolveSeekPress turns a press that cannot complete
   * inside the track into a landmark instead, and this plays whichever one it
   * named. See that function for why the two gestures differ.
   */
  const handleSeekActivate = useCallback(async (direction: SeekDirection) => {
    if (isSeekScrubbing.current || isCrossingSongRef.current) return

    const outcome = resolveSeekPress(
      musicPlayerService.currentTime,
      musicPlayerService.currentDurationSec,
      direction * SEEK_CLICK_STEP,
    )

    if (outcome.kind === 'within') {
      await musicPlayerService.seekWithFade(outcome.timeSec)
      return
    }
    if (outcome.kind === 'restart') {
      await musicPlayerService.seekWithFade(0)
      return
    }

    isCrossingSongRef.current = true
    try {
      if (outcome.kind === 'next-song') {
        await advanceToNextSong()
        return
      }
      // No song behind this one: fall back to restarting, so the press still
      // does the nearest thing it can rather than nothing at all.
      const moved = await playPreviousSong({ fromFraction: outcome.entryFraction })
      if (!moved) musicPlayerService.setCurrentTime(0)
    } finally {
      isCrossingSongRef.current = false
    }
  }, [advanceToNextSong, playPreviousSong])


  // ---------------------------------------------------------------- playlist buttons

  /** Change the activated sets; the pool-following effect below moves on from a song the change leaves out. */
  const selectSlot = useCallback(async (slot: PlaylistSlot, selection: SetSelection) => {
    // An empty set cannot be active (see refreshCountsRef).
    if ((countsRef.current?.[slot] ?? 0) === 0) return
    const next = getNextActiveSlotsForSelection(activeSlotsRef.current, slot, selection)
    activeSlotsRef.current = next
    onActiveSlotsChange(next)
  }, [onActiveSlotsChange])

  /**
   * THE POOL IS WHAT PLAYS, at once (the phone's MusicRenderer.followPool
   * states the same rule): while music plays, a change that leaves the song
   * playing out of the pool (its set deactivated, the filter, the song
   * removed) moves on to the pool's next pick. Paused, such a song is let go,
   * so the next play picks from the pool; nothing starts. AN EMPTY POOL
   * changes nothing: the song plays to its end, where advanceToNextSong
   * pauses with it kept (Joe, 2026-12-17). Except a scheduled run's: the run
   * owns all sound (docs/soundkeeper-session.md, R2), so a run whose set is
   * empty is silent rather than carrying on with what played before it.
   */
  const currentSongSetIds = currentSong?.setIds
  const scheduleEntryIdRef = useRef(scheduleEntryId)
  useEffect(() => {
    const previousEntryId = scheduleEntryIdRef.current
    scheduleEntryIdRef.current = scheduleEntryId
    // Keyed on what can change membership (the sets, the filter, the song's own sets, the counts), not on the
    // song: a song chosen from outside the pool plays until the pool next changes.
    const song = currentSongRef.current
    if (!song) return
    const query = playedPool()
    // The song's tags as they are now: the entry playing was read before any edit since.
    const customTags = songTags ? [...songTags.bySong.get(song.id) ?? []] : song.customTags
    if (createPoolMatcher(query)({ ...song, customTags })) return
    void (async () => {
      const isPoolEmpty = await window.thockdownAudioPlayer?.poolIsEmpty(query) ?? true
      // Read now: the pause that comes with a run's end falls between the change and this answer.
      const playing = isPlayingRef.current
      const stillPlaying = currentSongRef.current?.id === song.id
      tracePool(() => `follow: ${traceSong(song)} (artist ${JSON.stringify(song.artist)}, album ${JSON.stringify(song.album)}) is outside the pool (${poolQueryText()}); pool ${isPoolEmpty ? 'empty: nothing done' : !stillPlaying ? 'song changed meanwhile: nothing done' : playing ? 'moving on' : 'letting it go (paused)'}`)
      if (!stillPlaying) return
      if (isPoolEmpty) {
        if (scheduleRef.current.heard) pauseMusic(FADE_LONG_SEC)
        return
      }
      if (playing) {
        await advanceToNextSong({ crossfadeSec: scheduleEntryId !== null && scheduleEntryId !== previousEntryId ? FADE_LONG_SEC : 0 })
        return
      }
      // The top of the pool is read first, so it takes the song's place in one frame.
      const top = await readPoolTop()
      if (currentSongRef.current?.id !== song.id) return
      if (isPlayingRef.current) {
        await advanceToNextSong()
        return
      }
      musicPlayerService.stop()
      setPoolTop(top)
      setCurrentSong(null)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the song is read, not watched (above); the pool's parts are watched, and read through playedPool
  }, [activeSlots, poolFilter, poolTags, libraryChoice, songTags, currentSongSetIds, counts, advanceToNextSong, playedPool, readPoolTop, pauseMusic, scheduleEntryId, scheduleSetId, scheduleHeard])

  const addPathsToMusicSet = useCallback(async (slot: PlaylistSlot, paths: string[]): Promise<boolean> => {
    if (paths.length === 0) return false
    const indexedCount = await withMusicIndex(async () => window.thockdownAudioPlayer?.addPaths(slot, paths))
    if (!indexedCount) return false
    await refreshCountsRef.current()
    return true
  }, [])

  const addToMusicSet = useCallback(async (slot: PlaylistSlot, source: MusicAddSource): Promise<boolean> => {
    if (source === 'files') {
      const files = await window.thockdownAudioPlayer?.pickFiles()
      if (!files || files.length === 0) return false
      await withMusicIndex(async () => window.thockdownAudioPlayer?.addSongs(slot, files))
      await refreshCountsRef.current()
      return true
    }

    const folder = await window.thockdownAudioPlayer?.pickFolder()
    if (!folder) return false
    const indexedCount = await withMusicIndex(async () => window.thockdownAudioPlayer?.addFolder(slot, folder))
    if (!indexedCount) return false
    await refreshCountsRef.current()
    return true
  }, [])





  /** The song playing carries its sets as they were when it was read: it is told of one it has been taken out of. */
  const leaveSongSet = useCallback((slot: PlaylistSlot) => {
    setCurrentSong((song) => (song?.setIds.includes(slot) ? { ...song, setIds: song.setIds.filter((setId) => setId !== slot) } : song))
  }, [])

  /**
   * Take a set that has lost its songs (purged or deleted) out of the
   * activated sets and refresh the counts.
   */
  const leaveSet = useCallback(async (slot: PlaylistSlot) => {
    const nextActiveSlots = activeSlotsRef.current.filter((activeSlot) => activeSlot !== slot)
    activeSlotsRef.current = nextActiveSlots
    onActiveSlotsChange(nextActiveSlots)
    leaveSongSet(slot)
    await refreshCountsRef.current()
  }, [onActiveSlotsChange, leaveSongSet])

  /** Songs out of one set; the song playing follows the pool like any other change. */
  const removeFromMusicSet = useCallback(async (slot: PlaylistSlot, songIds: number[]) => {
    await window.thockdownAudioPlayer?.removeFromSet(slot, songIds)
    await refreshCountsRef.current()
    if (currentSongRef.current && songIds.includes(currentSongRef.current.id)) leaveSongSet(slot)
  }, [leaveSongSet])

  const purgeMusicSet = useCallback(async (slot: PlaylistSlot) => {
    const audioPlayer = window.thockdownAudioPlayer
    if (!audioPlayer) {
      console.error('[music-sets] cannot purge a set without the audio player bridge')
      return
    }
    await audioPlayer.clearPlaylist(slot)
    await leaveSet(slot)
  }, [leaveSet])




  const createMusicSet = useCallback(async (): Promise<PlaylistSlot | null> => {
    const audioPlayer = window.thockdownAudioPlayer
    if (!audioPlayer) {
      console.error('[music-sets] cannot create a set without the audio player bridge')
      return null
    }
    const next = await audioPlayer.createMusicSet()
    onMusicSetsChange(next)
    // A new set is appended (databaseService.ts's createMusicSet), so it is the last.
    return next.at(-1)?.slot ?? null
  }, [onMusicSetsChange])

  const renameMusicSet = useCallback(async (slot: PlaylistSlot, name: string) => {
    const nextName = name.trim().slice(0, 64)
    if (!nextName) return
    const audioPlayer = window.thockdownAudioPlayer
    if (!audioPlayer) {
      throw new Error('The audio player is unavailable.')
    }
    onMusicSetsChange(await audioPlayer.renameMusicSet(slot, nextName))
  }, [onMusicSetsChange])

  const setMusicSetIcon = useCallback(async (slot: PlaylistSlot, icon: string | null) => {
    const audioPlayer = window.thockdownAudioPlayer
    if (!audioPlayer) return
    onMusicSetsChange(await audioPlayer.setMusicSetIcon(slot, icon))
  }, [onMusicSetsChange])

  const reorderMusicSets = useCallback(async (draggedSlot: PlaylistSlot, targetSlot: PlaylistSlot) => {
    const audioPlayer = window.thockdownAudioPlayer
    if (!audioPlayer) {
      console.error('[music-sets] cannot reorder sets without the audio player bridge')
      return
    }
    const next = await audioPlayer.moveMusicSet(draggedSlot, targetSlot)
    onMusicSetsChange(next)
  }, [onMusicSetsChange])

  const deleteMusicSet = useCallback(async (slot: PlaylistSlot) => {
    if (isFactoryMusicSet(slot)) return
    const audioPlayer = window.thockdownAudioPlayer
    if (!audioPlayer) {
      console.error('[music-sets] cannot delete a set without the audio player bridge')
      return
    }
    const nextSets = await audioPlayer.deleteMusicSet(slot)
    onMusicSetsChange(nextSets)
    await leaveSet(slot)
  }, [onMusicSetsChange, leaveSet])

  // ---------------------------------------------------------------- system media controls
  // The OS shows its own player for whatever this window is playing (the
  // Windows media flyout, media keys, the lock screen). Without Media Session
  // data it names the window and nothing else, and its previous/next buttons
  // do nothing. It gets the same song and the same three actions as the
  // transport here: play/pause, previous (walk back) and next (a fresh song).
  // The visualizer's level bars set a level outright, under the same
  // "adjusting turns it back on" rule as the wheel and the hold (written out
  // here rather than through unmuteForAdjust, which is declared below).
  const setLevel = useCallback((level: keyof SoundLevels, fraction: number) => {
    const value = Math.max(0, Math.min(1, fraction))
    if (level === 'volume') {
      if (isMuted) onMutedChange(false)
      onVolumeChange(value)
    } else {
      if (isReverbBypassed) onReverbBypassedChange(false)
      if (level === 'reverb') onReverbAmountChange(value)
      else onReverbRoomChange(value)
    }
  }, [isMuted, onMutedChange, isReverbBypassed, onReverbBypassedChange, onVolumeChange, onReverbAmountChange, onReverbRoomChange])

  // One tap on the mix's transport with this render's state, for the OS media keys.
  const mixTapRef = useRef<() => void>(() => {})
  const mixHeardRef = useRef(false)
  const mediaActionsRef = useRef({ handlePlayToggle, jumpSong, playFromPool, selectSlot, setLevel })
  mediaActionsRef.current = { handlePlayToggle, jumpSong, playFromPool, selectSlot, setLevel }
  const musicChannelRef = useRef(musicChannel)
  musicChannelRef.current = musicChannel
  // The music side of the mix, as the phone's player publishes it (sound/nowPlaying.ts).
  // A scheduled run plays whatever the channel says (docs/soundkeeper-session.md, S3).
  const publishedStartMusic = useCallback(async () => {
    if (isPlayingRef.current || !(musicChannelRef.current || scheduleRef.current.heard)) return
    await mediaActionsRef.current.handlePlayToggle()
  }, [])
  const publishedSetMusicChannel = useCallback((on: boolean) => {
    if (on === musicChannelRef.current) return
    musicChannelRef.current = on
    if (!on && !scheduleRef.current.heard) pauseMusic()
    onMusicChannelChange(on)
  }, [onMusicChannelChange, pauseMusic])

  useEffect(() => {
    const session = navigator.mediaSession
    if (!session) return
    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
      // The media key is the mix's transport, as the dock's play button is,
      // but each action states its INTENT and is idempotent: one key press
      // can arrive twice (the OS media session and Chromium's own media-key
      // listener), and two taps on a toggle cancel out. The OS picks play or
      // pause from `playbackState`, which is the mix's (below).
      ['play', () => {
        traceMediaKey(() => `action play (mix heard ${mixHeardRef.current}, music playing ${isPlayingRef.current}, state ${session.playbackState})`)
        if (!mixHeardRef.current) mixTapRef.current()
      }],
      ['pause', () => {
        traceMediaKey(() => `action pause (mix heard ${mixHeardRef.current}, music playing ${isPlayingRef.current}, state ${session.playbackState})`)
        if (mixHeardRef.current) mixTapRef.current()
      }],
      ['previoustrack', () => { void mediaActionsRef.current.jumpSong(-1) }],
      ['nexttrack', () => { void mediaActionsRef.current.jumpSong(1) }],
    ]
    // In Electron the media session's play/pause actions never fire for this
    // page (traced: the MediaPlayPause keydown reaches the window and no
    // action follows), so the key is also taken here. Both routes end in one
    // intent per press, and a second route answering the same press within
    // MEDIA_KEY_DEDUPE_MS is dropped, so a platform where both fire still
    // toggles once.
    let lastIntentAt = -Infinity
    const once = (intend: () => void) => {
      const now = performance.now()
      if (now - lastIntentAt < MEDIA_KEY_DEDUPE_MS) return
      lastIntentAt = now
      intend()
    }
    const wrapped = actions.map(([action, handler]): [MediaSessionAction, MediaSessionActionHandler] =>
      [action, (details) => once(() => handler(details))])
    for (const [action, handler] of wrapped) session.setActionHandler(action, handler)
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key
      let intend: (() => void) | null = null
      if (key === 'MediaPlayPause') intend = () => mixTapRef.current()
      else if (key === 'MediaPlay') intend = () => { if (!mixHeardRef.current) mixTapRef.current() }
      else if (key === 'MediaPause' || key === 'MediaStop') intend = () => { if (mixHeardRef.current) mixTapRef.current() }
      else if (key === 'MediaTrackNext') intend = () => { void mediaActionsRef.current.jumpSong(1) }
      else if (key === 'MediaTrackPrevious') intend = () => { void mediaActionsRef.current.jumpSong(-1) }
      if (!intend || event.repeat) return
      event.preventDefault()
      traceMediaKey(() => `keydown ${key} handled (mix heard ${mixHeardRef.current})`)
      once(intend)
    }
    window.addEventListener('keydown', onKeyDown)
    const unsubscribeGlobal = window.windowControls?.onMediaKey?.((key) => {
      traceMediaKey(() => `global ${key} (mix heard ${mixHeardRef.current})`)
      if (key === 'playPause') once(() => mixTapRef.current())
      else if (key === 'stop') once(() => { if (mixHeardRef.current) mixTapRef.current() })
      else once(() => { void mediaActionsRef.current.jumpSong(key === 'next' ? 1 : -1) })
    })
    return () => {
      unsubscribeGlobal?.()
      window.removeEventListener('keydown', onKeyDown)
      for (const [action] of actions) session.setActionHandler(action, null)
    }
  }, [])

  // The same song and the same previous/next for the visualizer mode's
  // now-playing strip (sound/nowPlaying.ts). Through the ref, so the action
  // published once stays current.
  const publishedJumpSong = useCallback((direction: -1 | 1) => { void mediaActionsRef.current.jumpSong(direction) }, [])
  const publishedPlayFromPool = useCallback((id: number) => { void mediaActionsRef.current.playFromPool(id) }, [])
  const publishedSelectSlot = useCallback((slot: PlaylistSlot, selection: SetSelection) => {
    void mediaActionsRef.current.selectSlot(slot, selection)
  }, [])
  // A new filter is a new pool: the pool-following effect moves on from a song it leaves out.
  const setPoolFilter = useCallback((filter: MusicPoolFilter) => {
    if (samePoolFilter(filter, filterRef.current)) return
    filterRef.current = filter
    onPoolFilterChange(filter)
  }, [onPoolFilterChange])
  // A tag narrowing the pool that no song carries any more narrows to nothing: it is dropped, as on the phone (withTagRegistry).
  useEffect(() => {
    if (!songTags || poolTags.length === 0) return
    // Only a Thockdown Tag can stop existing under the pool; the file's own come and go with the songs.
    const kept = poolTags.filter((tag) => tag.kind !== 'soundkeeper' || songTags.library.some((name) => sameTag(name, tag.name)))
    if (kept.length !== poolTags.length) onPoolTagsChange(kept)
  }, [songTags, poolTags, onPoolTagsChange])
  const addPoolTag = useCallback((tag: PoolTag) => {
    // A Thockdown Tag takes the library's spelling.
    const name = tag.kind === 'soundkeeper' ? songTagsLibraryRef.current.find((each) => sameTag(each, tag.name)) ?? tag.name : tag.name
    const next = withPoolTag(tagsRef.current, { kind: tag.kind, name })
    if (next.length === tagsRef.current.length) return
    tagsRef.current = next
    onPoolTagsChange(next)
  }, [onPoolTagsChange])
  const songTagsLibraryRef = useRef<readonly string[]>([])
  songTagsLibraryRef.current = songTags?.library ?? []
  // THE LIBRARY CHOICE (a pool list divider's tap), as on the phone: it
  // narrows the pool, and is a new pool for the pool-following effect.
  const narrowPool = useCallback((choice: LibraryChoice | null) => {
    tracePool(() => `choice ${choice === null ? 'cleared' : JSON.stringify(choice)}`)
    choiceRef.current = choice
    onLibraryChoiceChange(choice)
  }, [onLibraryChoiceChange])
  const clearPoolNarrowing = useCallback(() => {
    narrowPool(null)
    if (tagsRef.current.length === 0) return
    tagsRef.current = []
    onPoolTagsChange([])
  }, [narrowPool, onPoolTagsChange])
  // A choice no divider can draw is dropped, as the phone's withDrawableLibraryChoice does on
  // every commit: the wrong kind for the play order, or no song of the active sets under it.
  useEffect(() => {
    const choice = libraryChoice
    if (!choice || countsRef.current === null) return
    if (!libraryChoiceFitsPlayMode(choice, playMode)) {
      tracePool(() => `choice ${JSON.stringify(choice)} dropped: it does not fit the play order ${playMode}`)
      narrowPool(null)
      return
    }
    let current = true
    void window.thockdownAudioPlayer?.poolIsEmpty({ slots: activeSlots, filter: EMPTY_POOL_FILTER, mode: playMode, choice }).then((isPoolEmpty) => {
      if (current && isPoolEmpty && choiceRef.current === choice) {
        tracePool(() => `choice ${JSON.stringify(choice)} dropped: no song of the active sets under it`)
        narrowPool(null)
      }
    })
    return () => { current = false }
  }, [libraryChoice, playMode, activeSlots, counts, narrowPool])
  // Named as the phone names its pool.
  const publishedPool = useMemo(() => ({
    active: activeSlots, counts, filter: poolFilter, playMode, playOrder, tags: poolTags,
    narrowing: { choice: libraryChoice, tags: poolTags, sources: poolSourcesText({ sets: musicSets, activeSetIds: activeSlots, choice: libraryChoice, tags: poolTagNames(poolTags), filter: poolFilter }) },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- songTags: a new pool when any song's tags change, so the lists re-read it and its songs carry their tags
  }), [activeSlots, counts, poolFilter, playMode, playOrder, poolTags, libraryChoice, musicSets, songTags])
  // The pool's top while there is no current song, read again whenever the pool played changes.
  const hasSong = currentSong !== null
  useEffect(() => {
    if (hasSong || isRestoring) {
      setPoolTop(null)
      return
    }
    let current = true
    void readPoolTop().then((top) => { if (current) setPoolTop(top) })
    return () => { current = false }
  }, [hasSong, isRestoring, publishedPool, readPoolTop, scheduleHeard, scheduleSetId])
  /** The song shown: the current one, or the one play starts. */
  const shownSong = currentSong ?? poolTop
  poolTopRef.current = poolTop
  useEffect(() => {
    const session = navigator.mediaSession
    if (!session) return
    session.metadata = shownSong
      ? new MediaMetadata({ title: songTitleText(shownSong), artist: songArtistText(shownSong), album: songAlbumText(shownSong) })
      : null
  }, [shownSong])

  const publishedLevels = useMemo(() => ({ volume, reverb: reverbAmount, room: reverbRoom }), [volume, reverbAmount, reverbRoom])
  const publishedSetLevel = useCallback((level: keyof SoundLevels, fraction: number) => { mediaActionsRef.current.setLevel(level, fraction) }, [])
  useEffect(() => {
    publishNowPlaying({
      song: shownSong,
      jumpSong: publishedJumpSong,
      pool: publishedPool,
      musicSets,
      playFromPool: publishedPlayFromPool,
      selectSlot: publishedSelectSlot,
      createMusicSet,
      renameMusicSet,
      setMusicSetIcon,
      moveMusicSet: reorderMusicSets,
      deleteMusicSet,
      purgeMusicSet,
      removeFromMusicSet,
      addToMusicSet,
      addSources: DESKTOP_ADD_SOURCES,
      addPathsToMusicSet,
      setPoolFilter,
      addPoolTag,
      narrowPool,
      clearPoolNarrowing,
      songTags,
      // The desktop's way to like a song is still to be designed.
      likeSong: null,
      setPlayMode: onPlayModeChange,
      musicChannel,
      musicPlaying: isPlaying,
      setMusicChannel: publishedSetMusicChannel,
      startMusic: publishedStartMusic,
      pauseMusic,
      levels: publishedLevels,
      setLevel: publishedSetLevel,
    })
  }, [
    shownSong,
    publishedJumpSong,
    publishedPool,
    musicSets,
    publishedPlayFromPool,
    publishedSelectSlot,
    createMusicSet,
    renameMusicSet,
    setMusicSetIcon,
    reorderMusicSets,
    deleteMusicSet,
    purgeMusicSet,
    removeFromMusicSet,
    addToMusicSet,
    onPlayModeChange,
    musicChannel,
    isPlaying,
    publishedSetMusicChannel,
    publishedStartMusic,
    pauseMusic,
    addPathsToMusicSet,
    setPoolFilter,
    addPoolTag,
    narrowPool,
    clearPoolNarrowing,
    songTags,
    publishedLevels,
    publishedSetLevel,
  ])

  // Whether the mix is heard (mixTransport.ts): the schedule's run, the music or the soundscape.
  const heard = scheduleHeard || mixHeard(isPlaying, soundscapePreferences.enabled && soundscapeChannel)
  const mixPlaybackState: MediaSessionPlaybackState = heard ? 'playing' : shownSong ? 'paused' : 'none'
  useEffect(() => {
    const session = navigator.mediaSession
    if (!session) return
    // The mix's state, not the music's: the media key plays and pauses the mix.
    session.playbackState = mixPlaybackState
    traceMediaKey(() => `state ${mixPlaybackState}`)
  }, [mixPlaybackState])

  // ---------------------------------------------------------------- song label

  const songLabel = shownSong
    ? `${songTitleText(shownSong)} (${songArtistText(shownSong)})`
    : 'No song'

  // ---------------------------------------------------------------- music button
  // A right click skips ahead MUSIC_SKIP_SEC, or plays the next song once less
  // than MUSIC_SKIP_TO_NEXT_SEC is left (a skip would land in the last two
  // minutes); a right HOLD plays the next song wherever the playhead is. The
  // click is taken on the release, so the one press decides between the two.
  const musicRightHoldRef = useRef<{ cancel: () => void; fired: boolean } | null>(null)
  const skipAhead = useCallback(async () => {
    if (isCrossingSongRef.current || !currentSongRef.current) return
    const left = musicPlayerService.currentDurationSec - musicPlayerService.currentTime
    if (left < MUSIC_SKIP_TO_NEXT_SEC) await jumpSong(1)
    else await musicPlayerService.seekWithFade(musicPlayerService.currentTime + MUSIC_SKIP_SEC)
  }, [jumpSong])
  const handleMusicPointerDown = useCallback((event: React.PointerEvent) => {
    if (event.button !== 2) return
    event.preventDefault()
    musicRightHoldRef.current?.cancel()
    const hold = { fired: false, cancel: () => {} }
    hold.cancel = armHold(() => {
      hold.fired = true
      void jumpSong(1)
    }, HOLD_CONFIRM_MS)
    musicRightHoldRef.current = hold
  }, [jumpSong])
  const handleMusicPointerUp = useCallback((event: React.PointerEvent) => {
    if (event.button !== 2) return
    const hold = musicRightHoldRef.current
    musicRightHoldRef.current = null
    if (!hold) return
    hold.cancel()
    if (!hold.fired) void skipAhead()
  }, [skipAhead])
  const cancelMusicHold = useCallback(() => {
    musicRightHoldRef.current?.cancel()
    musicRightHoldRef.current = null
  }, [])

  // Adjusting the volume while muted unmutes: a level that changes while
  // nothing can be heard is a dead control.
  const unmuteForAdjust = useCallback(() => {
    if (isMuted) onMutedChange(false)
  }, [isMuted, onMutedChange])

  const handleMusicSlider = useCallback((display: number) => {
    unmuteForAdjust()
    onVolumeChange(fromDisplayLevel(display))
  }, [unmuteForAdjust, onVolumeChange])

  // The hold gesture speaks in printed 0-99 levels; the graph wants fractions.
  const handleVolumeLevel = useCallback((display: number) => {
    onVolumeChange(fromDisplayLevel(display))
  }, [onVolumeChange])

  const volumeHoldControllerRef = useRef<HoldToAdjustKeyboardController | null>(null)
  const volumeDisplayRef = useRef(toDisplayLevel(volume))
  volumeDisplayRef.current = toDisplayLevel(volume)

  // The visualizer's Up/Down keys hold the volume through this controller.
  useHoldToAdjust({
    getValue: () => volumeDisplayRef.current,
    onChange: handleVolumeLevel,
    onHoldStart: unmuteForAdjust,
    min: 0,
    max: SOUND_LEVEL_MAX_DISPLAY,
  }, volumeHoldControllerRef)
  useEffect(() => {
    if (!isVisualizerMode) return
    const activeKeys = visualizerKeysDownRef.current
    const keyCode = (event: KeyboardEvent): string | null => {
      if (event.code === 'Space' || event.key === ' ') return 'Space'
      return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) ? event.key : null
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      // Typing in one of the visualizer's fields (the pool filter) is text.
      if (event.target instanceof Element && isTextEntryElement(event.target)) return
      const code = keyCode(event)
      if (!code) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat || activeKeys.has(code)) return
      activeKeys.add(code)

      if (code === 'ArrowLeft') startSeekHold(-1)
      else if (code === 'ArrowRight') startSeekHold(1)
      else if (code === 'ArrowUp') volumeHoldControllerRef.current?.start(2)
      else if (code === 'ArrowDown') volumeHoldControllerRef.current?.start(0)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      const code = keyCode(event)
      if (!code || !activeKeys.has(code)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      activeKeys.delete(code)

      if (code === 'Space') {
        void handlePlayToggle()
      } else if (code === 'ArrowLeft' || code === 'ArrowRight') {
        const direction: SeekDirection = code === 'ArrowLeft' ? -1 : 1
        const wasScrubbing = isSeekScrubbing.current
        stopSeekScrub()
        if (wasScrubbing) return

        const now = performance.now()
        const lastPress = lastVisualizerSeekPressRef.current
        if (lastPress?.direction === direction && now - lastPress.atMs <= VISUALIZER_DOUBLE_PRESS_MS) {
          lastVisualizerSeekPressRef.current = null
          void jumpSong(direction)
        } else {
          lastVisualizerSeekPressRef.current = { direction, atMs: now }
          void handleSeekActivate(direction)
        }
      } else {
        volumeHoldControllerRef.current?.end()
      }
    }

    const onWindowBlur = () => {
      activeKeys.clear()
      lastVisualizerSeekPressRef.current = null
      stopSeekScrub()
      volumeHoldControllerRef.current?.cancel()
    }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onWindowBlur)
      onWindowBlur()
    }
  }, [isVisualizerMode, handlePlayToggle, startSeekHold, stopSeekScrub, jumpSong, handleSeekActivate])

  // ---------------------------------------------------------------- render
  // Two rows six buttons wide. The top row: Visualizer, the music's channel,
  // the mix's play/pause (two buttons wide), the soundscape's channel, and
  // Soundkeeper (its Dashboard in the sidebar). The second row: the two volumes.

  const soundscape = activeSoundscape(soundscapePreferences)
  const nextSoundscape = nextSoundscapePreset(soundscapePreferences)
  // THE MIX (mixTransport.ts, as on the phone): one play/pause for the music
  // and the soundscape together, and a channel switch for each. On the desktop
  // the soundscape's regular mode is its preferences' `enabled`, playing or not.
  const soundscapeMode = soundscapePreferences.enabled ? 'playing' as const : 'stopped' as const
  const setSoundscapeMode = (mode: 'playing' | 'paused') => onSoundscapePreferencesChange({ ...soundscapePreferences, enabled: mode === 'playing' })
  const pauseSoundscape = () => setSoundscapeMode('paused')
  // The transport's tap, the play button's and the OS media key's alike.
  const tapTransport = () => runTransportTap(
    { scheduleHeard, heard, musicChannel, soundscapeChannel, hasActiveSets: activeSlots.length > 0, soundscapeEnabled: soundscapePreferences.enabled },
    { scheduleOff: onScheduleOff, openMusicLibrary, setSoundscapeMode, pauseSoundscape },
  )
  mixTapRef.current = tapTransport
  mixHeardRef.current = heard
  useEffect(() => { window.windowControls?.setMixHeard?.(heard) }, [heard])

  return (
    <div className="audio-controls" aria-label="Audio player controls">
      <div
        className="audio-micro-grid"
        style={{ '--audio-grid-columns': AUDIO_GRID_COLUMNS } as React.CSSProperties}
      >
        <div className="audio-top-row">
          <button
            type="button"
            className={`audio-ctrl-btn${isVisualizerMode ? ' is-active' : ''}`}
            data-tooltip={encodeTooltip({ intention: 'Visualizer', shortcut: 'visualizer' })}
            aria-label="Visualizer"
            aria-pressed={isVisualizerMode}
            onClick={onToggleVisualizer}
          >
            <span className="fa-solid fa-eye" aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`audio-ctrl-btn${musicChannel ? ' is-active' : ''}`}
            data-tooltip={encodeTooltip({ intention: 'Music', value: songLabel })}
            aria-label={musicChannel ? 'Switch the music out' : 'Switch the music in'}
            aria-pressed={musicChannel}
            onClick={() => switchMusicChannel(!musicChannel, heard)}
          >
            <span className="fa-solid fa-compact-disc" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="audio-ctrl-btn audio-wide-btn"
            data-tooltip={encodeTooltip({ intention: heard ? 'Pause' : 'Play', gestures: [{ press: 'right', intention: 'Skip forward' }, { press: 'holdRight', intention: 'Next song' }] })}
            aria-label={heard ? 'Pause' : 'Play'}
            onClick={tapTransport}
            data-secondary-press="action"
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={handleMusicPointerDown}
            onPointerUp={handleMusicPointerUp}
            onPointerCancel={cancelMusicHold}
            onPointerLeave={onPressLeave(cancelMusicHold)}
          >
            <span className={`fa-solid ${heard ? 'fa-pause' : 'fa-play'}`} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`audio-ctrl-btn${soundscapeChannel ? ' is-active' : ''}`}
            data-tooltip={encodeTooltip({ intention: 'Soundscape', value: soundscape.name, gestures: [{ press: 'right', intention: 'Next soundscape' }] })}
            aria-label={soundscapeChannel ? 'Switch the soundscape out' : 'Switch the soundscape in'}
            aria-pressed={soundscapeChannel}
            onClick={() => switchSoundscapeChannel(!soundscapeChannel, heard, soundscapeMode, setSoundscapeMode, onSoundscapeChannelChange)}
            data-secondary-press="action"
            onContextMenu={(event) => {
              event.preventDefault()
              onSoundscapePreferencesChange(applySoundscapePreset(soundscapePreferences, nextSoundscape))
            }}
          >
            <span className="fa-solid fa-podcast" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="audio-ctrl-btn"
            data-tooltip="Soundkeeper"
            aria-label="Soundkeeper"
            onClick={onOpenDashboard}
          >
            <span className="fa-solid fa-gear" aria-hidden="true" />
          </button>
        </div>

        <div className="audio-slider-cell">
          <CompactScrollbarSlider
            id="music-bar-music-volume"
            value={toDisplayLevel(volume)}
            min={0}
            max={SOUND_LEVEL_MAX_DISPLAY}
            step={1}
            trackLabel="Music"
            ariaLabel="Music volume"
            dimmed={isMuted}
            onCommit={handleMusicSlider}
          />
        </div>
        <div className="audio-slider-cell">
          <CompactScrollbarSlider
            id="music-bar-ambient-volume"
            value={toDisplayLevel(soundscapePreferences.masterVolume)}
            min={0}
            max={SOUND_LEVEL_MAX_DISPLAY}
            step={1}
            trackLabel="Ambient"
            ariaLabel="Soundscape volume"
            onCommit={(display) => onSoundscapePreferencesChange({ ...soundscapePreferences, masterVolume: fromDisplayLevel(display) })}
          />
        </div>
      </div>
    </div>
  )
})
