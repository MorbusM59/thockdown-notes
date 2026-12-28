// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { promises as fs } from 'node:fs';
import { decodeTextFile, encodeTextFile, NEW_FILE_FORM } from '@thockdown/notes/text/textFileForm';
import { writeFileDurably } from './durableWrite';

/** The reader's own text files on disk, each kept in the form it has (textFileForm.ts). */

export async function readTextFile(filePath: string): Promise<string> {
  return decodeTextFile(await fs.readFile(filePath)).text;
}

/**
 * Writes `text` to a file in the form the file has now, and reads it back:
 * true only when the disk holds exactly what was written.
 */
export async function saveTextFile(filePath: string, text: string): Promise<boolean> {
  const form = await fs.readFile(filePath).then(
    (bytes) => (bytes.length > 0 ? decodeTextFile(bytes).form : NEW_FILE_FORM),
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return NEW_FILE_FORM;
      throw error;
    },
  );
  const bytes = encodeTextFile(text, form);
  await writeFileDurably(filePath, bytes);
  return Buffer.from(bytes).equals(await fs.readFile(filePath));
}
