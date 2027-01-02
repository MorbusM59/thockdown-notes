/**
 * THE POOL'S SONG LIST on the dashboard, its default content. The same list
 * as the visualizer's (shared/poolQueue.ts: queue order, rotated to the
 * playing song only in Priority mode), grouped by artist/album or by the first divergent folder
 * levels (poolListGroups.ts), without changing the selected natural order.
 * Nothing folds here (a song leaves the pool through its sets). A tap
 * anywhere on a song's part of a container, heading and label included,
 * plays that song, as a tap in the visualizer's list does; a hold on its card
 * shows its Thockdown Tags (songTagsEdit.ts).
 *
 * WINDOWED, on the page's own scroller. A container is not one element: each
 * song is a SLICE of it, drawing its own part of the frame (the top cap and
 * heading on the first song, the bottom cap on the last, the sides between),
 * so a run of thirty songs mounts only the slices on screen. The slices sit in
 * normal flow below one spacer, so adjacent slices meet exactly where the
 * layout puts them and the frame shows no seam. A slice's height depends only
 * on its kind, measured once per font scale and width off hidden probes, so
 * every position is a prefix sum, the list's height is exact and so is the
 * page scrollbar; React renders again only when the run of mounted slices
 * changes, not per scroll frame.
 *
 * Leaving the list and coming back returns to where the reader was: the song
 * at the top of the screen is noted on every scroll (`lastTopSongId`) and put
 * back at the top when the list mounts again; a song no longer in the pool
 * falls back to the list's top.
 *
 * When the queue moves under a reader scrolled down the list (a song ended),
 * the song at the top of the screen is kept there. A tap on the song title
 * field in the dock explicitly scrolls the playing song into view: a
 * journey (cut under the list's curtain when far, useSongListCurtain.ts) if
 * the list was already on screen, put there at once if it just opened.
 *
 * The window follows every scroll engine's write in the same frame
 * (@thockdown/interaction/scrollWrites.ts), so no journey, however fast, and
 * no cut shows a row that is not mounted yet.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { playFromPoolList, poolFromPlaying, readPoolQueue, subscribePoolQueue } from '@thockdown/visualizer/shared/poolQueue'
import { songListTitleText, type ListedSong } from '@thockdown/visualizer/shared/audioPlayer'
import { SongCard } from './SongCard'
import { poolListEntryAt, poolListSlotWindow, poolListWindow } from './poolListWindow'
import { flushSync } from 'react-dom'
import { scrollToNonQuantizedSmooth } from '@thockdown/interaction/NonQuantizedSmoothScroll'
import { followScroll } from '@thockdown/interaction/scrollWrites'
import { useSongListCurtain } from './useSongListCurtain'
import { readPoolListCurtainRows } from './songListCurtainRows'
import { sameLibraryChoice, type LibraryChoice } from '@thockdown/visualizer/shared/poolSources'
import { poolListGroups, poolSectionChoice, poolSectionText, poolSubsectionChoice, poolSubsectionText, sliceOffsets, SLICE_ALBUM_START, SLICE_ARTIST_END, SLICE_ARTIST_START, SLICE_KINDS } from './poolListGroups'

/** Slices mounted beyond each edge of the viewport, so a fling meets built slices. */
const OVERSCAN = 6

interface SliceProps {
  song: ListedSong
  playing: boolean
  kind: number
  /** Not the list's first container: the gap between containers stands above it. */
  afterGroup: boolean
  artistCount: number
  albumCount: number
  mode: 'mix' | 'folder' | 'artist'
  folderDepth: number
  /** Module-level (stable), so a slice whose song is unchanged is not re-rendered (`memo`). */
  onPlay?: (song: ListedSong) => void
  /** Narrows the pool to a divider's choice, or widens it back (NowPlaying's `narrowPool`); absent where the app has none. */
  onNarrow?: (choice: LibraryChoice) => void
  /** The library choice narrowing the pool, if any: its divider is drawn dashed. */
  narrowing?: LibraryChoice | null
}

/**
 * A divider's tap: narrows the pool to that divider's songs, or, on the
 * divider already narrowing it, widens it back to the whole pool. Module-level
 * so the slices' `memo` holds.
 */
function narrowFromPoolList(choice: LibraryChoice): void {
  const { narrowPool, pool } = readNowPlaying()
  narrowPool?.(sameLibraryChoice(choice, pool?.narrowing?.choice) ? null : choice)
}

