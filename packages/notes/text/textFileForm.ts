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

export const NEW_FILE_FORM: TextFileForm = { encoding: 'utf-8', byteOrderMark: false, lineEnding: '\n' };

const BYTE_ORDER_MARK = '\uFEFF';

/**
 * What bytes 0x80 to 0x9F mean in Windows-1252; every other byte is the code
 * point of the same number. The five bytes it leaves undefined keep theirs
 * too, so every byte has one character and back.
 */
const WINDOWS_1252_HIGH = '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F'
  + '\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';

/** One character per code unit; in runs, because a call takes only so many arguments. */
function textOfUnits(units: Uint8Array | Uint16Array): string {
  let text = '';
  for (let from = 0; from < units.length; from += 8192) text += String.fromCharCode(...units.subarray(from, from + 8192));
  return text;
}

function decodeWindows1252(bytes: Uint8Array): string {
  return textOfUnits(bytes).replace(/[\u0080-\u009F]/g, (character) => WINDOWS_1252_HIGH[character.charCodeAt(0) - 0x80]);
}

/**
 * UTF-16 is read and written unit by unit rather than by TextDecoder, which
 * replaces half of a surrogate pair standing alone: saving such a file would
 * lose it.
 */
function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const units = new Uint16Array(bytes.length >> 1);
  for (let index = 0; index < units.length; index += 1) units[index] = view.getUint16(index * 2, littleEndian);
  return textOfUnits(units);
}

function encodeUtf16(text: string, littleEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < text.length; index += 1) view.setUint16(index * 2, text.charCodeAt(index), littleEndian);
  return bytes;
}

/** `ignoreBOM` keeps the mark in the text, where `decodeTextFile` finds it. */
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });
const STRICT_UTF8 = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });

function isUtf8(bytes: Uint8Array): boolean {
  try {
    STRICT_UTF8.decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Null when the text holds a character Windows-1252 has no byte for. */
function encodeWindows1252(text: string): Uint8Array | null {
  const bytes = new Uint8Array(text.length);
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
function unmarkedUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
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
function encodingOf(bytes: Uint8Array): TextFileForm['encoding'] {
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
  return unmarkedUtf16(bytes)
    ?? (isUtf8(bytes) || isMostlyUtf8(UTF8.decode(bytes)) ? 'utf-8' : 'windows-1252');
}

function decodeAs(bytes: Uint8Array, encoding: TextFileForm['encoding']): string {
  switch (encoding) {
    case 'utf-8': return UTF8.decode(bytes);
    case 'windows-1252': return decodeWindows1252(bytes);
    case 'utf-16le': return decodeUtf16(bytes, true);
    case 'utf-16be': return decodeUtf16(bytes, false);
  }
}

export function decodeTextFile(bytes: Uint8Array): { text: string; form: TextFileForm } {
  const encoding = encodingOf(bytes);
  const decoded = decodeAs(bytes, encoding);
  const byteOrderMark = decoded.startsWith(BYTE_ORDER_MARK);
  const text = byteOrderMark ? decoded.slice(1) : decoded;
  return { text, form: { encoding, byteOrderMark, lineEnding: lineEndingOf(text) } };
}

/** `text` (with `\n` line endings) in `form`; in UTF-8 where that form cannot hold it. */
export function encodeTextFile(text: string, form: TextFileForm): Uint8Array {
  const lines = form.lineEnding === '\n' ? text : text.replace(/\n/g, form.lineEnding);
  if (form.encoding === 'windows-1252') {
    const bytes = encodeWindows1252(lines);
    // Bytes that also happen to be valid UTF-8 would be read back as that.
    if (bytes && decodeTextFile(bytes).text === lines) return bytes;
    return new TextEncoder().encode(lines);
  }
  const inForm = (marked: boolean) => {
    const written = marked ? BYTE_ORDER_MARK + lines : lines;
    return form.encoding === 'utf-8' ? new TextEncoder().encode(written) : encodeUtf16(written, form.encoding === 'utf-16le');
  };
  const bytes = inForm(form.byteOrderMark);
  // UTF-16 that would no longer be recognized without a mark gets one.
  return form.encoding === 'utf-8' || decodeTextFile(bytes).text === lines ? bytes : inForm(true);
}
