// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
/**
 * A song file on disk as the shared tag and duration readers take it
 * (@thockdown/visualizer/shared/audioFileSource.ts): each read is one
 * positional read of the open file, which the operating system answers from
 * its cache, so nothing is read ahead.
 */

import { promises as fs } from 'node:fs'
import type { AudioFileSource } from '@thockdown/visualizer/shared/audioFileSource'

/**
 * `read` given the file at `filePath`, closed after; null when the file cannot
 * be opened or a read of it fails. The shared readers answer a failed read with
 * "no tags", which here would pass for a file that has none.
 */
export async function withFileAudioSource<T>(filePath: string, read: (source: AudioFileSource) => Promise<T>): Promise<T | null> {
  let handle: fs.FileHandle
  try {
    handle = await fs.open(filePath, 'r')
  } catch {
    return null
  }
  let failed = false
  try {
    const { size } = await handle.stat()
    const result = await read({
      size,
      async read(offset, length) {
        const wanted = Math.max(0, Math.min(length, size - offset))
        if (wanted === 0) return new Uint8Array(0)
        const buffer = new Uint8Array(wanted)
        try {
          const { bytesRead } = await handle.read(buffer, 0, wanted, offset)
          return buffer.subarray(0, bytesRead)
        } catch (error) {
          failed = true
          throw error
        }
      },
    })
    return failed ? null : result
  } catch {
    return null
  } finally {
    await handle.close()
  }
}
