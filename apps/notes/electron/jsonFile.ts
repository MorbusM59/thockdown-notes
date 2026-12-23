// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { promises as fs } from 'node:fs';
import path from 'node:path';

const isObject = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

/**
 * The object in one of the app's own JSON files, or null when there is none.
 *
 * A file that is there and cannot be read or is not such an object is moved
 * aside first, under its name and the time. Its caller goes on with the
 * defaults, and the next save writes those over whatever is at the path: the
 * file it could not read would be gone, with every setting that might still
 * have been recovered from it.
 */
export async function readJsonObject(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (isObject(value)) return value;
    throw new Error('not a JSON object');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    const extension = path.extname(filePath);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const aside = `${filePath.slice(0, filePath.length - extension.length)}.unreadable-${stamp}${extension}`;
    const moved = await fs.rename(filePath, aside).then(() => true, () => false);
    console.error('[state] could not read a file; going on with the defaults', { filePath, keptAs: moved ? aside : null, error });
    return null;
  }
}
