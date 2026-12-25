import { createPoolFilterMatcher, rememberedPoolSearchText, songAlbumText, songArtistText, songListTitleText, songPathParts, type ListedSong } from '@thockdown/visualizer/shared/audioPlayer'

/**
 * The SET LIST: one music set's songs, as the Music Library shows them in the
 * sidebar (`packages/visualizer/library/MusicLibraryPanel.tsx`), grouped one of two ways.
 * By FOLDER, each folder is a subsection named by its last folder level and
 * divided by file type; by ARTIST, each artist is a subsection divided by
 * album. Songs are alphabetical inside a divider. Kept free of the DOM so the
 * main process's `sanitizeMenu` can use the grouping setting.
 */

export const MUSIC_SET_LIST_GROUPINGS = ['folder', 'artist'] as const

export type MusicSetListGrouping = typeof MUSIC_SET_LIST_GROUPINGS[number]

export const DEFAULT_MUSIC_SET_LIST_GROUPING: MusicSetListGrouping = 'folder'

export function sanitizeMusicSetListGrouping(value: unknown): MusicSetListGrouping {
  return (MUSIC_SET_LIST_GROUPINGS as readonly unknown[]).includes(value)
    ? value as MusicSetListGrouping
    : DEFAULT_MUSIC_SET_LIST_GROUPING
}

export type MusicSetListDivider = { label: string; songs: ListedSong[] }

/** A subsection: `key` is unique (a folder's whole path), `label` is what the heading shows. */
export type MusicSetListGroup = { key: string; label: string; dividers: MusicSetListDivider[] }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** The song's folder, every level of it, as one key; empty for a bare file name. */
function folderOf(filePath: string): string {
  return songPathParts(filePath).slice(0, -1).join('/')
}

function lastFolderLevel(folder: string): string {
  return folder.split('/').at(-1) ?? folder
}

function extensionOf(filePath: string): string {
  const file = songPathParts(filePath).at(-1) ?? ''
  const dot = file.lastIndexOf('.')
  return dot <= 0 ? '' : file.slice(dot).toLowerCase()
}

function bucket<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const buckets = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const list = buckets.get(key)
    if (list) list.push(item)
    else buckets.set(key, [item])
  }
  return buckets
}

/** A set's songs made ready to be listed: by title, with what a filter reads of each kept from one letter to the next. */
export type MusicSetSongs = { songs: readonly ListedSong[]; textOf: ReturnType<typeof rememberedPoolSearchText> }

export function musicSetSongs(songs: readonly ListedSong[]): MusicSetSongs {
  return {
    songs: songs.map((song) => ({ song, title: songListTitleText(song) }))
      .sort((a, b) => collator.compare(a.title, b.title))
      .map(({ song }) => song),
    textOf: rememberedPoolSearchText(),
  }
}

/** The songs matching `query` (the visualizer's pool-filter syntax), grouped for the set list. */
export function groupMusicSetList({ songs, textOf }: MusicSetSongs, grouping: MusicSetListGrouping, query: string): MusicSetListGroup[] {
  const shown = songs.filter(createPoolFilterMatcher({ query, enabled: true }, textOf))
  const groupKey = grouping === 'folder' ? (song: ListedSong) => folderOf(song.filePath) : songArtistText
  const dividerKey = grouping === 'folder'
    ? (song: ListedSong) => extensionOf(song.filePath) || 'no file type'
    : songAlbumText

  // Grouping keeps the songs' order, so each divider's are by title already.
  const groups: MusicSetListGroup[] = [...bucket(shown, groupKey)].map(([key, members]) => ({
    key,
    label: grouping === 'folder' ? lastFolderLevel(key) : key,
    dividers: [...bucket(members, dividerKey)]
      .map(([label, dividerSongs]) => ({ label, songs: dividerSongs }))
      .sort((a, b) => collator.compare(a.label, b.label)),
  }))
  return groups.sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.key, b.key))
}
