// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { promises as fs } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';

/**
 * Where no sibling can stand: the folder is read-only while the file is not,
 * or the file's name is already as long as a name can be.
 */
const NO_SIBLING_CODES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENAMETOOLONG']);
/** On Windows, a rename over a file another process holds open (an antivirus scan, a search indexer). */
const RENAME_REFUSED_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** The latest write to each path, for the next one to wait for: they share one temporary name. */
const writesByPath = new Map<string, Promise<void>>();

/**
 * Replaces `filePath`'s contents with `data` so that, whenever the process
 * dies or the power goes, the file holds either its old contents or its new
 * ones -- never a truncated or empty file.
 *
 * The data goes to a hidden sibling first and is flushed to disk BEFORE the
 * rename that puts it in place: a rename can reach the disk ahead of the
 * data it points at, and a power cut between the two leaves an empty file
 * where the last good one was. The original's permissions are carried over,
 * since the rename puts a new file in its place. A symbolic link is
 * followed, so it is the file it names that is replaced and not the link.
 *
 * Where there can be no sibling, or the rename is refused, the file is
 * written in place instead, and flushed. Never because the data did not
 * fit: writing in place would first throw away the contents that do.
 *
 * Writes to one file run one after another, in the order asked for.
 */
export function writeFileDurably(filePath: string, data: string | Uint8Array): Promise<void> {
  // Queued synchronously, before anything is awaited, so the order of the
  // calls is the order of the writes.
  const key = path.resolve(filePath);
  const previous = writesByPath.get(key) ?? Promise.resolve();
  const write = previous.then(async () => replaceFile(await fs.realpath(key).catch(() => key), data));
  // A failed write is its own caller's to hear about, not the next one's.
  const settled = write.catch(() => undefined).then(() => {
    if (writesByPath.get(key) === settled) writesByPath.delete(key);
  });
  writesByPath.set(key, settled);
  return write;
}

async function replaceFile(filePath: string, data: string | Uint8Array): Promise<void> {
  const tempPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.thockdown-tmp`);
  const mode = await fs.stat(filePath).then((stats) => stats.mode & 0o7777, () => undefined);
  let sibling: FileHandle;
  try {
    // One left behind by a crash may carry the permissions of a read-only original.
    await fs.rm(tempPath, { force: true });
    // With the original's permissions from the start, so that what others may
    // not read is not readable beside it either.
    sibling = await fs.open(tempPath, 'w', mode);
  } catch (error) {
    if (!NO_SIBLING_CODES.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
    await writeInPlace(filePath, data);
    return;
  }
  try {
    await writeAndFlush(sibling, data, mode);
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true });
    const { code, syscall } = error as NodeJS.ErrnoException;
    if (syscall !== 'rename' || !RENAME_REFUSED_CODES.has(code ?? '')) throw error;
    await writeInPlace(filePath, data);
  }
}

async function writeInPlace(filePath: string, data: string | Uint8Array): Promise<void> {
  await writeAndFlush(await fs.open(filePath, 'w'), data, undefined);
}

async function writeAndFlush(handle: FileHandle, data: string | Uint8Array, mode: number | undefined): Promise<void> {
  try {
    await handle.writeFile(data);
    // Set again, since `open` takes the process's umask off it. Some file systems (FAT, network shares) have no permissions to set.
    if (mode !== undefined) await handle.chmod(mode).catch(() => undefined);
    await handle.sync();
  } finally {
    await handle.close();
  }
}
