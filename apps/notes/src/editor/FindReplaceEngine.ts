import { normalizeInternalText } from './TextPolicy';
import { getPreviewVisibleTextProjection, mapVisibleRangeToSourceRange, type PreviewVisibleTextProjection } from './PreviewVisibleText';
import { visibleSourceOf, type VisibleSource } from './visibleSource';

const DEFAULT_SNIPPET_RADIUS = 50;

/**
 * The most hits a search lists. A query that matches everywhere (a space, a
 * single letter, in a novel) would otherwise build hundreds of thousands of
 * hits, each with a snippet -- in the edit view on the main thread, in the
 * reader in the worker and then again in the copy handed back -- which no
 * reader can use and which made the app stall. The hit builders stop one
 * past it, so `hits.length > MAX_FIND_HITS` says there were more. Replace all
 * is not a list and is not bounded by it (it scans on its own).
 */
export const MAX_FIND_HITS = 9_999;

/** What a hit's card shows of the text around the match. */
export type FindSnippet = {
  snippetBefore: string;
  snippetMatch: string;
  snippetAfter: string;
  hasSnippetPrefixEllipsis: boolean;
  hasSnippetSuffixEllipsis: boolean;
};

/**
 * HOW A FIND MATCHES: the options of the find panel's dock, as one value so
 * every scanner reads them the same way (the edit-mode and reader hit lists,
 * the reader's highlight and the jump to a hit all used to repeat their own
 * indexOf loop with their own case fold).
 */
export type FindMatching = {
  readonly caseSensitive: boolean;
  /** A match must not continue a word on either side: "cat" does not match in "concatenate". */
  readonly wholeWord: boolean;
};

// Letters, digits and underscore, matched per code point. (Combining marks
// never reach here: normalizeInternalText keeps text single-cell.)
const WORD_CHARACTER = /^[\p{L}\p{N}_]$/u;

function isWordCharacter(character: string): boolean {
  return character !== '' && WORD_CHARACTER.test(character);
}

/** The whole code point ending just before `index` (a surrogate pair is one character). */
function codePointBefore(text: string, index: number): string {
  if (index <= 0) return '';
  const pair = index >= 2 ? text.slice(index - 2, index) : '';
  return pair.length === 2 && pair.codePointAt(0)! > 0xffff ? pair : text.slice(index - 1, index);
}

/** The whole code point starting at `index`. */
function codePointAt(text: string, index: number): string {
  const codePoint = text.codePointAt(index);
  return codePoint === undefined ? '' : String.fromCodePoint(codePoint);
}

/**
 * Whether the match of `needle` at `index` in `text` stands as a whole word:
 * where the needle begins with a word character, the character before the
 * match must not be one, and likewise at its end. An edge of the needle that
 * is itself not a word character ("foo." or " bar") is its own boundary.
 */
export function isWholeWordMatch(text: string, index: number, needle: string): boolean {
  const end = index + needle.length;
  if (isWordCharacter(codePointAt(needle, 0)) && isWordCharacter(codePointBefore(text, index))) return false;
  if (isWordCharacter(codePointBefore(needle, needle.length)) && isWordCharacter(codePointAt(text, end))) return false;
  return true;
}

/**
 * Lower case at the SAME LENGTH, so that an offset in the folded text is one
 * in the text itself: every hit and every replacement is cut by it. Plain
 * lower-casing does not promise that (`İ` becomes two characters outside
 * Turkish), so a character that would grow keeps its first one only. The two
 * lower-case sigmas are one letter, written by its place in the word.
 */
function foldCase(value: string): string {
  const lower = value.toLocaleLowerCase();
  const folded = lower.length === value.length
    ? lower
    : Array.from(value, (character) => character.toLocaleLowerCase().slice(0, character.length)).join('');
  return folded.replaceAll('ς', 'σ');
}

/**
 * THE ONE SCANNER every find path uses. `fold` puts a text into the form the
 * needle is compared in (lower case unless the find is case sensitive), and
 * `next` returns the first match at or after `from` in a text and its folded
 * form, or -1. Folding is left to the caller because the callers fold once
 * and scan many times.
 */
