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

/*
 * THE POOL'S TAGS, OF EVERY KIND (Joe, 2026-12-21: the file's own tags in the
 * pool tag picker too). A tag that narrows the pool names its KIND beside its
 * name: the reader's own Thockdown Tags are kind `soundkeeper` (the car's
 * word, CarTags.java), and the file's genre, subgenre, mood and grouping
 * (`audioTags.ts`'s EmbeddedTags) are read-only kinds of their own. Two
 * tags of different kinds are different tags even when they are spelled
 * alike (a genre "Calm" and a Thockdown Tag "Calm"). This is the model the
 * phone's catalog has always stored (`tagFilters`) and the car reads.
 */

/** The file's own tag kinds, in the order they are offered. */
export const FILE_TAG_KINDS = ['genre', 'subgenre', 'mood', 'grouping'] as const
export type FileTagKind = typeof FILE_TAG_KINDS[number]
export type TagKind = 'soundkeeper' | FileTagKind
/** Every kind, the reader's own first. */
export const TAG_KINDS: readonly TagKind[] = ['soundkeeper', ...FILE_TAG_KINDS]

/** A tag narrowing the pool. */
export type PoolTag = { kind: TagKind; name: string }

/** What a song holds of every kind: its Thockdown Tags and the file's own. */
export type TaggedSong = {
  customTags?: readonly string[]
  embeddedTags?: Partial<Record<FileTagKind, readonly string[]>>
}

/** How a kind is named where tags are offered. */
export const TAG_KIND_LABELS: Record<TagKind, string> = {
  soundkeeper: 'Thockdown Tags',
  genre: 'Genre',
  subgenre: 'Subgenre',
  mood: 'Mood',
  grouping: 'Grouping',
}

export function isTagKind(value: unknown): value is TagKind {
  return typeof value === 'string' && (TAG_KINDS as readonly string[]).includes(value)
}

/** A song's tags of `kind`. */
export function songTagsOfKind(song: TaggedSong, kind: TagKind): readonly string[] {
  return (kind === 'soundkeeper' ? song.customTags : song.embeddedTags?.[kind]) ?? []
}

export function samePoolTag(a: PoolTag, b: PoolTag): boolean {
  return a.kind === b.kind && sameTag(a.name, b.name)
}

/** Whether `song` carries every one of `required`, each of its own kind. */
export function carriesPoolTags(song: TaggedSong, required: readonly PoolTag[]): boolean {
  return required.every((tag) => songTagsOfKind(song, tag.kind).some((name) => sameTag(name, tag.name)))
}

/** `picked` with `tag` added at the end, unless it is there already. */
export function withPoolTag(picked: readonly PoolTag[], tag: PoolTag): PoolTag[] {
  const name = tagName(tag.name)
  if (!name || picked.some((each) => samePoolTag(each, { kind: tag.kind, name }))) return [...picked]
  return [...picked, { kind: tag.kind, name }]
}

/**
 * A stored list made sound: each entry a known kind and a cleaned name,
 * repeats dropped. A bare string is a Thockdown Tag, as every list was before
 * tags had kinds (the desktop's `musicPoolTags` up to 2026-12-21).
 */
export function sanitizePoolTags(input: unknown): PoolTag[] {
  if (!Array.isArray(input)) return []
  let tags: PoolTag[] = []
  for (const value of input) {
    if (typeof value === 'string') tags = withPoolTag(tags, { kind: 'soundkeeper', name: value })
    else if (value && typeof value === 'object' && isTagKind((value as PoolTag).kind) && typeof (value as PoolTag).name === 'string') {
      tags = withPoolTag(tags, { kind: (value as PoolTag).kind, name: (value as PoolTag).name })
    }
  }
  return tags
}

/** The names of `tags`, as the pool line shows them. */
export function poolTagNames(tags: readonly PoolTag[] | undefined): string[] {
  return (tags ?? []).map((tag) => tag.name)
}

/**
 * What is left to narrow the pool by, kind by kind in `TAG_KINDS` order: the
 * tags its songs carry, alphabetical, minus those already picked. A kind
 * with nothing left is left out. A tag offered always leaves at least one
 * song, the one that carries it.
 */
export function remainingPoolTagsByKind(songs: Iterable<TaggedSong>, picked: readonly PoolTag[]): Array<{ kind: TagKind; tags: string[] }> {
  const list = [...songs]
  return TAG_KINDS.flatMap((kind) => {
    const tags = tagsIn(list.map((song) => songTagsOfKind(song, kind)))
      .filter((name) => !picked.some((tag) => samePoolTag(tag, { kind, name })))
    return tags.length ? [{ kind, tags }] : []
  })
}

/** A song's file tags as stored: each kind's names cleaned (`sanitizeTags`), empty kinds left out; undefined when none. */
export function sanitizeFileTags(input: unknown): Partial<Record<FileTagKind, string[]>> | undefined {
  if (!input || typeof input !== 'object') return undefined
  const tags: Partial<Record<FileTagKind, string[]>> = {}
  for (const kind of FILE_TAG_KINDS) {
    const names = sanitizeTags((input as Record<string, unknown>)[kind])
    if (names.length) tags[kind] = names
  }
  return Object.keys(tags).length ? tags : undefined
}
