import { songAlbumText, songArtistText, type MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'

/**
 * THE POOL LIST'S GROUPS: adjacent songs of one artist share one container,
 * and adjacent songs of one album under it share one album label, exactly as
 * the Songs tab's by-artist grouping draws them, but WITHOUT reordering: the
 * list stays in queue order, so an artist who comes back later starts a new
 * container. Artists and albums are compared as shown (`no artist` matches
 * `no artist`), since what reads as one group must be one group.
 *
 * Each song is one SLICE of its container, and a slice is one of a few kinds
 * (`SLICE_*` bits): whether it opens the container (the artist heading and the
 * top cap), opens an album (the album label), and closes the container (the
 * bottom cap). A slice's height depends on its kind alone, so the whole list's
 * layout is one prefix sum over measured kind heights (`sliceOffsets`).
 */
export const SLICE_ARTIST_START = 1
export const SLICE_ALBUM_START = 2
export const SLICE_ARTIST_END = 4

/** Every kind that can occur: an artist start always starts an album. */
export const SLICE_KINDS: readonly number[] = [
  SLICE_ARTIST_START | SLICE_ALBUM_START,
  SLICE_ARTIST_START | SLICE_ALBUM_START | SLICE_ARTIST_END,
  SLICE_ALBUM_START,
  SLICE_ALBUM_START | SLICE_ARTIST_END,
  0,
  SLICE_ARTIST_END,
]

export interface PoolListGroups {
  /** Per song, its slice kind. */
  kinds: Uint8Array
  /** Per song opening an artist run, the run's length; per song opening an album run, that run's length. 0 elsewhere. */
  artistCounts: Uint32Array
  albumCounts: Uint32Array
}

/** One pass over the list, run when the list changes (never while scrolling). */
export function poolListGroups(songs: readonly MusicSongEntry[]): PoolListGroups {
  const count = songs.length
  const kinds = new Uint8Array(count)
  const artistCounts = new Uint32Array(count)
  const albumCounts = new Uint32Array(count)
  let artistStart = 0
  let albumStart = 0
  let previousArtist = ''
  let previousAlbum = ''
  for (let index = 0; index < count; index += 1) {
    const artist = songArtistText(songs[index])
    const album = songAlbumText(songs[index])
    if (index === 0 || artist !== previousArtist) {
      if (index > 0) {
        kinds[index - 1] |= SLICE_ARTIST_END
        artistCounts[artistStart] = index - artistStart
        albumCounts[albumStart] = index - albumStart
      }
      kinds[index] = SLICE_ARTIST_START | SLICE_ALBUM_START
      artistStart = index
      albumStart = index
    } else if (album !== previousAlbum) {
      kinds[index] = SLICE_ALBUM_START
      albumCounts[albumStart] = index - albumStart
      albumStart = index
    }
    previousArtist = artist
    previousAlbum = album
  }
  if (count > 0) {
    kinds[count - 1] |= SLICE_ARTIST_END
    artistCounts[artistStart] = count - artistStart
    albumCounts[albumStart] = count - albumStart
  }
  return { kinds, artistCounts, albumCounts }
}

/**
 * Where each slice starts, from the list's top, and (as the last element)
 * the list's height: the kinds' heights summed, with `groupGap` before every
 * container but the first. `heights` is indexed by kind.
 */
export function sliceOffsets(kinds: Uint8Array, heights: ArrayLike<number>, groupGap: number): Float64Array {
  const offsets = new Float64Array(kinds.length + 1)
  for (let index = 0; index < kinds.length; index += 1) {
    const kind = kinds[index]
    const gap = index > 0 && (kind & SLICE_ARTIST_START) ? groupGap : 0
    offsets[index + 1] = offsets[index] + gap + heights[kind]
  }
  return offsets
}
