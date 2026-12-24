import { playFrom } from '@thockdown/visualizer/sound/mixTransport'
import { songCardHoldProps } from './songTagsEdit'
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { TextButton } from '@thockdown/interaction/TextButton'
import { AccordionCount, AccordionDivider, AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { songListTitleText, type MusicSet, type MusicSongEntry, type PlaylistSlot } from '@thockdown/visualizer/shared/audioPlayer'
import {
  groupMusicSetList, type MusicSetListGrouping,
} from '@thockdown/visualizer/shared/musicSetList'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { pressMusicSet } from '@thockdown/visualizer/sound/setPress'
import { HoverActions } from '@thockdown/interaction/HoverActions'
import { MusicSetRow, SetMark } from './MusicSetRow'
import { SelectorRows } from '@thockdown/interaction/SelectorRows'
import { IconPicker } from '@thockdown/interaction/iconPicker/IconPicker'
import { closeIconPick } from '@thockdown/interaction/iconPicker/iconPick'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { publishMusicAddNotice, readMusicAddNotice, readMusicIndexing, subscribeMusicIndexing, type MusicProgress } from '@thockdown/visualizer/sound/musicIndexing'
import { useSelectorReorder } from '@thockdown/interaction/useSelectorReorder'
import { MUSIC_SET_DROP_NEW_ATTRIBUTE, MUSIC_SET_DROP_SLOT_ATTRIBUTE, readMusicLibrarySlot, selectMusicLibrarySet, subscribeMusicLibrarySlot } from './musicLibraryView'
import { musicLibraryReads } from '@thockdown/visualizer/shared/musicLibraryReads'
import { formatSongDuration } from './songDuration'
import { useSongListCurtain } from './useSongListCurtain'
import { RowWindowProvider, WindowedRows } from './windowedRows'
import { useRowWindowDriver } from './rowWindow'
import { readSetListCurtainRows } from './songListCurtainRows'

/**
 * The selector bar: every set, six to a row, in a window of whole rows
 * (SelectorRows), reordered by dragging (useSelectorReorder), then a button
 * creating a set, as the Soundscapes view's presets end in theirs. The order is
 * the sets' one order, the music player's buttons included.
 */
function SetSelector({ slot, editsOnTap }: { slot: PlaylistSlot | null; editsOnTap: boolean }) {
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const sets = nowPlaying.musicSets
  const reorder = useSelectorReorder('music-set', (dragged, target) => nowPlaying.moveMusicSet(Number(dragged), Number(target)))
  const active = nowPlaying.pool?.active ?? []
  return (
    <SelectorRows>
    <div className="options-loadout-grid options-section-selector-grid" role="radiogroup" aria-label="Music sets" {...{ [MUSIC_SET_DROP_NEW_ATTRIBUTE]: '' }}>
      {sets.map((candidate) => {
        const cell = reorder(String(candidate.slot))
        const inPool = active.includes(candidate.slot)
        const edited = candidate.slot === slot
        // Pressed in: the set in the pool, or with `editsOnTap` the set this view edits.
        const isActive = editsOnTap ? edited : inPool
        return (
          <button
            key={candidate.slot}
            {...{ [MUSIC_SET_DROP_SLOT_ATTRIBUTE]: candidate.slot }}
            type="button"
            role="radio"
            // On the desktop a set is pressed in while it plays in the pool and
            // dashed while it is the set this view shows and edits. A click
            // toggles it in the pool and a hold plays it alone
            // (sound/setPress.ts), as the music player's set buttons do; a
            // right click opens it here. With `editsOnTap` (the phone, whose
            // dashboard picks what plays) this view only edits: a tap opens
            // the set here and the open set is the one pressed in.
            className={`btn-icon options-chip options-loadout-btn${isActive ? ' is-active' : ''}${!editsOnTap && edited ? ' is-edited' : ''}`}
            data-tooltip={`${candidate.name}: ${nowPlaying.pool?.counts[candidate.slot] ?? 0} songs`}
            aria-label={editsOnTap ? candidate.name : `${candidate.name}, ${inPool ? 'playing in the pool' : 'not in the pool'}`}
            aria-checked={edited}
            data-secondary-press="action"
            onPointerDown={(event) => {
              cell.onPointerDown(event)
              pressMusicSet(event.nativeEvent, editsOnTap
                // A hold is the drag's pickup (useSelectorReorder) and nothing else.
                ? { toggle: () => selectMusicLibrarySet(candidate.slot), hold: () => {} }
                : {
                    toggle: () => nowPlaying.selectSlot(candidate.slot, 'toggle'),
                    hold: () => nowPlaying.selectSlot(candidate.slot, 'solo'),
                  })
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
              selectMusicLibrarySet(candidate.slot)
            }}
            {...cell.props}
          >
            <SetMark set={candidate} />
          </button>
        )
      })}
      <button
        type="button"
        className="btn-icon options-chip options-loadout-btn options-loadout-plus"
        data-tooltip="Create a music set"
        aria-label="Create a music set"
        onClick={nowPlaying.createMusicSet}
      >
        <span className="options-loadout-plus-glyph fa-solid fa-plus" aria-hidden="true" />
      </button>
    </div>
    </SelectorRows>
  )
}

/** Each set's songs as last read, kept while the panel is closed so it reopens whole. */
const lastSetSongs = new Map<PlaylistSlot, { slot: PlaylistSlot; songs: MusicSongEntry[] }>()

/**
 * The songs of the set the library is open on, read from the database, and read
 * again whenever that set's count changes (a song added or removed, here or
 * anywhere else).
 */
function useSetSongs(slot: PlaylistSlot, count: number | undefined): { slot: PlaylistSlot; songs: MusicSongEntry[] } | null {
  // Opened again, the panel starts from the list it last showed for this set
  // (rule 8.6): starting from nothing drew one frame of an empty set before
  // the read answered, and the sidebar's layout jumped twice.
  const [songs, setSongs] = useState<{ slot: PlaylistSlot; songs: MusicSongEntry[] } | null>(() => lastSetSongs.get(slot) ?? null)
  useEffect(() => {
    let current = true
    void musicLibraryReads()?.getPlaylist(slot).then((loaded) => {
      const answer = { slot, songs: loaded }
      lastSetSongs.set(slot, answer)
      if (current) setSongs(answer)
    })
    return () => { current = false }
  }, [slot, count])
  // The LAST LOADED set, not the one asked for: a switch of set keeps showing
  // the old list until the new one has arrived and then swaps in one frame,
  // where answering with nothing in between drew an empty list for the frames
  // the read took and the sidebar's layout jumped twice.
  return songs
}

/** The set the library is open on: the one last picked, or the first set when none was or that one is gone. */
function useOpenMusicSet(): MusicSet | undefined {
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const pickedSlot = useSyncExternalStore(subscribeMusicLibrarySlot, readMusicLibrarySlot)
  return nowPlaying.musicSets.find((candidate) => candidate.slot === pickedSlot) ?? nowPlaying.musicSets[0]
}

/**
 * The MUSIC LIBRARY, the sidebar's Songs view (`packages/visualizer/shared/musicSetList.ts`), in
 * the options panel's own structure. The selector bar holds the sets, as the
 * view's sections; each folder or artist of the open set is a subsection and
 * each file type or album a divider; a song is a row of the curve editor's
 * kind, its name and a button taking it out of the set. `filter` is the
 * sidebar's search field (the visualizer's pool-filter syntax).
 *
 * The open set is the one last picked (musicLibraryView.ts), or the first set
 * when none was or that one is gone.
 */
/** The icon picker for the open set (iconPicker/iconPick.ts): a press gives the set that icon and closes it. */
export function MusicSetIconPicker({ query }: { query: string }) {
  const set = useOpenMusicSet()
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  if (!set) return null
  return (
    <IconPicker
      label={set.name}
      current={set.icon}
      query={query}
      onPick={(icon) => {
        closeIconPick()
        void nowPlaying.setMusicSetIcon(set.slot, icon)
      }}
    />
  )
}

/** Where the set selector stands: bare, as the desktop view's section selector, or under an always-open heading (the phone's tab). */
type SelectorHeading = { heading: string; iconClass: string } | null

function SelectorSection({ heading, children }: { heading: SelectorHeading; children: ReactNode }) {
  return heading
    ? <OptionsFixedSection heading={heading.heading} iconClass={heading.iconClass}>{children}</OptionsFixedSection>
    : <div className="preset-section">{children}</div>
}

export function MusicLibraryPanel({ scrollerRef, grouping, filter, editsOnTap = false, showLikes = false, selectorHeading = null }: {
  /** The box the list scrolls in (the sidebar frame's content), which its curtain covers on a long journey (useSongListCurtain.ts). */
  scrollerRef: RefObject<HTMLElement | null>
  grouping: MusicSetListGrouping
  filter: string
  /** A tap on a set's button opens it for editing, and the pool is left to another view (the phone's dashboard). */
  editsOnTap?: boolean
  /**
   * Each song's card in two rows, the title above and below it how much the
   * song is liked (`SongLikes`) and its duration (the phone, whose cards are
   * tall enough for two).
   */
  showLikes?: boolean
  selectorHeading?: SelectorHeading
}) {
  const set = useOpenMusicSet()
  // With no set yet (the phone starts with none) the selector is still
  // there, holding only its plus, so the first set can be made.
  if (!set) {
    return (
      <div className="options-content sidebar-options-content" aria-label="Songs">
        <SelectorSection heading={selectorHeading}>
          <SetSelector slot={null} editsOnTap={editsOnTap} />
        </SelectorSection>
      </div>
    )
  }
  return <MusicLibrarySet scrollerRef={scrollerRef} set={set} grouping={grouping} filter={filter} editsOnTap={editsOnTap} showLikes={showLikes} selectorHeading={selectorHeading} />
}

function MusicLibrarySet({ scrollerRef, set, grouping, filter, editsOnTap, showLikes, selectorHeading }: { scrollerRef: RefObject<HTMLElement | null>; set: MusicSet; grouping: MusicSetListGrouping; filter: string; editsOnTap: boolean; showLikes: boolean; selectorHeading: SelectorHeading }) {
  const { slot, name } = set
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const loaded = useSetSongs(slot, nowPlaying.pool?.counts[slot])
  const shownSlot = loaded?.slot ?? slot
  const groups = useMemo(() => groupMusicSetList(loaded?.songs ?? [], grouping, filter), [loaded, grouping, filter])
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const rowDriver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  // The cards' actions through a ref, so they are the same functions every
  // render and a card whose song did not change is not rendered again (`memo`).
  const nowPlayingRef = useRef(nowPlaying)
  nowPlayingRef.current = nowPlaying
  const playSong = useCallback((song: MusicSongEntry) => {
    playFrom('songs')
    nowPlayingRef.current.playFromPool(song.id, song)
  }, [])
  const removeSong = useCallback((song: MusicSongEntry) => {
    void nowPlayingRef.current.removeFromMusicSet(shownSlot, [song.id])
  }, [shownSlot])
  useSongListCurtain(
    scrollerRef,
    listRef,
    () => (listRef.current ? readSetListCurtainRows(listRef.current) : null),
    `${shownSlot}|${grouping}|${filter}|${groups.length}|${loaded?.songs.length ?? 0}`,
  )

  return (
    <RowWindowProvider driver={rowDriver}>
    <div ref={listRef} className="options-content sidebar-options-content" aria-label={`Songs in ${name}`}>
      {/* The card every run's pitch is measured from (windowedRows.tsx), in a run's own markup. */}
      <div className="options-divider windowed-rows-probe" aria-hidden="true">
        <div className="options-curve-rows">
          <div ref={probeRef} className="options-curve-row-probe">
            <SongCard song={PROBE_SONG} setName={name} showLikes={showLikes} onPlay={undefined} onRemove={undefined} />
          </div>
        </div>
      </div>
      <SelectorSection heading={selectorHeading}>
        <SetSelector slot={slot} editsOnTap={editsOnTap} />
      </SelectorSection>
      {/* Keyed on the set shown and the grouping, so a new list starts folded. */}
      <AccordionGroup key={`${shownSlot}:${grouping}`}>
        {groups.map((group) => (
          <AccordionSection
            lazy
            key={group.key}
            heading={<span className="options-music-song-heading">{group.label}</span>}
            ariaLabel={group.label}
            iconClass={grouping === 'folder' ? 'fa-folder' : 'fa-user'}
            marker={
              <HoverActions
                rest={<AccordionCount count={group.dividers.reduce((total, divider) => total + divider.songs.length, 0)} />}
                actions={[{
                  icon: 'fa-xmark',
                  label: `Remove them all from ${name}`,
                  onHold: () => { void nowPlaying.removeFromMusicSet(shownSlot, group.dividers.flatMap((divider) => divider.songs.map((song) => song.id))) },
                }]}
              />
            }
          >
            <AccordionGroup>
            {group.dividers.map((divider) => (
              <AccordionDivider key={divider.label} label={divider.label} defaultOpen
                marker={
                  <HoverActions
                    align="start"
                    rest={<AccordionCount count={divider.songs.length} />}
                    actions={[{
                      icon: 'fa-xmark',
                      label: `Remove them all from ${name}`,
                      onHold: () => { void nowPlaying.removeFromMusicSet(shownSlot, divider.songs.map((song) => song.id)) },
                    }]}
                  />
                }
              >
                <div className="options-curve-rows">
                  <WindowedRows
                    count={divider.songs.length}
                    renderRow={(index) => <SongCard song={divider.songs[index]} setName={name} showLikes={showLikes} onPlay={playSong} onRemove={removeSong} />}
                  />
                </div>
              </AccordionDivider>
            ))}
            </AccordionGroup>
          </AccordionSection>
        ))}
      </AccordionGroup>
    </div>
    </RowWindowProvider>
  )
}

/** A song standing in for every card while the pitch is measured: as tall as any card, being one. */
const PROBE_SONG: MusicSongEntry = { id: -1, filePath: '', setIds: [], due: 0, likes: 1, title: 'Probe', artist: '', album: '', durationSec: 1 }

/**
 * One song's card: a click plays the song, a hold shows its Thockdown Tags
 * (songTagsEdit.ts), and on hover its remove action takes the end of the row. One cell, as an image's card is one. Memoized,
 * with its actions taking the song: a reused card (windowedRows.tsx) renders
 * again only when the song it shows changed.
 */
const SongCard = memo(function SongCard({ song, setName, showLikes, onPlay, onRemove }: {
  song: MusicSongEntry
  setName: string
  showLikes: boolean
  onPlay: ((song: MusicSongEntry) => void) | undefined
  onRemove: ((song: MusicSongEntry) => void) | undefined
}) {
  const title = songListTitleText(song)
  const actions = [{ icon: 'fa-xmark', label: `Remove ${title} from ${setName}`, onHold: () => onRemove?.(song) }]
  const duration = song.durationSec > 0 ? <span className="options-music-song-duration">{formatSongDuration(song.durationSec)}</span> : null
  return (
    <div className={`options-curve-row options-music-song-row${showLikes ? ' is-two-row' : ''}`}>
      <div
        role="button"
        className="options-curve-cell options-curve-display options-music-set-name"
        data-hover-host=""
        data-tooltip={song.filePath}
        onClick={onPlay ? () => onPlay(song) : undefined}
        {...(onPlay ? songCardHoldProps(song.id) : {})}
      >
        <span className="options-music-song-title">{title}</span>
        {showLikes ? (
          <span className="options-music-song-facts">
            <SongLikes likes={song.likes} />
            <HoverActions rest={duration} actions={actions} />
          </span>
        ) : (
          <HoverActions rest={duration} actions={actions} />
        )}
      </div>
    </div>
  )
})

/**
 * How much a song is liked (`musicPool.ts`'s likes): a heart and the number
 * of steps, a broken heart and the number of steps down, nothing for a song
 * neither liked nor disliked.
 */
export function SongLikes({ likes }: { likes: number }) {
  if (likes === 0) return <span className="options-music-song-likes" />
  return (
    <span className="options-music-song-likes" aria-label={likes > 0 ? `Liked ${likes}` : `Disliked ${-likes}`}>
      <span className={`fa-solid ${likes > 0 ? 'fa-heart' : 'fa-heart-crack'}`} aria-hidden="true" />
      <span aria-hidden="true">{Math.abs(likes)}</span>
    </span>
  )
}

/** Adding a folder: its scanning, then its indexing, on one bar. */
function IndexingBar({ id, name, unit, progress }: { id: string; name: string; unit: string; progress: MusicProgress }) {
  const { done, total } = progress
  return (
    <div className="options-slider-row options-music-indexing" role="group" aria-label={name}>
      <CompactScrollbarSlider
        id={id}
        value={done}
        min={0}
        max={Math.max(1, total)}
        step={1}
        trackLabel={`${name} ${done} / ${total}`}
        ariaLabel={unit}
        readOnly
        onCommit={() => {}}
      />
    </div>
  )
}

/**
 * The Music Library's dock, below the sidebar where the colour picker docks:
 * while a folder is added, one bar for its two phases, scanning and then
 * indexing (MusicIndexing); what the last add could not do, until it is
 * tapped away; the two groupings of the open set's songs; and last, as every
 * dock ends, the open set's row (MusicSetRow). `trailing` ends that row (the
 * phone's help).
 */
export function MusicLibraryDock({ grouping, onGroupingChange, groupingInRow = false, trailing }: {
  grouping: MusicSetListGrouping
  onGroupingChange: (grouping: MusicSetListGrouping) => void
  /**
   * The phone's layout: the groupings are a pair of half-height icon buttons
   * at the start of the set's row (artist over folder, the dashboard's icons
   * for the two orders) rather than a row of text buttons of their own.
   */
  groupingInRow?: boolean
  trailing?: ReactNode
}) {
  const set = useOpenMusicSet()
  const indexing = useSyncExternalStore(subscribeMusicIndexing, readMusicIndexing)
  const notice = useSyncExternalStore(subscribeMusicIndexing, readMusicAddNotice)
  const label = (option: MusicSetListGrouping) => (option === 'folder' ? 'Group the songs by folder' : 'Group the songs by artist')
  const pair = groupingInRow
    ? (['artist', 'folder'] as const).map((option) => (
      <button
        key={option}
        type="button"
        className={`options-curve-cell options-curve-button options-music-set-grouping-${option}${grouping === option ? ' is-active' : ''}`}
        aria-pressed={grouping === option}
        aria-label={label(option)}
        data-tooltip={label(option)}
        onClick={() => onGroupingChange(option)}
      >
        <span className={`fa-solid ${option === 'folder' ? 'fa-folder-tree' : 'fa-user'}`} aria-hidden="true" />
      </button>
    ))
    : null
  return (
    <div className="options-curve-rows options-music-set-list-dock">
      {indexing ? (<>
        {indexing.indexing
          ? <IndexingBar id="music-library-indexing" name="Indexing" unit="Songs read" progress={indexing.indexing} />
          : <IndexingBar id="music-library-scanning" name="Scanning" unit="Folders listed" progress={indexing.scanning} />}
      </>) : null}
      {notice ? (
        <button type="button" className="options-curve-cell options-curve-button options-music-add-notice" onClick={() => publishMusicAddNotice(null)}>
          <span role="alert">{notice}</span>
        </button>
      ) : null}
      {groupingInRow ? null : (
        <div className="options-curve-row options-music-set-list-dock-row" role="radiogroup" aria-label="Song grouping">
          {(['folder', 'artist'] as const).map((option) => (
            <TextButton
              key={option}
              role="radio"
              aria-checked={grouping === option}
              isActive={grouping === option}
              data-tooltip={label(option)}
              onClick={() => onGroupingChange(option)}
            >
              {option === 'folder' ? 'By folder...' : 'By artist...'}
            </TextButton>
          ))}
        </div>
      )}
      {set ? <MusicSetRow set={set} leading={pair} trailing={trailing} /> : null}
    </div>
  )
}
