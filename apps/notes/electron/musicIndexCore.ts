// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { IndexedMusicFile } from '@thockdown/visualizer/shared/audioPlayer'
import { AUDIO_EXTENSIONS } from '@thockdown/visualizer/shared/audioPlayer'
import { readAudioDuration } from '@thockdown/visualizer/shared/audioDuration'
import { readAudioTags } from '@thockdown/visualizer/shared/audioTags'
import { withFileAudioSource } from './fileAudioSource'

/**
 * Paths to add to the library, files and folders alike, whichever way they
 * arrived (the file dialog, the folder dialog, a drop from the file manager):
 * a folder is searched through for its audio files, a file is taken if it is
 * one, and a path that cannot be read is skipped.
 */
export type MusicIndexRequest = { paths: string[] }

/** Files read at once. Node runs file operations on four threads by default, so more would only queue there. */
const INDEX_LANES = 4

export async function indexMusicRequest(request: MusicIndexRequest): Promise<IndexedMusicFile[]> {
  const filePaths: string[] = []
  for (const entry of request.paths) {
    let stats
    try {
      stats = await fs.stat(entry)
    } catch {
      continue
    }
    if (stats.isDirectory()) filePaths.push(...await audioFilesIn(entry))
    else if (stats.isFile() && isAudioFile(entry)) filePaths.push(entry)
  }

  // In the order found, whichever read ends first. Each lane holds one file
  // open and waits for a few small reads of it at a time.
  const indexed = new Array<IndexedMusicFile>(filePaths.length)
  let next = 0
  const lane = async () => {
    while (next < filePaths.length) {
      const at = next
      next += 1
      indexed[at] = await indexFile(filePaths[at])
    }
  }
  await Promise.all(Array.from({ length: INDEX_LANES }, lane))
  return indexed
}

/** A file's tags and length (shared/audioTags.ts, shared/audioDuration.ts); one that cannot be read has neither and says so (`unread`). */
async function indexFile(filePath: string): Promise<IndexedMusicFile> {
  const facts = await withFileAudioSource(filePath, async (source) => ({
    ...await readAudioTags(source),
    // 0 when the file does not say (`MusicSongEntry.durationSec`).
    durationSec: await readAudioDuration(source) ?? 0,
  }))
  return { filePath, ...(facts ?? { title: '', artist: '', album: '', durationSec: 0, unread: true }) }
}

async function audioFilesIn(folderPath: string): Promise<string[]> {
  const results: string[] = []
  const scan = async (directory: string): Promise<void> => {
    // A folder that cannot be read (a protected system folder, a broken
    // junction) is skipped, so one of them never costs the rest of the tree.
    let entries
    try {
      entries = await fs.readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const filePath = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        await scan(filePath)
      } else if (entry.isFile() && isAudioFile(filePath)) {
        results.push(filePath)
      }
    }
  }
  await scan(folderPath)
  return results
}

function isAudioFile(filePath: string): boolean {
  return AUDIO_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}