export function createFindScanner(needle: string, matching: FindMatching) {
  const fold = (value: string) => (matching.caseSensitive ? value : foldCase(value));
  const foldedNeedle = fold(needle);
  return {
    length: needle.length,
    fold,
    next(text: string, folded: string, from: number): number {
      let cursor = from;
      while (cursor <= folded.length - foldedNeedle.length) {
        const found = folded.indexOf(foldedNeedle, cursor);
        if (found < 0) return -1;
        if (!matching.wholeWord || isWholeWordMatch(text, found, needle)) return found;
        cursor = found + 1;
      }
      return -1;
    },
  };
}

export type DocumentFindDirective = {
  findText: string;
  replaceText: string;
  isReplaceMode: boolean;
};

export type DocumentFindHit = {
  id: string;
  index: number;
  matchLength: number;
  /**
   * Offset of this match within the *rendered-visible* text projection, set
   * only for preview-mode hits (see buildPreviewVisibleDocumentFindHits).
   * `index` stays a real source offset in both modes -- replace and the
   * edit-mode jump address the document, not the screen -- so this is the
   * extra coordinate the preview jump needs to tell two hits apart when the
   * markdown between them renders to nothing.
   */
  visibleIndex?: number;
  /**
   * The Markdown a preview-mode hit is written as, which Replace takes. Absent
   * where the match has no stretch of it to itself ("wor**d**").
   */
  written?: string;
  /**
   * Carried by preview-mode hits only: it is cut from the visible text, which
   * lives in the worker. An edit-mode hit's is cut from the note when its card
   * is drawn (`findSnippetOf`).
   */
  snippet?: FindSnippet;
};

/**
 * The snippet of a hit in `text`, the canonical text it was found in. Made for
 * the cards on screen rather than for every hit: the edit view finds again on
 * every keystroke, up to MAX_FIND_HITS hits, and shows one page of them.
 */
export function findSnippetOf(text: string, hit: DocumentFindHit): FindSnippet {
  return hit.snippet ?? buildSnippet(text, hit.index, hit.matchLength, DEFAULT_SNIPPET_RADIUS);
}

export function resolveDocumentFindDirective(
  findQuery: string,
  replaceQuery: string,
  isReplaceMode: boolean,
): DocumentFindDirective {
  // Both terms are taken raw -- never trimmed. A leading or trailing space is
  // part of what the reader is looking for (a double space, a space before
  // punctuation), and trimming made such searches, and replacing them,
  // impossible. Only an empty term means "nothing to find".
  return {
    findText: normalizeInternalText(findQuery),
    replaceText: isReplaceMode ? normalizeInternalText(replaceQuery) : '',
    isReplaceMode,
  };
}

/**
 * VSCode-style "preserve case": the replacement text is re-cased to match
 * the casing pattern of whichever text it's replacing -- all-lower and
 * all-upper matches recase the whole replacement, a single Capitalized
 * word recases just its first letter, anything else (mixed case) is left
 * as the literal replacement text.
 *
 * "Capitalized" is judged on the first LETTER, not the first character, on
 * both sides: find and replace terms are taken raw, so a match or a
 * replacement can open with spaces or punctuation (" Foo", "(bar") and must
 * still read, and be written, as Capitalized.
 */
export function applyPreserveCase(matchedText: string, replacementText: string): string {
  if (!/[a-zA-Z]/.test(matchedText)) {
    return replacementText;
  }

  const hasLower = /[a-z]/.test(matchedText);
  const hasUpper = /[A-Z]/.test(matchedText);

  if (hasUpper && !hasLower) {
    return replacementText.toUpperCase();
  }

  if (hasLower && !hasUpper) {
    return replacementText.toLowerCase();
  }

  const firstLetterIndex = matchedText.search(/[a-zA-Z]/);
  const firstIsUpper = /[A-Z]/.test(matchedText[firstLetterIndex]);
  const restIsLower = !/[A-Z]/.test(matchedText.slice(firstLetterIndex + 1));
  if (firstIsUpper && restIsLower) {
    return capitalizeFirstLetter(replacementText);
  }

  return replacementText;
}

