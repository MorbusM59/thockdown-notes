// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { isUtf8 } from 'node:buffer';
import { promises as fs } from 'node:fs';
import { writeFileDurably } from './durableWrite';

/**
 * The reader's own text files, read and written in the FORM each file has:
 * its encoding, its byte order mark and its line endings. A note holds plain
 * text with `\n`; what the file adds to that is looked up in the file as it
 * stands when it is saved, so nothing has to remember it and a file changed
 * by another program in between is still answered for.
 *
 * Read as UTF-8 regardless, a UTF-16 or Windows-1252 file showed wrong
 * characters, and saving it wrote those over the right ones.
 */
export interface TextFileForm {
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';
  byteOrderMark: boolean;
  lineEnding: '\n' | '\r\n' | '\r';
}

const NEW_FILE_FORM: TextFileForm = { encoding: 'utf-8', byteOrderMark: false, lineEnding: '\n' };

const BYTE_ORDER_MARK = '\uFEFF';

/**
 * What bytes 0x80 to 0x9F mean in Windows-1252; every other byte is the code
 * point of the same number. The five bytes it leaves undefined keep theirs
 * too, so every byte has one character and back.
 */
const WINDOWS_1252_HIGH = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F'
  + '\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';

function decodeWindows1252(bytes: Buffer): string {
  return bytes.toString('latin1').replace(/[\u0080-\u009F]/g, (character) => WINDOWS_1252_HIGH[character.charCodeAt(0) - 0x80]);
}

/** Null when the text holds a character Windows-1252 has no byte for. */
function encodeWindows1252(text: string): Buffer | null {
  const bytes = Buffer.alloc(text.length);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80 || (code >= 0xA0 && code <= 0xFF)) {
      bytes[index] = code;
      continue;
    }
    const high = WINDOWS_1252_HIGH.indexOf(text[index]);
    if (high < 0) return null;
    bytes[index] = 0x80 + high;
  }
  return bytes;
}

/** The line ending most of the text's lines have; `\n` for a text of one line. */
function lineEndingOf(text: string): TextFileForm['lineEnding'] {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (const [ending] of text.matchAll(/\r\n|\r|\n/g)) {
    if (ending === '\r\n') crlf += 1;
    else if (ending === '\n') lf += 1;
    else cr += 1;
  }
  if (crlf > lf && crlf >= cr) return '\r\n';
  return cr > lf ? '\r' : '\n';
}

/** UTF-16 without a mark: Latin text in it is zero at every other byte, which no text file in another encoding has at all. */
function unmarkedUtf16(bytes: Buffer): 'utf-16le' | 'utf-16be' | null {
  if (bytes.length % 2 !== 0) return null;
  let evenZeros = 0;
  let oddZeros = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] !== 0) continue;
    if (index % 2 === 0) evenZeros += 1;
    else oddZeros += 1;
  }
  const many = bytes.length / 8;
  if (oddZeros > many && evenZeros === 0) return 'utf-16le';
  return evenZeros > many && oddZeros === 0 ? 'utf-16be' : null;
}

/**
 * UTF-8 with bytes in it that are not: a file cut off inside a character, or
 * joined with one in another encoding. Told from Windows-1252 by its valid
 * multi-byte characters: a capital or sharp s before a closing quotation mark
 * is one there too („Viel Spaß“), but beside it stand the text's other
 * accented letters and quotation marks, each a bad byte. So the valid ones
 * must outnumber the bad, not merely match them. Read as
 * Windows-1252 instead, every accented letter in such a file is two wrong
 * characters, some of which a note cannot hold, so that saving it destroyed
 * them all rather than the bad byte alone.
 */
function isMostlyUtf8(decoded: string): boolean {
  let valid = 0;
  let invalid = 0;
  for (const [character] of decoded.matchAll(/[^\0-\x7F]/gu)) {
    if (character === '\uFFFD') invalid += 1;
    else valid += 1;
  }
  return valid > invalid;
}

/**
 * A byte order mark decides. Without one, bytes that are valid UTF-8 are
 * UTF-8 (text in another encoding practically never is), and so are those
 * that nearly are; anything else is Windows-1252, the one encoding every
 * byte sequence is readable in.
 */
function encodingOf(bytes: Buffer): TextFileForm['encoding'] {
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
  return unmarkedUtf16(bytes)
    ?? (isUtf8(bytes) || isMostlyUtf8(bytes.toString('utf8')) ? 'utf-8' : 'windows-1252');
}

function decodeAs(bytes: Buffer, encoding: TextFileForm['encoding']): string {
  switch (encoding) {
    case 'utf-8': return bytes.toString('utf8');
    case 'windows-1252': return decodeWindows1252(bytes);
    case 'utf-16le': return bytes.toString('utf16le');
    case 'utf-16be': return Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2))).swap16().toString('utf16le');
  }
}

export function decodeTextFile(bytes: Buffer): { text: string; form: TextFileForm } {
  const encoding = encodingOf(bytes);
  const decoded = decodeAs(bytes, encoding);
  const byteOrderMark = decoded.startsWith(BYTE_ORDER_MARK);
  const text = byteOrderMark ? decoded.slice(1) : decoded;
  return { text, form: { encoding, byteOrderMark, lineEnding: lineEndingOf(text) } };
}

/** `text` (with `\n` line endings) in `form`; in UTF-8 where that form cannot hold it. */
export function encodeTextFile(text: string, form: TextFileForm): Buffer {
  const lines = form.lineEnding === '\n' ? text : text.replace(/\n/g, form.lineEnding);
  if (form.encoding === 'windows-1252') {
    const bytes = encodeWindows1252(lines);
    // Bytes that also happen to be valid UTF-8 would be read back as that.
    if (bytes && decodeTextFile(bytes).text === lines) return bytes;
    return Buffer.from(lines, 'utf8');
  }
  const inForm = (marked: boolean) => {
    const bytes = Buffer.from(marked ? BYTE_ORDER_MARK + lines : lines, form.encoding === 'utf-8' ? 'utf8' : 'utf16le');
    return form.encoding === 'utf-16be' ? bytes.swap16() : bytes;
  };
  const bytes = inForm(form.byteOrderMark);
  // UTF-16 that would no longer be recognized without a mark gets one.
  return form.encoding === 'utf-8' || decodeTextFile(bytes).text === lines ? bytes : inForm(true);
}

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
  return bytes.equals(await fs.readFile(filePath));
}
