/**
 * ADDING A FOLDER, in the two phases the Songs dock's bar shows one after
 * the other (musicIndexing.ts): SCANNING walks the tree a few folders a
 * call, then INDEXING reads the tags of the songs new to the library
 * (songFacts.ts), the dock told after every call and every song. The songs
 * reach the library as they are found (`onSongs`): those already in it once
 * the tree is listed, each new one as soon as it is read.
 *
 * Scanning counts FOLDERS: listed, of those found so far (the total rises as
 * subfolders turn up). Each folder is a round trip to the documents
 * provider: about ten seconds for 500 folders on a device, which in one call
 * held the bar at 0 / 0 for all of it. Indexing counts SONGS: accounted for,
 * either already in the library (nothing to read) or read, of every audio
 * file found.
 */
import type { MusicIndexing } from '@thockdown/visualizer/sound/musicIndexing'
import type { NativeMusicPlugin, ScannedSong } from './nativeMusic'
import { describeSongs } from './songFacts'
import { fileKeyOf, namedSong } from './musicLibrary'
import { isAudioFilePath } from '@thockdown/visualizer/shared/audioPlayer'

/** Folders listed per call: enough that the bridge's round trip is not the cost, few enough that the bar moves. */
export const LIST_BATCH = 8

export interface FolderScan {
  /** Every audio file in the tree. */
  paths: string[]
  /** The files that were not in `known`, described. */
  added: ScannedSong[]
}

export async function scanFolder(
  plugin: Pick<NativeMusicPlugin, 'listFolders' | 'readSongRanges' | 'closeSongs'>,
  uri: string,
  /** The folder of the tree `uri` to walk, by document id; null for the whole tree. */
  from: string | null,
  known: ReadonlySet<string>,
  publish: (progress: MusicIndexing) => void,
  onSongs: (paths: readonly string[], added: readonly ScannedSong[]) => void,
): Promise<FolderScan> {
  const paths: string[] = []
  const fresh: string[] = []
  const nameOf = new Map<string, string>()
  // The folder walked is the first one found; a call naming none lists the tree's root.
  let found = 1
  let listed = 0
  let pending: string[] = from === null ? [] : [from]
  publish({ scanning: { done: 0, total: found }, indexing: null })
  while (listed < found) {
    const batch = pending.slice(0, LIST_BATCH)
    const step = await plugin.listFolders({ uri, folders: batch })
    listed += Math.max(1, batch.length)
    found += step.folders.length
    pending = [...pending.slice(LIST_BATCH), ...step.folders]
    step.paths.forEach((path, index) => {
      const name = step.names[index] ?? ''
      // A format the phone cannot decode is not a song here.
      if (!isAudioFilePath(path) && !isAudioFilePath(name)) return
      paths.push(path)
      if (known.has(fileKeyOf(path))) return
      fresh.push(path)
      nameOf.set(path, name)
    })
    publish({ scanning: { done: listed, total: found }, indexing: null })
  }
  const scanning = { done: listed, total: found }
  const alreadyKnown = paths.length - fresh.length
  publish({ scanning, indexing: { done: alreadyKnown, total: paths.length } })
  onSongs(paths, [])
  const named = (song: ScannedSong) => namedSong(song, nameOf.get(song.filePath) ?? '')
  const added = await describeSongs(plugin, fresh, (song, done) => {
    onSongs([], [named(song)])
    publish({ scanning, indexing: { done: alreadyKnown + done, total: paths.length } })
  })
  return { paths, added: added.map(named) }
}
