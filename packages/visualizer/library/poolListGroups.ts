import type { LibraryChoice } from '@thockdown/visualizer/shared/poolSources'
import { songAlbumText, songArtistText, songPathParts, type MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'
import { comparePaths, type PlayMode } from '@thockdown/visualizer/shared/musicPool'

/**
 * THE POOL LIST'S GROUPS: artist mode groups adjacent artists and albums;
 * folder mode shows the first differing folder component and its child.
 * Deeper components still sort the list but stay hidden.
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
  /** The component index used for folder headings, or -1 in artist mode. */
  folderDepth: number
}

/** One pass over the list, run when the list changes (never while scrolling). */
export function poolListGroups(songs: readonly MusicSongEntry[], mode: PlayMode = 'artist', choice: LibraryChoice | null = null): PoolListGroups {
  const count = songs.length
  const kinds = new Uint8Array(count)
  const artistCounts = new Uint32Array(count)
  const albumCounts = new Uint32Array(count)
  // Narrowed to a folder, its heading is that folder, so the divider that
  // narrowed the pool stays on screen to be tapped again (poolSectionChoice).
  const folderDepth = mode !== 'folder' ? -1
    : choice?.[0] === 'folder' ? Math.max(0, choice[1].split('/').filter(Boolean).length - 1)
    : firstDivergentFolder(songs)
  let artistStart = 0
  let albumStart = 0
  let previousSection = ''
  let previousSubsection = ''
  for (let index = 0; index < count; index += 1) {
    const [section, subsection] = mode === 'folder'
      ? folderLabels(songs[index], folderDepth)
      : [songArtistText(songs[index]), songAlbumText(songs[index])]
    if (index === 0 || section !== previousSection) {
      if (index > 0) {
        kinds[index - 1] |= SLICE_ARTIST_END
        artistCounts[artistStart] = index - artistStart
        albumCounts[albumStart] = index - albumStart
      }
      kinds[index] = SLICE_ARTIST_START | SLICE_ALBUM_START
      artistStart = index
      albumStart = index
    } else if (subsection !== previousSubsection) {
      kinds[index] = SLICE_ALBUM_START
      albumCounts[albumStart] = index - albumStart
      albumStart = index
    }
    previousSection = section
    previousSubsection = subsection
  }
  if (count > 0) {
    kinds[count - 1] |= SLICE_ARTIST_END
    artistCounts[artistStart] = count - artistStart
    albumCounts[albumStart] = count - albumStart
  }
  return { kinds, artistCounts, albumCounts, folderDepth }
}

export function poolSectionText(song: MusicSongEntry, mode: PlayMode, folderDepth: number): string {
  return mode === 'folder' ? folderLabels(song, folderDepth)[0] : songArtistText(song)
}

export function poolSubsectionText(song: MusicSongEntry, mode: PlayMode, folderDepth: number): string {
  return mode === 'folder' ? folderLabels(song, folderDepth)[1] : songAlbumText(song)
}

/**
 * The library choice a tap on a song's section heading narrows the pool to
 * (poolSources.ts): its artist, or its folder at the heading's depth. Null
 * where the heading names no folder of the song's own (a song above the
 * headings' depth), since that folder would hold more than the heading.
 */
export function poolSectionChoice(song: MusicSongEntry, mode: PlayMode, folderDepth: number): LibraryChoice | null {
  if (mode !== 'folder') return ['artist', songArtistText(song)]
  const directories = songPathParts(song.filePath).slice(0, -1)
  return directories.length > folderDepth ? ['folder', directories.slice(0, folderDepth + 1).join('/')] : null
}

/** The same for its subsection label: the artist's album, or the next folder down. */
export function poolSubsectionChoice(song: MusicSongEntry, mode: PlayMode, folderDepth: number): LibraryChoice | null {
  if (mode !== 'folder') return ['artist', songArtistText(song), songAlbumText(song)]
  const directories = songPathParts(song.filePath).slice(0, -1)
  return directories.length > folderDepth + 1 ? ['folder', directories.slice(0, folderDepth + 2).join('/')] : null
}

function folderLabels(song: MusicSongEntry, depth: number): [string, string] {
  const directories = songPathParts(song.filePath).slice(0, -1)
  return [directories[depth] ?? directories[depth - 1] ?? 'Music', directories[depth + 1] ?? '']
}

function firstDivergentFolder(songs: readonly MusicSongEntry[]): number {
  if (songs.length === 0) return 0
  const paths = songs.map((song) => songPathParts(song.filePath).slice(0, -1))
  let shortest = Number.POSITIVE_INFINITY
  let deepest = 0
  for (const path of paths) {
    shortest = Math.min(shortest, path.length)
    deepest = Math.max(deepest, path.length)
  }
  let common = 0
  while (common < shortest && paths.every((path) => comparePaths(path[common], paths[0][common]) === 0)) common += 1
  return common < deepest ? common : Math.max(0, common - 1)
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
