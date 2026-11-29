/**
 * THE POOL'S SONG LIST on the dashboard, in place of its own content while
 * the dock's song field is pressed in (poolListView.ts). The same list as the
 * visualizer's (shared/poolQueue.ts: the pool in queue order, cut at the
 * playing song), drawn as the Songs tab draws a song grouped by artist: the
 * artist as an always-open section heading, the album as its sub-section
 * label, then the song's two-row card. Every song is its own group, so there
 * is nothing to fold or count, and nothing is edited here (a song leaves the
 * pool through its sets). A tap anywhere on an entry plays it, as a tap in the
 * visualizer's list does.
 *
 * WINDOWED, on the page's own scroller: every entry is the same height, so the
 * list's height is `count x pitch` exactly and the page scrollbar is exact;
 * only the entries near the viewport are mounted (poolListWindow.ts), each
 * placed at `index x pitch`, and React renders again only when the run of
 * mounted entries changes, not per scroll frame. The pitch is measured off a
 * mounted entry, so the font scale is followed rather than restated.
 *
 * When the queue moves under a reader scrolled down the list (a song ended),
 * the entry at the top of the screen is kept there; a song tapped here plays
 * and the list returns to its top, where that song now is.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { playFromPoolList, poolFromPlaying, readPoolQueue, subscribePoolQueue } from '@thockdown/visualizer/shared/poolQueue'
import { songAlbumText, songArtistText, songListTitleText, type MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'
import { SongLikes } from '@thockdown/visualizer/library/MusicLibraryPanel'
import { formatSongDuration } from '@thockdown/visualizer/library/songDuration'
import { poolListWindow } from './poolListWindow'

/** Entries mounted beyond each edge of the viewport, so a fling meets built entries. */
const OVERSCAN = 6

function PoolEntry({ song, playing, top }: { song: MusicSongEntry; playing: boolean; top: number }) {
  const title = songListTitleText(song)
  return (
    <section
      className="options-section sidebar-options-section mobile-pool-entry"
      style={{ transform: `translateY(${top}px)` }}
      aria-label={title}
      data-pool-entry=""
      onClick={() => playFromPoolList(song)}
    >
      <div className="sidebar-options-accordion">
        <div className="sidebar-options-section-heading is-fixed">
          <span className="fa-solid fa-user" aria-hidden="true" />
          <span className="options-music-song-heading">{songArtistText(song)}</span>
        </div>
        <div className="sidebar-options-accordion-body">
          <div className="options-subsection-label mobile-pool-album">{songAlbumText(song)}</div>
          <div className="options-curve-rows">
            <div className="options-curve-row options-music-song-row is-two-row">
              <div role="button" className={`options-curve-cell options-curve-display options-music-set-name ui-btn${playing ? ' is-active' : ''}`}>
                <span className="options-music-song-title">{title}</span>
                <span className="options-music-song-facts">
                  <SongLikes likes={song.likes} />
                  {song.durationSec > 0 ? <span className="options-music-song-duration">{formatSongDuration(song.durationSec)}</span> : null}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export function PoolSongList({ scrollerRef }: { scrollerRef: RefObject<HTMLElement | null> }) {
  const queue = useSyncExternalStore(subscribePoolQueue, readPoolQueue)
  const playingId = useSyncExternalStore(subscribeNowPlaying, () => readNowPlaying().song?.id)
  const songs = useMemo(() => queue.songs ? poolFromPlaying(queue.songs, playingId) : [], [queue.songs, playingId])
  const listRef = useRef<HTMLDivElement | null>(null)
  const [pitch, setPitch] = useState(0)
  const [range, setRange] = useState({ first: 0, last: 0 })
  const pitchRef = useRef(0)
  const songsRef = useRef(songs)
  const gapRef = useRef(0)

  /** Where the list starts in the scroller's content. */
  const listTop = useCallback((scroller: HTMLElement, list: HTMLElement) =>
    list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop, [])

  const update = useCallback(() => {
    const scroller = scrollerRef.current
    const list = listRef.current
    if (!scroller || !list) return
    const p = pitchRef.current
    // Unmeasured: mount the first entry alone, to measure it.
    const next = p > 0
      ? poolListWindow(scroller.scrollTop, scroller.clientHeight, listTop(scroller, list), p, songsRef.current.length, OVERSCAN)
      : { first: 0, last: Math.min(0, songsRef.current.length - 1) }
    setRange((current) => current.first === next.first && current.last === next.last ? current : next)
  }, [scrollerRef, listTop])

  // The list opens at its top.
  useLayoutEffect(() => { scrollerRef.current?.scrollTo({ top: 0 }) }, [scrollerRef])

  // A new queue: the entry at the top of the screen stays where it is. (A tap
  // has already returned the list to its top, where nothing needs keeping.)
  useLayoutEffect(() => {
    const previous = songsRef.current
    songsRef.current = songs
    const scroller = scrollerRef.current
    const list = listRef.current
    const p = pitchRef.current
    if (scroller && list && p > 0 && previous !== songs) {
      const base = listTop(scroller, list)
      const into = scroller.scrollTop - base
      const index = Math.floor(into / p)
      const anchor = into > 0 ? previous[index] : undefined
      const at = anchor ? songs.findIndex((song) => song.id === anchor.id) : -1
      if (at >= 0 && at !== index) scroller.scrollTop = base + at * p + (into - index * p)
    }
    update()
  }, [songs, scrollerRef, listTop, update])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    scroller.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [scrollerRef, update])

  // The pitch: a mounted entry's height plus the list's gap, re-read when an
  // entry changes size (the font scale, the window's width).
  useEffect(() => {
    const list = listRef.current
    if (!list) return undefined
    const measure = () => {
      const entry = list.querySelector<HTMLElement>('[data-pool-entry]')
      if (!entry) return
      const gap = parseFloat(getComputedStyle(list).rowGap) || 0
      const next = entry.offsetHeight + gap
      gapRef.current = gap
      if (next === pitchRef.current) return
      pitchRef.current = next
      setPitch(next)
      update()
    }
    const observer = new ResizeObserver(measure)
    const watch = () => {
      observer.disconnect()
      const entry = list.querySelector<HTMLElement>('[data-pool-entry]')
      if (entry) observer.observe(entry)
      measure()
    }
    watch()
    const mutations = new MutationObserver(watch)
    mutations.observe(list, { childList: true })
    return () => {
      observer.disconnect()
      mutations.disconnect()
    }
  }, [update])

  const count = songs.length
  // Every entry and the gaps between them; no gap after the last.
  const height = pitch > 0 && count > 0 ? count * pitch - gapRef.current : 0
  const entries: JSX.Element[] = []
  for (let index = range.first; index <= range.last && index < count; index += 1) {
    const song = songs[index]
    entries.push(<PoolEntry key={song.id} song={song} playing={song.id === playingId} top={index * pitch} />)
  }
  return (
    <div
      ref={listRef}
      className="mobile-pool-list"
      style={{ height }}
      aria-label="Pool"
      // A tap plays its song, which the re-cut puts at the top: go there.
      onClickCapture={() => { scrollerRef.current?.scrollTo({ top: 0 }) }}
    >
      {entries}
    </div>
  )
}
