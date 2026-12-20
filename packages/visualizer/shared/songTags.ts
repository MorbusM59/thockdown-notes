/**
 * THOCKDOWN TAGS: names the reader gives a song, kept by the app (never
 * written into the file), and the pool narrowed to the songs carrying every
 * tag picked. One model in both apps and the car:
 *
 * - A song's tags are its `customTags` (`MusicSongEntry`): a list of names,
 *   each at most once, compared without case or surrounding spaces. The
 *   phone keeps them in its catalog document (musicLibrary.ts), the desktop
 *   in the database (`music_songs.customTags`).
 * - The car's tag filter (`tagFilters`, CarTags.java) names them as kind
 *   `soundkeeper`, beside the file's own genre, subgenre, mood and grouping,
 *   which are read from the file and never edited here.
 * - The pool's tag filter is the tags every song in the pool must carry; it
 *   only narrows, so taking a tag away never removes a song from the pool.
 *
 * Everything here is pure, so both apps decide a tag's identity, a song's
 * membership and what is left to pick the same way.
 */

/** The longest tag name kept: a name is a word or two, shown on a half-width button. */
export const MAX_TAG_LENGTH = 40

/** A name as it is stored: one line, inner runs of space collapsed, trimmed, at most MAX_TAG_LENGTH. Empty means no tag. */
export function tagName(input: string): string {
  return input.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH).trim()
}

/** The key two names are compared by: the same tag whatever its case. */
export function tagKey(name: string): string {
  return tagName(name).toLowerCase()
}

export function sameTag(a: string, b: string): boolean {
  return tagKey(a) === tagKey(b)
}

/** A stored list made sound: names cleaned, empties and repeats dropped, the first spelling kept. */
export function sanitizeTags(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const tags: string[] = []
  for (const value of input) {
    if (typeof value !== 'string') continue
    const name = tagName(value)
    const key = tagKey(name)
    if (!name || seen.has(key)) continue
    seen.add(key)
    tags.push(name)
  }
  return tags
}

/**
 * `tags` with `name` added at the end, unless it is there already. A name the
 * library already holds in another case takes the library's spelling, so one
 * tag never shows two ways.
 */
export function withTag(tags: readonly string[], name: string, library: readonly string[] = []): string[] {
  const cleaned = tagName(name)
  if (!cleaned || tags.some((tag) => sameTag(tag, cleaned))) return [...tags]
  return [...tags, library.find((tag) => sameTag(tag, cleaned)) ?? cleaned]
}

export function withoutTag(tags: readonly string[], name: string): string[] {
  return tags.filter((tag) => !sameTag(tag, name))
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' })

/** Every tag carried by any of `songs`, once each, in alphabetical order. */
export function tagsIn(songs: Iterable<readonly string[] | undefined>): string[] {
  const found = new Map<string, string>()
  for (const tags of songs) {
    for (const tag of tags ?? []) {
      const key = tagKey(tag)
      if (key && !found.has(key)) found.set(key, tagName(tag))
    }
  }
  return [...found.values()].sort(byName)
}

/** Whether a song carrying `tags` carries every one of `required`. */
export function carriesTags(tags: readonly string[] | undefined, required: readonly string[]): boolean {
  if (required.length === 0) return true
  const held = new Set((tags ?? []).map(tagKey))
  return required.every((tag) => held.has(tagKey(tag)))
}

/**
 * What is left to narrow the pool by: the tags its songs carry, minus those
 * already picked (every song in the pool carries them). A tag offered here
 * always leaves at least one song, the one that carries it.
 */
export function remainingPoolTags(poolSongTags: Iterable<readonly string[] | undefined>, picked: readonly string[]): string[] {
  return tagsIn(poolSongTags).filter((tag) => !picked.some((chosen) => sameTag(chosen, tag)))
}
