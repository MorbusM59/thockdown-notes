// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { promises as fs } from 'node:fs';
import path from 'node:path';

const isFree = (filePath: string) => fs.lstat(filePath).then(() => false, () => true);

/**
 * Where an export goes: `folderPath/fileName`, or, where that is taken, the
 * name with the time (`note (14-05).md`), then `v2`, `v3` and so on. An
 * export never replaces a file already there, which may not even be one of
 * the app's.
 */
export async function freeFilePath(folderPath: string, fileName: string, now = new Date()): Promise<string> {
  const plain = path.join(folderPath, fileName);
  if (await isFree(plain)) return plain;
  const two = (value: number) => String(value).padStart(2, '0');
  const extension = path.extname(fileName);
  const stem = `${fileName.slice(0, fileName.length - extension.length)} (${two(now.getHours())}-${two(now.getMinutes())})`;
  let candidate = path.join(folderPath, `${stem}${extension}`);
  for (let version = 2; !(await isFree(candidate)); version += 1) {
    candidate = path.join(folderPath, `${stem} v${version}${extension}`);
  }
  return candidate;
}
