import { memo } from 'react'
import { HoverActions, type HoverAction } from '@thockdown/interaction/HoverActions'
import { songListTitleText, type ListedSong } from '@thockdown/visualizer/shared/audioPlayer'
import { formatSongDuration } from './songDuration'
import { songCardHoldProps } from './songTagsEdit'

const NO_ACTIONS: readonly HoverAction[] = []

/**
 * A SONG'S CARD, in every list of songs on both apps (a set's songs, the
 * pool): one row, one control. It holds the song's title, cut with an ellipsis,
 * and its duration, which the remove action replaces on hover. A song that is
 * liked or disliked has a square chip split off the card's left end that says
 * how much (`SongLikes`), so such songs stand out in the list; any other
 * song's title takes the whole width.
 * The row is as tall as its line of text and a regular padding above and
 * below it (library.css), so every card of a list is one height.
 *
 * A hold anywhere on it shows the song's Thockdown Tags (songTagsEdit.ts).
 * Its tap is `onPlay`, or its container's where the container takes it (the
 * pool's slices). Memoized, with callbacks taking the song, so a reused card
 * renders again only when what it shows changed.
 */
export const SongCard = memo(function SongCard({ song, looksPressable = false, playing = false, tooltip, removeLabel, onPlay, onRemove, inert = false }: {
  song: ListedSong
  /** Drawn as a button: a hovered, a pressed and (while `playing`) a held-down look. */
  looksPressable?: boolean
  playing?: boolean
  tooltip?: string
  /** What the remove action takes the song from; with `onRemove`. */
  removeLabel?: string
  onPlay?: (song: ListedSong) => void
  onRemove?: (song: ListedSong) => void
  /** A card only measured, never seen: it takes no press. */
  inert?: boolean
}) {
  const title = songListTitleText(song)
  const duration = song.durationSec > 0 ? <span className="options-music-song-duration">{formatSongDuration(song.durationSec)}</span> : null
  const actions = onRemove ? [{ icon: 'fa-xmark', label: `Remove ${title} from ${removeLabel}`, onHold: () => onRemove(song) }] : NO_ACTIONS
  const look = `options-curve-cell options-curve-display${looksPressable ? ' ui-btn' : ''}${playing ? ' is-active' : ''}`
  return (
    <div
      role="button"
      className="options-curve-row options-music-song-row options-song-card"
      data-hover-host=""
      data-tooltip={tooltip}
      onClick={onPlay ? () => onPlay(song) : undefined}
      {...(inert ? {} : songCardHoldProps(song.id))}
    >
      {song.likes !== 0 ? <div className={`${look} options-song-card-likes`}><SongLikes likes={song.likes} /></div> : null}
      <div className={`${look} options-music-set-name`}>
        <span className="options-music-song-title">{title}</span>
        <HoverActions rest={duration} actions={actions} />
      </div>
    </div>
  )
})

/**
 * How much a song is liked (`musicPool.ts`'s likes): the number of steps, or a
 * caret down for a disliked song.
 */
function SongLikes({ likes }: { likes: number }) {
  return likes > 0
    ? <span role="img" aria-label={`Liked ${likes}`}>{likes}</span>
    : <span className="fa-solid fa-caret-down" role="img" aria-label={`Disliked ${-likes}`} />
}
