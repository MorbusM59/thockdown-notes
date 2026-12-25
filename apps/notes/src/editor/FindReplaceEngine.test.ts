import { describe, expect, it } from 'vitest';
import {
  applyPreserveCase,
  buildDocumentFindHits,
  findSnippetOf,
  buildPreviewVisibleDocumentFindHits,
  MAX_FIND_HITS,
  resolveDocumentFindDirective,
} from './FindReplaceEngine';
import { normalizeInternalText } from './TextPolicy';

describe('buildDocumentFindHits', () => {
  it('returns no hits for an empty query without throwing on a large document', () => {
    const text = 'alpha beta gamma\n'.repeat(10000);
    expect(buildDocumentFindHits(text, '', { caseSensitive: false, wholeWord: false })).toEqual([]);
  });

  it('finds every case-insensitive match by default', () => {
    const hits = buildDocumentFindHits('Alpha alpha ALPHA', 'alpha', { caseSensitive: false, wholeWord: false });
    expect(hits.map((hit) => hit.index)).toEqual([0, 6, 12]);
  });

  it('respects case sensitivity when requested', () => {
    const hits = buildDocumentFindHits('Alpha alpha ALPHA', 'alpha', { caseSensitive: true, wholeWord: false });
    expect(hits.map((hit) => hit.index)).toEqual([6]);
  });

  it('matches across a line break of a note written with CRLF, made canonical as it is opened', () => {
    const hits = buildDocumentFindHits(normalizeInternalText('line one\r\nline two'), 'one\nline', { caseSensitive: false, wholeWord: false });
    expect(hits).toHaveLength(1);
  });

  it('takes the query raw: leading and trailing spaces are part of what is searched for', () => {
    const hits = buildDocumentFindHits('cat  dog cat dog', '  dog', { caseSensitive: false, wholeWord: false });
    expect(hits.map((hit) => hit.index)).toEqual([3]);
    expect(hits[0].matchLength).toBe(5);
  });

  it('finds runs of spaces with a whitespace-only query', () => {
    const hits = buildDocumentFindHits('a  b   c', '  ', { caseSensitive: false, wholeWord: false });
    expect(hits.map((hit) => hit.index)).toEqual([1, 4]);
  });
});

describe('letters whose lower case is longer, or has two forms', () => {
  const ignoringCase = { caseSensitive: false, wholeWord: false };
  const found = (text: string, query: string) => buildDocumentFindHits(text, query, ignoringCase).map((hit) => text.slice(hit.index, hit.index + hit.matchLength));

  it('keeps every hit after one of them in its place', () => {
    expect(found('İstanbul, İzmir: Foo and foo', 'foo')).toEqual(['Foo', 'foo']);
    expect(found('istanbul İSTANBUL', 'istanbul')).toEqual(['istanbul', 'İSTANBUL']);
  });

  it('finds a word whatever its sigma', () => {
    expect(found('ΟΔΟΣ οδοσ οδος', 'οδος')).toEqual(['ΟΔΟΣ', 'οδοσ', 'οδος']);
  });
});

describe('the hit bound', () => {
  it('stops one past MAX_FIND_HITS in both views, so more matches than the list holds can be told apart', () => {
    const text = 'a '.repeat(MAX_FIND_HITS + 50);
    const matching = { caseSensitive: false, wholeWord: false };
    expect(buildDocumentFindHits(text, 'a', matching)).toHaveLength(MAX_FIND_HITS + 1);
    expect(buildPreviewVisibleDocumentFindHits(text, 'a', matching)).toHaveLength(MAX_FIND_HITS + 1);
    expect(buildDocumentFindHits('a '.repeat(5), 'a', matching)).toHaveLength(5);
  });
});