/** A divider's props: a tap narrows the pool to it (or widens it back) instead of playing the song. */
function dividerProps(choice: LibraryChoice | null, onNarrow: SliceProps['onNarrow'], narrowing: LibraryChoice | null | undefined, label: string) {
  if (!choice || !onNarrow) return { className: '' }
  const active = sameLibraryChoice(choice, narrowing)
  return {
    className: ` is-narrowable${active ? ' is-narrowing' : ''}`,
    role: 'button',
    'aria-pressed': active,
    'aria-label': active ? `Playing only ${label}: tap to stop narrowing to it` : `Play only ${label}`,
    onClick: (event: { stopPropagation: () => void }) => {
      event.stopPropagation()
      onNarrow(choice)
    },
  }
}

/**
 * One song's slice of its artist's container: the frame's sides always, its
 * top cap and the heading when it opens the run, the album label when it
 * opens an album, its bottom cap when it closes the run (mobile.css).
 */
export const PoolSlice = memo(function PoolSlice({ song, playing, kind, afterGroup, artistCount, albumCount, mode, folderDepth, onPlay, onNarrow, narrowing }: SliceProps) {
  const title = songListTitleText(song)
  const start = (kind & SLICE_ARTIST_START) !== 0
  const end = (kind & SLICE_ARTIST_END) !== 0
  const section = start ? poolSectionText(song, mode, folderDepth) : ''
  const subsection = kind & SLICE_ALBUM_START ? poolSubsectionText(song, mode, folderDepth) : ''
  const sectionChoice = poolSectionChoice(song, mode, folderDepth)
  const { className: sectionClass, ...sectionDivider } = dividerProps(start ? sectionChoice : null, onNarrow, narrowing, section)
  // The section narrowing the pool is marked on its whole container (every
  // slice's part of the frame dashed), not on the heading, whose icon and
  // count reach its edges.
  const groupNarrowing = Boolean(onNarrow) && sameLibraryChoice(sectionChoice, narrowing)
  const { className: subsectionClass, ...subsectionDivider } = dividerProps(subsection ? poolSubsectionChoice(song, mode, folderDepth) : null, onNarrow, narrowing, subsection)
  return (
    <section
      className={`options-section sidebar-options-section pool-list-entry${afterGroup ? ' is-after-group' : ''}`}
      aria-label={title}
      data-pool-kind={kind}
      onClick={onPlay ? () => onPlay(song) : undefined}
    >
      <div className={`sidebar-options-accordion pool-list-slice${start ? ' is-start' : ''}${end ? ' is-end' : ''}${groupNarrowing ? ' is-narrowing-group' : ''}`}>
        {start ? (
          <div className={`sidebar-options-section-heading has-count${sectionClass}`} {...sectionDivider}>
            <span className={`fa-solid ${mode === 'folder' ? 'fa-folder' : 'fa-user'}`} aria-hidden="true" />
            <span className="options-music-song-heading">{section}</span>
            <span className="options-divider-count">({artistCount})</span>
          </div>
        ) : null}
        <div className="sidebar-options-accordion-body">
          <div className="options-divider">
            {kind & SLICE_ALBUM_START ? (
              <div className={`options-subsection-label options-divider-label pool-list-album${subsectionClass}`} {...subsectionDivider}>
                <span className="options-divider-count">({albumCount})</span>
                <span className="pool-list-album-name">{subsection}</span>
              </div>
            ) : null}
            <div className="options-curve-rows">
              <SongCard song={song} looksPressable playing={playing} />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
})

/** How many slices the window holds: a viewport of the shortest kind, the overscan either side, and one more for each partly shown slice. */
function slotCount(heights: ArrayLike<number>, viewportPx: number): number {
  let shortest = Infinity
  for (let kind = 0; kind < heights.length; kind += 1) if (heights[kind] > 0) shortest = Math.min(shortest, heights[kind])
  return Number.isFinite(shortest) && viewportPx > 0 ? Math.ceil(viewportPx / shortest) + (2 * OVERSCAN) + 2 : 0
}

/**
 * A measured length, up to the next whole screen pixel: slices of fractional
 * height meet between two pixels, where neighbours overlap by one or leave a
 * line across the container. On a whole-number pixel ratio a whole CSS pixel,
 * which is a whole one on the screen too.
 */
function wholePixels(length: number): number {
  const ratio = Number.isInteger(window.devicePixelRatio) ? 1 : window.devicePixelRatio
  return Math.ceil((length * ratio) - 0.01) / ratio
}

/** Unmeasured: no slice has a height yet, so nothing is placed. */
const UNMEASURED = { heights: new Float64Array(8), gap: 0 }

/** The song at the top of the screen when the list was last scrolled; null at the list's top. Outlives the list's mount. */
let lastTopSongId: number | null = null

const subscribeNothing = () => () => {}

/** A store's value while `live`; otherwise the value last shown, the store neither subscribed to nor read. */
function useStoreWhile<T>(live: boolean, subscribe: (listener: () => void) => () => void, read: () => T): T {
  const shownRef = useRef<{ value: T } | null>(null)
  const value = useSyncExternalStore(live ? subscribe : subscribeNothing, () => (live || !shownRef.current ? read() : shownRef.current.value))
  shownRef.current = { value }
  return value
}

export function PoolSongList({ covered = false, scrollerRef, focusRequest, onFocusRequestHandled }: {
  /**
   * The page is hidden behind the visualizer, which lists the same pool
   * itself: this list stays as it was, mounted, and takes the pool as it then
   * is in the render that shows it again.
   */
  covered?: boolean
  scrollerRef: RefObject<HTMLElement | null>
  focusRequest: { sequence: number; songId: number | null } | null
  onFocusRequestHandled: (sequence: number) => void
}) {
  const queue = useStoreWhile(!covered, subscribePoolQueue, readPoolQueue)
  const playingId = useStoreWhile(!covered, subscribeNowPlaying, () => readNowPlaying().song?.id)
  const mode = useStoreWhile(!covered, subscribeNowPlaying, () => readNowPlaying().pool?.playMode ?? 'mix')
  const songs = useMemo(() => queue.songs ? poolFromPlaying(queue.songs, playingId, mode) : [], [queue.songs, playingId, mode])
  // The groups change only with the list; the offsets only with it or a measurement.
  const narrowing = useStoreWhile(!covered, subscribeNowPlaying, () => readNowPlaying().pool?.narrowing?.choice ?? null)
  const narrowable = useSyncExternalStore(subscribeNowPlaying, () => readNowPlaying().narrowPool !== undefined)
  const groups = useMemo(() => poolListGroups(songs, mode, narrowing), [songs, mode, narrowing])
  const [measured, setMeasured] = useState(UNMEASURED)
  /**
   * How many slices are mounted, always (poolListSlotWindow): a screen of the
   * shortest kind plus the overscan either side. Kept constant so a slice
   * scrolling in reuses the element of the one scrolling out.
   */
  const slotsRef = useRef(0)
  const measuredRef = useRef(measured)
  measuredRef.current = measured
  const offsets = useMemo(() => sliceOffsets(groups.kinds, measured.heights, measured.gap), [groups, measured])
  const listRef = useRef<HTMLDivElement | null>(null)
  const probesRef = useRef<HTMLDivElement | null>(null)
  const [range, setRange] = useState({ first: 0, last: -1 })
  const rangeRef = useRef(range)
  /** True while this list writes the scroller itself, inside its own layout effects, where React cannot render synchronously. */
  const writingRef = useRef(false)
  const songsRef = useRef(songs)
  const offsetsRef = useRef(offsets)
  const handledFocusSequence = useRef(0)
  const shownRef = useRef(false)
  /** False until the list has returned to its remembered song, so the opening scroll does not overwrite it. */
  const restoredRef = useRef(false)

  /** Where the list starts in the scroller's content. */
  const listTop = useCallback((scroller: HTMLElement, list: HTMLElement) =>
    list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop, [])
  /**
   * Where the scroller stands to show the song `offset` px into the list at
   * its top. The first song's is the page's own top, not the list's: above
   * the list there is only the page's padding, and it belongs to the opening
   * view.
   */
  const scrollTopFor = useCallback((scroller: HTMLElement, list: HTMLElement, offset: number) =>
    (offset > 0 ? listTop(scroller, list) + offset : 0), [listTop])

  /**
   * Reads the window for where the scroller is now and hands back the state
   * to set, or null when the window did not change. Read and set apart, so a
   * scroll engine's write (followScroll below) is followed by every reader of
   * the scroller before anything is written (scrollWrites.ts), and rendered
   * synchronously in the engine's own frame: a journey that crosses a
   * viewport per frame -- and a curtain's cut, which jumps thousands of rows
   * at once -- never shows a row that is not mounted yet.
   */
  const readWindow = useCallback((): (() => void) | null => {
    const scroller = scrollerRef.current
    const list = listRef.current
    if (!scroller || !list) return null
    const into = scroller.scrollTop - listTop(scroller, list)
    const offsets = offsetsRef.current
    const known = songsRef.current
    if (restoredRef.current && offsets[known.length] > 0) lastTopSongId = into > 0 ? known[poolListEntryAt(offsets, into)]?.id ?? null : null
    slotsRef.current = slotCount(measuredRef.current.heights, scroller.clientHeight)
    const next = poolListSlotWindow(poolListWindow(offsets, into, scroller.clientHeight, OVERSCAN), known.length, slotsRef.current)
    if (rangeRef.current.first === next.first && rangeRef.current.last === next.last) return null
    rangeRef.current = next
    return () => setRange(next)
  }, [scrollerRef, listTop])
  /** Re-windows the list for where the scroller is now, rendered when React next renders. */
  const update = useCallback(() => { readWindow()?.() }, [readWindow])

  // The list opens at its top, then (once measured) at the remembered song.
  useLayoutEffect(() => { scrollerRef.current?.scrollTo({ top: 0 }) }, [scrollerRef])

  // A new queue: the song at the top of the screen stays where it is. New
  // measurements alone keep nothing: they follow a change of font scale or
  // width, which moves everything anyway.
  useLayoutEffect(() => {
    const previous = songsRef.current
    const previousOffsets = offsetsRef.current
    songsRef.current = songs
    offsetsRef.current = offsets
    const scroller = scrollerRef.current
    const list = listRef.current
    if (scroller && list && previous !== songs && previous.length > 0 && previousOffsets[previous.length] > 0) {
      const base = listTop(scroller, list)
      const into = scroller.scrollTop - base
      const index = poolListEntryAt(previousOffsets, into)
      const anchor = into > 0 ? previous[index] : undefined
      const at = anchor ? songs.findIndex((song) => song.id === anchor.id) : -1
      if (at >= 0) {
        const target = base + offsets[at] + (into - previousOffsets[index])
        if (target !== scroller.scrollTop) scroller.scrollTop = target
      }
    }
    if (!restoredRef.current && scroller && list && queue.songs !== null && (songs.length === 0 || offsets[songs.length] > 0)) {
      restoredRef.current = true
      const at = lastTopSongId === null ? -1 : songs.findIndex((song) => song.id === lastTopSongId)
      scroller.scrollTop = scrollTopFor(scroller, list, at < 0 ? 0 : offsets[at])
    }
    update()
  }, [songs, offsets, queue.songs, scrollerRef, listTop, scrollTopFor, update])

  useLayoutEffect(() => {
    if (!focusRequest || handledFocusSequence.current === focusRequest.sequence || queue.songs === null) return
    const index = focusRequest.songId === null ? -1 : songs.findIndex((song) => song.id === focusRequest.songId)
    if (focusRequest.songId !== null && index < 0) {
      handledFocusSequence.current = focusRequest.sequence
      onFocusRequestHandled(focusRequest.sequence)
      return
    }
    if (index >= 0 && offsets[songs.length] <= 0) return
    const scroller = scrollerRef.current
    const list = listRef.current
    if (!scroller || !list) return
    const target = scrollTopFor(scroller, list, index < 0 ? 0 : offsets[index])
    handledFocusSequence.current = focusRequest.sequence
    onFocusRequestHandled(focusRequest.sequence)
    // A list already on screen travels to the song (under the curtain, when
    // it is far); one that has only just opened is put there, as a page is.
    if (shownRef.current) {
      writingRef.current = true
      scrollToNonQuantizedSmooth(scroller, target)
      writingRef.current = false
    } else {
      scroller.scrollTop = target
    }
    update()
  }, [focusRequest, offsets, onFocusRequestHandled, queue.songs, scrollTopFor, scrollerRef, songs, update])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    // An engine's write is followed in its own frame (rendered there too,
    // unless the list made the write itself while React is rendering it);
    // the scroll event covers what the browser scrolls itself.
    const stopFollowing = followScroll(scroller, {
      onEngineWrite: () => {
        const write = readWindow()
        if (!write) return undefined
        return writingRef.current ? write : () => flushSync(write)
      },
      onNativeScroll: update,
    })
    const observer = new ResizeObserver(update)
    observer.observe(scroller)
    // On screen from the first frame after it mounted: a later request to
    // show a song travels there rather than being put there.
    const shown = requestAnimationFrame(() => { shownRef.current = true })
    return () => {
      cancelAnimationFrame(shown)
      shownRef.current = false
      stopFollowing()
      observer.disconnect()
    }
  }, [scrollerRef, readWindow, update])

  // A long journey through the list is cut under a curtain of its own slices
  // (songListCurtainRows.ts), the probes standing for each kind.
  const kindsRef = useRef(groups.kinds)
  kindsRef.current = groups.kinds
  const gapRef = useRef(measured.gap)
  gapRef.current = measured.gap
  // Drawn again when the rows measure differently or the pool changes size,
  // NOT when the queue's order moves: every song change moves one song, and
  // redrawing (measure, paint, encode, decode) on each one landed in the
  // song-change moment for a picture nobody can tell apart from the last.
  // The run of kinds is read fresh whenever the tile is drawn.
  useSongListCurtain(
    scrollerRef,
    listRef,
    () => (listRef.current && probesRef.current
      ? readPoolListCurtainRows(listRef.current, probesRef.current, kindsRef.current, gapRef.current)
      : null),
    `${songs.length}|${measured.gap}|${measured.heights.join(',')}`,
  )

  // Each kind's height off its hidden probe, and the gap between containers
  // off the probe that carries it, re-read when the probes change size (the
  // font scale, the window's width). Measured before paint, so the first frame
  // is already laid out. In whole screen pixels (wholePixels), which each slice
  // is then given as its height.
  const hasProbes = songs.length > 0
  useLayoutEffect(() => {
    const probes = probesRef.current
    if (!probes) return undefined
    const measure = () => {
      const heights = new Float64Array(8)
      let gap = 0
      for (const probe of probes.children) {
        const element = probe as HTMLElement
        const kind = Number(element.dataset.poolKind)
        heights[kind] = wholePixels(element.getBoundingClientRect().height)
        if (element.classList.contains('is-after-group')) gap = wholePixels(parseFloat(getComputedStyle(element).marginTop) || 0)
      }
      setMeasured((current) => current.gap === gap && current.heights.every((height, kind) => height === heights[kind]) ? current : { heights, gap })
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const probe of probes.children) observer.observe(probe)
    return () => observer.disconnect()
  }, [hasProbes])

  const count = songs.length
  // One child per slot, in SLOT order: the slices are placed absolutely, so
  // their order in the DOM says nothing, and kept in slot order it never
  // changes. In index order the keys would rotate as the window slides and
  // React would move a node on every step.
  const slots = Math.max(1, slotsRef.current)
  const slices: Array<JSX.Element | null> = []
  for (let index = range.first; index <= range.last && index < count; index += 1) {
    const song = songs[index]
    const kind = groups.kinds[index]
    const slot = index % slots
    while (slices.length <= slot) slices.push(null)
    slices[slot] = (
      // Keyed by slot, not by song: the window is a constant length, so the
      // slice entering takes the leaving slice's element (poolListSlotWindow)
      // and only its text and its top change. Placed absolutely, so moving
      // the window lays out the slices that changed and nothing else.
      <div key={slot} className="pool-list-slot" style={{ top: offsets[index], '--pool-slice-height': `${measured.heights[kind]}px`, '--pool-slice-gap': `${measured.gap}px` } as CSSProperties}>
        <PoolSlice
          song={song}
          playing={song.id === playingId}
          kind={kind}
          afterGroup={index > 0 && (kind & SLICE_ARTIST_START) !== 0}
          artistCount={groups.artistCounts[index]}
          albumCount={groups.albumCounts[index]}
          mode={mode}
          folderDepth={groups.folderDepth}
          onPlay={playFromPoolList}
          onNarrow={narrowable ? narrowFromPoolList : undefined}
          narrowing={narrowing}
        />
      </div>
    )
  }
  const probeSong = songs[0]
  return (
    <>
      <div
        ref={listRef}
        className="pool-list-list"
        style={{ height: offsets[count] }}
        aria-label="Pool"
      >
        {slices}
        {probeSong ? (
          <div ref={probesRef} className="pool-list-probes" aria-hidden="true">
            {SLICE_KINDS.map((kind) => (
              <PoolSlice key={kind} song={probeSong} playing={false} kind={kind} afterGroup={(kind & SLICE_ARTIST_START) !== 0} artistCount={1} albumCount={1} mode={mode} folderDepth={groups.folderDepth} />
            ))}
          </div>
        ) : null}
      </div>
    </>
  )
}
