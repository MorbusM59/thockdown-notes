import { countWords } from '../editor/WordCount'

/**
 * What the timeline shows and compares of a snapshot, worked out once when
 * the snapshot is written. The text itself is read only for the snapshot a
 * reader opens: a note's history can hold the whole note dozens of times.
 */
export interface SnapshotTextFacts {
  /** Equal for two texts exactly when they differ in nothing but line endings and trailing spaces. */
  contentKey: string
  wordCount: number
}

export function snapshotTextFacts(text: string): SnapshotTextFacts {
  return { contentKey: contentKeyMatcher(text).key(), wordCount: countWords(text) }
}

/**
 * Compares `text` with stored content keys. A key starts with the text's
 * length, so the hash is computed only against a key of the same length.
 */
export function contentKeyMatcher(text: string): { key: () => string; matches: (contentKey: string) => boolean } {
  const normalized = normalizeForComparison(text)
  let key: string | null = null
  const keyOf = () => (key ??= `${normalized.length}:${hash53(normalized)}`)
  return {
    key: keyOf,
    matches: (contentKey) => contentKey.startsWith(`${normalized.length}:`) && contentKey === keyOf(),
  }
}

// Trailing-whitespace/line-ending differences shouldn't make the present
// indicator flicker "pending" for content that's semantically identical.
function normalizeForComparison(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '')
}

/** cyrb53: two 32-bit multiply-xor lanes read as one 53-bit number. Synchronous, and about 2 ms per million characters. */
function hash53(text: string): string {
  let low = 0xdeadbeef
  let high = 0x41c6ce57
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    low = Math.imul(low ^ code, 2654435761)
    high = Math.imul(high ^ code, 1597334677)
  }
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909)
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909)
  return (4294967296 * (2097151 & high) + (low >>> 0)).toString(36)
}
