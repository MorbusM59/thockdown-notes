import { createHash } from 'node:crypto';
import path from 'node:path';
import type { NotePlatform } from '@thockdown/notes/store/notePlatform';
import { isSealedNoteId } from '../src/shared/helpGuide';
import { readTextFile, saveTextFile } from './textFile';

export const notePlatform: NotePlatform = {
  sha256: (data) => createHash('sha256').update(data).digest('hex'),
  utf8Length: (text) => Buffer.byteLength(text, 'utf8'),
  isSealed: isSealedNoteId,
  files: { nameOf: path.basename, read: readTextFile, save: saveTextFile },
};
