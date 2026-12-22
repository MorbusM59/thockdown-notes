/**
 * THOCKDOWN TAGS in the content pane (shared/songTags.ts), in both apps: a
 * six-column grid of half-height rows sitting at the bottom of the pane,
 * above the dock that opened it.
 *
 * SongTagEditor, while a song's tags are edited (songTagsEdit.ts: a hold on
 * its card), top to bottom:
 *
 *   tag 5 | trash 1        one row for each of the song's tags
 *   tag 3 | tag 3          every other tag in the library: a tap adds it
 *   ...   | + 3            and last the plus, which opens a field for a new one
 *
 * PoolTagPicker, while the pool line is open (Dashboard.tsx): the tags the
 * pool's songs carry, three columns each, a tap narrowing the pool to the
 * songs that also carry it and returning to the pool list; opened again, a
 * tag picked is left out (every song left carries
 * it), so what remains is what can narrow it further.
 */
import { showDashboardPage } from '../soundkeeper/dashboardPage'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { readNowPlaying, subscribeNowPlaying } from '../sound/nowPlaying'
import { readPoolQueue, subscribePoolQueue } from '../shared/poolQueue'
import { remainingPoolTagsByKind, sameTag, TAG_KIND_LABELS, tagName, withoutTag, withTag, MAX_TAG_LENGTH } from '../shared/songTags'
import { songTitleText } from '../shared/audioPlayer'

const BUTTON = 'btn-icon options-chip options-loadout-btn song-tags-btn'

/** The field a new tag is typed in, in the plus's place: Enter adds it, Escape or leaving it drops it. */
function NewTagField({ onAdd, onClose }: { onAdd: (name: string) => void; onClose: () => void }) {
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    input.current?.focus()
    // A press never moves the keyboard (focusOwnership.ts), so a press elsewhere leaves the field here.
    const onPress = (event: PointerEvent) => {
      const field = input.current
      if (field && event.target instanceof Node && !field.contains(event.target)) field.blur()
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [])
  return (
    <input
      ref={input}
      className="options-curve-cell options-curve-field song-tags-field"
      type="text"
      maxLength={MAX_TAG_LENGTH}
      placeholder="New tag..."
      aria-label="New tag: Enter adds it"
      spellCheck={false}
      autoComplete="off"
      onBlur={onClose}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.preventDefault()
        const name = tagName(event.currentTarget.value)
        if (event.key === 'Enter' && name) onAdd(name)
        event.currentTarget.blur()
      }}
    />
  )
}

export function SongTagEditor({ songId, className = '' }: { songId: number; className?: string }) {
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const songTags = nowPlaying.songTags
  const [typing, setTyping] = useState(false)
  if (!songTags) return null
  const own = songTags.bySong.get(songId) ?? []
  const others = songTags.library.filter((tag) => !own.some((mine) => sameTag(mine, tag)))
  const set = (tags: readonly string[]) => songTags.setTags(songId, tags)
  const song = nowPlaying.song?.id === songId ? nowPlaying.song : null
  return (
    <div className={`song-tags ${className}`} role="group" aria-label={song ? `Tags of ${songTitleText(song)}` : 'Tags of the song'}>
      <div className="song-tags-grid">
        {own.map((tag) => [
          <div key={`own-${tag}`} className="options-curve-cell options-curve-display song-tags-name">
            <span>{tag}</span>
          </div>,
          <button
            key={`trash-${tag}`}
            type="button"
            className={BUTTON}
            aria-label={`Remove the tag ${tag}`}
            onClick={() => set(withoutTag(own, tag))}
          >
            <span className="fa-solid fa-trash-can" aria-hidden="true" />
          </button>,
        ])}
        {others.map((tag) => (
          <button
            key={`add-${tag}`}
            type="button"
            className={`${BUTTON} song-tags-choice`}
            aria-label={`Add the tag ${tag}`}
            onClick={() => set(withTag(own, tag, songTags.library))}
          >
            <span className="song-tags-text">{tag}</span>
          </button>
        ))}
        {typing
          ? <NewTagField onAdd={(name) => set(withTag(own, name, songTags.library))} onClose={() => setTyping(false)} />
          : (
            <button type="button" className={`${BUTTON} song-tags-choice`} aria-label="A new tag" onClick={() => setTyping(true)}>
              <span className="fa-solid fa-plus" aria-hidden="true" />
            </button>
          )}
      </div>
    </div>
  )
}

export function PoolTagPicker({ className = '' }: { className?: string }) {
  const nowPlaying = useSyncExternalStore(subscribeNowPlaying, readNowPlaying)
  const queue = useSyncExternalStore(subscribePoolQueue, readPoolQueue)
  const picked = nowPlaying.pool?.tags
  const bySong = nowPlaying.songTags?.bySong
  // Every kind a song in the pool carries: the reader's own Thockdown Tags (as edited now, where the
  // app keeps them apart from the entry) and the file's own, read-only, each under its kind's name.
  const remaining = useMemo(
    () => (queue.songs
      ? remainingPoolTagsByKind(queue.songs.map((song) => ({ customTags: bySong?.get(song.id) ?? song.customTags, embeddedTags: song.embeddedTags })), picked ?? [])
      : []),
    [queue.songs, bySong, picked],
  )
  return (
    <div className={`song-tags ${className}`} role="group" aria-label="Narrow the pool by tag">
      <div className="song-tags-grid">
        {remaining.flatMap(({ kind, tags }) => [
          <div key={`kind-${kind}`} className="song-tags-kind">{TAG_KIND_LABELS[kind]}</div>,
          ...tags.map((tag) => (
            <button
              key={`${kind}-${tag}`}
              type="button"
              className={`${BUTTON} song-tags-choice`}
              aria-label={`Play only songs with the ${TAG_KIND_LABELS[kind]} ${tag}`}
              onClick={() => {
                nowPlaying.addPoolTag({ kind, name: tag })
                // Picked: back to the pool list, which now shows the narrowed pool.
                showDashboardPage('songs')
              }}
            >
              <span className="song-tags-text">{tag}</span>
            </button>
          )),
        ])}
      </div>
    </div>
  )
}