/** Upper-cases the first letter wherever it sits, lower-cases every letter after it; anything before it (spaces, punctuation) is left as is. */
function capitalizeFirstLetter(text: string): string {
  const firstLetterIndex = text.search(/[a-zA-Z]/);
  if (firstLetterIndex < 0) {
    return text;
  }
  return text.slice(0, firstLetterIndex) + text[firstLetterIndex].toUpperCase() + text.slice(firstLetterIndex + 1).toLowerCase();
}

/**
 * The edit view's hits in `text`, which is canonical (TextPolicy.ts): a note's
 * text is made so wherever it enters the editor. Not made so again here, since
 * this runs on every keystroke while the find panel is up, and on a long note
 * that took ten times as long as the search.
 */
export function buildDocumentFindHits(
  text: string,
  query: string,
  matching: FindMatching,
  limit = MAX_FIND_HITS + 1,
): DocumentFindHit[] {
  // The query is taken raw (see resolveDocumentFindDirective): only an empty
  // one means nothing to search.
  const normalizedQuery = normalizeInternalText(query);
  if (!normalizedQuery) {
    return [];
  }

  const scanner = createFindScanner(normalizedQuery, matching);
  const haystack = scanner.fold(text);

  const hits: DocumentFindHit[] = [];
  let searchStart = 0;

  while (hits.length < limit) {
    const foundIndex = scanner.next(text, haystack, searchStart);
    if (foundIndex < 0) {
      break;
    }

    hits.push({
      id: `${foundIndex}-${hits.length}`,
      index: foundIndex,
      matchLength: normalizedQuery.length,
    });

    searchStart = foundIndex + Math.max(1, normalizedQuery.length);
  }

  return hits;
}

/**
 * Preview-mode counterpart to buildDocumentFindHits: searches only what the
 * rendered pane actually shows, so `[anchor](#anchor)` contributes the one
 * match the reader can see rather than two. Hits still carry real source
 * offsets in `index`/`matchLength` (so replace and the edit-mode jump keep
 * working unchanged) plus `visibleIndex` for preview-side positioning, and
 * their snippets are built from the visible text -- the card shows the
 * sentence as rendered, not with its markdown syntax in the way.
 */
export function buildPreviewVisibleDocumentFindHits(
  text: string,
  query: string,
  matching: FindMatching,
  limit = MAX_FIND_HITS + 1,
): DocumentFindHit[] {
  // Same query-first ordering as buildDocumentFindHits, and for a stronger
  // reason here: with no query there is nothing to search, and the
  // projection is a full remark parse of the document. Raw, as above.
  const normalizedQuery = normalizeInternalText(query);
  if (!normalizedQuery) {
    return [];
  }

  const normalizedText = normalizeInternalText(text);
  const projection = getPreviewVisibleTextProjection(normalizedText);
  const visibleText = projection.visibleText;

  const scanner = createFindScanner(normalizedQuery, matching);
  const haystack = scanner.fold(visibleText);
  const locate = createMatchLocator(normalizedText, projection, normalizedQuery.length);

  const hits: DocumentFindHit[] = [];
  let searchStart = 0;

  while (hits.length < limit) {
    const foundIndex = scanner.next(visibleText, haystack, searchStart);
    if (foundIndex < 0) {
      break;
    }

    const written = locate(foundIndex);
    const sourceRange = written ?? mapVisibleRangeToSourceRange(projection, foundIndex, foundIndex + normalizedQuery.length);
    hits.push({
      id: `${sourceRange.start}-${hits.length}`,
      index: sourceRange.start,
      matchLength: Math.max(1, sourceRange.end - sourceRange.start),
      visibleIndex: foundIndex,
      ...(written ? { written: normalizedText.slice(written.start, written.end) } : {}),
      snippet: buildSnippet(visibleText, foundIndex, normalizedQuery.length, DEFAULT_SNIPPET_RADIUS),
    });

    searchStart = foundIndex + Math.max(1, normalizedQuery.length);
  }

  return hits;
}

/** A stretch of the Markdown, and what the Reader shows for it where that is what matched. */
export type SourceRange = { start: number; end: number; shown?: string };