describe('whole word', () => {
  const wholeWord = { caseSensitive: false, wholeWord: true };

  it('skips a match that continues a word on either side', () => {
    const hits = buildDocumentFindHits('cat concatenate cats Cat_ cat.', 'cat', wholeWord);
    expect(hits.map((hit) => hit.index)).toEqual([0, 26]);
  });

  it('counts letters of every script and digits as word characters', () => {
    const hits = buildDocumentFindHits('über überall 2über über', 'über', wholeWord);
    expect(hits.map((hit) => hit.index)).toEqual([0, 19]);
  });

  it('checks a boundary only where the needle itself starts or ends in a word character', () => {
    expect(buildDocumentFindHits('a.b x.y', '.', wholeWord).map((hit) => hit.index)).toEqual([1, 5]);
    expect(buildDocumentFindHits('foo-bar foo-', 'foo-', wholeWord).map((hit) => hit.index)).toEqual([0, 8]);
  });

  it('reads a character outside the BMP as one character', () => {
    expect(buildDocumentFindHits('\u{1D400}x\u{1D400} x', 'x', wholeWord).map((hit) => hit.index)).toEqual([6]);
  });

  it('applies in render view too', () => {
    const hits = buildPreviewVisibleDocumentFindHits('**cat** catalog', 'cat', wholeWord);
    expect(hits).toHaveLength(1);
  });
});

describe('buildPreviewVisibleDocumentFindHits', () => {
  it('takes the query raw in render view too', () => {
    const hits = buildPreviewVisibleDocumentFindHits('cat dog catdog', ' dog', { caseSensitive: false, wholeWord: false });
    expect(hits.map((hit) => hit.index)).toEqual([3]);
  });
});

describe('resolveDocumentFindDirective', () => {
  it('leaves replaceText empty outside of replace mode', () => {
    const directive = resolveDocumentFindDirective('needle', 'replacement', false);
    expect(directive).toEqual({ findText: 'needle', replaceText: '', isReplaceMode: false });
  });

  it('carries the replacement text through in replace mode', () => {
    const directive = resolveDocumentFindDirective('needle', 'replacement', true);
    expect(directive).toEqual({ findText: 'needle', replaceText: 'replacement', isReplaceMode: true });
  });

  it('keeps both terms raw, spaces included', () => {
    const directive = resolveDocumentFindDirective('  needle ', ' x ', true);
    expect(directive).toEqual({ findText: '  needle ', replaceText: ' x ', isReplaceMode: true });
  });
});

describe('applyPreserveCase', () => {
  it('upper-cases the replacement for an all-upper match', () => {
    expect(applyPreserveCase('FOO', 'bar')).toBe('BAR');
  });

  it('lower-cases the replacement for an all-lower match', () => {
    expect(applyPreserveCase('foo', 'BAR')).toBe('bar');
  });

  it('capitalizes the replacement for a Capitalized match', () => {
    expect(applyPreserveCase('Foo', 'bar')).toBe('Bar');
  });

  it('leaves the replacement literal for a mixed-case match', () => {
    expect(applyPreserveCase('FoO', 'bar')).toBe('bar');
  });

  it('reads Capitalized from the first letter when the match opens with spaces', () => {
    expect(applyPreserveCase('  Foo', '  bar')).toBe('  Bar');
  });

  it('capitalizes the first letter of a replacement that opens with punctuation', () => {
    expect(applyPreserveCase('Foo', '(bar')).toBe('(Bar');
  });
});

describe('findSnippetOf', () => {
  it('cuts an edit-mode hit\'s card from the text it was found in', () => {
    const text = `${'x'.repeat(80)}\nbefore  Match after`;
    const [hit] = buildDocumentFindHits(text, 'match', { caseSensitive: false, wholeWord: false });
    expect(hit.snippet).toBeUndefined();
    expect(findSnippetOf(text, hit)).toEqual({
      snippetBefore: `${'x'.repeat(41)} before `,
      snippetMatch: 'Match',
      snippetAfter: ' after',
      hasSnippetPrefixEllipsis: true,
      hasSnippetSuffixEllipsis: false,
    });
  });
});
