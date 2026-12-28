import { describe, expect, it } from 'vitest';
import { sanitizeDocumentText, sanitizedFirstLine, sanitizeForeignText, sanitizeForeignTextExtended } from '@thockdown/visualizer/shared/textSanitization';
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy';

describe('tab normalization protocol', () => {
  it('normalizes tab characters to three spaces in sanitizeDocumentText', () => {
    expect(sanitizeDocumentText('\ta\tb')).toBe('   a   b');
  });

  it('normalizes tab characters to three spaces in normalizeInternalText', () => {
    expect(normalizeInternalText('x\ty\n\tz')).toBe('x   y\n   z');
  });
});

describe('what stands between < and >', () => {
  it.each(['if a < b and c > d', 'const v: Vec<T> = x', '<https://example.org>', '<!-- a comment -->', '<b>alpha</b>'])(
    'stays in a note: %s',
    (text) => { expect(sanitizeDocumentText(text)).toBe(text); },
  );

  it('is removed as a tag from text cleaned of its markup', () => {
    expect(sanitizeForeignText('<b>\talpha\t</b>')).toBe('   alpha   ');
    expect(sanitizeForeignTextExtended('<b>one\ntwo</b>')).toBe('one two');
  });
});

describe('sanitizeDocumentText equals normalizeInternalText', () => {
  // What a save stores is what the editor's input filter lets in: a
  // difference between the two is text the reader sees typed and finds
  // changed when the note is next loaded.
  it.each([
    'plain text',
    '﻿leading bom',
    'crlf line\r\nendings\r\nhere',
    'lone\rcarriage\rreturns',
    'unicode line separators',
    'tabs\there\tand\tthere',
    'mixed\r\n\ttabs and separators\r',
    '',
  ])('for %j', (input) => {
    expect(sanitizeDocumentText(input)).toBe(normalizeInternalText(input));
  });
});

describe('sanitizedFirstLine', () => {
  it('equals the first line of the sanitised document, for any text', () => {
    const alphabet = ['a', 'B', ' ', '#', '\n', '\r', '\r\n', ' ', ' ', '\t', '<', '>', '<b>', '​', '﻿', '😀', '️', '\u0007', '-']
    let seed = 11
    const next = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 0x100000000 }
    for (let trial = 0; trial < 3000; trial += 1) {
      const length = Math.floor(next() * 24)
      let text = ''
      for (let i = 0; i < length; i += 1) text += alphabet[Math.floor(next() * alphabet.length)]
      expect(sanitizedFirstLine(text)).toBe(sanitizeDocumentText(text).split('\n', 1)[0])
    }
  })
})