/** Every match in `text`, in order, as Replace all takes them in the edit view: the whole Markdown. */
export function findSourceMatches(text: string, needle: string, matching: FindMatching): SourceRange[] {
  const scanner = createFindScanner(needle, matching);
  const folded = scanner.fold(text);
  const matches: SourceRange[] = [];
  for (let at = scanner.next(text, folded, 0); at >= 0; at = scanner.next(text, folded, at + scanner.length)) {
    matches.push({ start: at, end: at + scanner.length });
  }
  return matches;
}

/**
 * Every match in what the RENDERED pane shows of `text`, as ranges of the
 * Markdown, as Replace all takes them in the Reader. One that formatting
 * divides ("wor**d**") has no stretch of the Markdown to itself, and is left
 * out, as Replace leaves it.
 */
export function findVisibleMatches(text: string, needle: string, matching: FindMatching): SourceRange[] {
  const projection = getPreviewVisibleTextProjection(text);
  const locate = createMatchLocator(text, projection, needle.length);
  return findSourceMatches(projection.visibleText, needle, matching).flatMap((match) => {
    const range = locate(match.start);
    return range ? [{ ...range, shown: projection.visibleText.slice(match.start, match.end) }] : [];
  });
}

/**
 * The stretch of the Markdown that is written for a match in the visible text,
 * asked in document order; null where it has none to itself.
 */
function createMatchLocator(text: string, projection: PreviewVisibleTextProjection, length: number): (visibleStart: number) => SourceRange | null {
  const { segments, visibleText } = projection;
  let at = 0;
  let writtenAt = -1;
  let written: VisibleSource | null = null;
  return (visibleStart) => {
    const visibleEnd = visibleStart + length;
    while (at < segments.length && segments[at].visibleEnd <= visibleStart) at += 1;
    const run = segments[at];
    if (!run || visibleStart < run.visibleStart || visibleEnd > run.visibleEnd) return null;
    if (!written || writtenAt !== at) {
      writtenAt = at;
      written = visibleSourceOf(run.kind, text.slice(run.sourceStart, run.sourceEnd), visibleText.slice(run.visibleStart, run.visibleEnd));
    }
    const first = visibleStart - run.visibleStart;
    const last = visibleEnd - run.visibleStart - 1;
    for (let index = first; index <= last; index += 1) if (written.starts[index] < 0) return null;
    // One entity can stand for two characters, and half of it cannot be replaced.
    if ((first > 0 && written.starts[first - 1] === written.starts[first]) || written.starts[last + 1] === written.starts[last]) return null;
    return { start: run.sourceStart + written.starts[first], end: run.sourceStart + written.ends[last] };
  };
}

/** `text` with every one of `matches` (in order, not overlapping) replaced; and where the first replacement stands, or null with none. */
export function replaceMatches(
  text: string,
  matches: readonly SourceRange[],
  replaceText: string,
  preserveCase: boolean,
): { text: string; first: SourceRange } | null {
  let first: SourceRange | null = null;
  let cursor = 0;
  const parts: string[] = [];
  for (const { start, end, shown } of matches) {
    const replacement = preserveCase ? applyPreserveCase(shown ?? text.slice(start, end), replaceText) : replaceText;
    first ??= { start, end: start + replacement.length };
    parts.push(text.slice(cursor, start), replacement);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return first && { text: parts.join(''), first };
}

function buildSnippet(text: string, index: number, matchLength: number, snippetRadius: number): FindSnippet {
  const snippetStart = Math.max(0, index - snippetRadius);
  const snippetEnd = Math.min(text.length, index + matchLength + snippetRadius);

  return {
    snippetBefore: normalizeSnippetText(text.slice(snippetStart, index)),
    snippetMatch: normalizeSnippetText(text.slice(index, index + matchLength)),
    snippetAfter: normalizeSnippetText(text.slice(index + matchLength, snippetEnd)),
    hasSnippetPrefixEllipsis: snippetStart > 0,
    hasSnippetSuffixEllipsis: snippetEnd < text.length,
  };
}

function normalizeSnippetText(value: string): string {
  return value
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ');
}

