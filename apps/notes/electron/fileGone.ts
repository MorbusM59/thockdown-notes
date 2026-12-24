// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
/**
 * Whether a file that will not open is GONE (deleted, renamed, or its folder
 * moved away) or only out of reach (an unplugged drive, a share that is
 * offline, a folder that may not be read). What is recorded about a file may
 * be deleted only for the first.
 *
 * The file system answers "no such file" for both, so the question goes to
 * the nearest folder above the file that still exists. If that folder holds
 * other things, it is there and the file is not in it. An empty one may be
 * the place a drive is mounted at, and one that drives are mounted IN
 * (`/Volumes`, `/media/<user>`) says nothing about a drive missing from it.
 * Nor does the root of a file system: another drive may have taken the letter
 * (`E:\\`). And where a link stands whose target is not there, the target is
 * what is out of reach.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

/** Folders whose entries are mounted drives: macOS, then the places Linux desktops and people mount at, network shares included. */
const MOUNT_PARENTS = [/^\/Volumes$/, /^\/media(\/[^/]+)?$/, /^\/run\/media(\/[^/]+)?$/, /^\/mnt$/, /^\/run\/user\/\d+\/gvfs$/]

export function isMountParent(folder: string): boolean {
  return path.parse(folder).root === folder || MOUNT_PARENTS.some((pattern) => pattern.test(folder))
}

export async function isFileGone(filePath: string): Promise<boolean> {
  let folder = filePath
  do {
    if (!await isMissing(folder) || await isLink(folder)) return false
    const above = path.dirname(folder)
    // The drive letter or share itself is not there.
    if (above === folder) return false
    folder = above
  } while (await isMissing(folder))
  if (isMountParent(folder)) return false
  const entries = await fs.readdir(folder).catch(() => [])
  return entries.length > 0
}

/** Whether a link (a Windows junction included) stands at a path, whatever it points to. */
async function isLink(target: string): Promise<boolean> {
  return fs.lstat(target).then((stat) => stat.isSymbolicLink(), () => false)
}

/** Missing as the file system says it: any other failure (no permission, a device error) is not an answer. */
async function isMissing(target: string): Promise<boolean> {
  try {
    await fs.stat(target)
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
}
