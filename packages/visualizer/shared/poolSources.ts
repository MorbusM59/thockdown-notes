/**
 * HOW THE POOL WAS BUILT, in one line: the CONTRIBUTING FACTORS that narrow
 * the library to the songs that play, in the order they narrow it, joined by
 * `POOL_SOURCE_SEPARATOR`:
 *
 *   sets | artist (album) or /folder | <tag> <tag> | "filter"
 *
 * `All sets | Michael Jackson (Bad)`, `Set A | /electronic | <DnB>`. The sets
 * are always named (they are where every pool starts); every other factor is
 * named only while it narrows anything. One rule for every place that says
 * it -- Android Auto's queue title (musicSandbox.ts's musicQueueJson) and the
 * phone dashboard's play order button -- so the car and the phone can never
 * describe one pool two ways.
 *
 * A LIBRARY CHOICE is the narrowing to one artist (optionally one of their
 * albums) or one folder, made from Android Auto's Artists and Folders menus
 * or a tap on a pool list divider on the phone. A folder is its path parts
 * from the song paths (audioPlayer.ts's songPathParts), joined by `/`, and
 * holds every song at or below it.
 */
import type { MusicPoolFilter, MusicSet, PlaylistSlot } from './audioPlayer'

export type LibraryChoice = ['artist', string, string?] | ['folder', string]

/** A library choice read from storage or IPC, or null when it is not one. */
export function sanitizeLibraryChoice(input: unknown): LibraryChoice | null {
  if (!Array.isArray(input) || typeof input[1] !== 'string' || !input[1]) return null
  if (input[0] === 'folder' && input.length === 2) return ['folder', input[1]]
  if (input[0] === 'artist' && input.length === 2) return ['artist', input[1]]
  if (input[0] === 'artist' && input.length === 3 && typeof input[2] === 'string') return ['artist', input[1], input[2]]
  return null
}

export const POOL_SOURCE_SEPARATOR = ' | '

export interface PoolSourceFacts {
  sets: readonly Pick<MusicSet, 'slot' | 'name'>[]
  activeSetIds: readonly PlaylistSlot[]
  choice?: LibraryChoice | null
  /** The tag names the pool must carry, every one of them. */
  tags?: readonly string[]
  filter?: Pick<MusicPoolFilter, 'enabled' | 'query'> | null
}

/** The sets part: `All sets` when every set plays, `No sets` when none does (the pool is empty), else their names in display order. */
export function poolSetsText(sets: PoolSourceFacts['sets'], activeSetIds: readonly PlaylistSlot[]): string {
  const active = new Set(activeSetIds)
  const named = sets.filter((set) => active.has(set.slot))
  if (named.length === 0) return 'No sets'
  if (named.length === sets.length) return 'All sets'
  return named.map((set) => set.name.trim() || 'Untitled').join(', ')
}

/** A library choice as it is named: `Artist`, `Artist (Album)` or `/folder` (its last part). */
export function libraryChoiceText(choice: LibraryChoice): string {
  if (choice[0] === 'artist') return choice[2] === undefined ? choice[1] : `${choice[1]} (${choice[2]})`
  const parts = choice[1].split('/').filter(Boolean)
  return '/' + (parts[parts.length - 1] ?? '')
}

export function poolSourcesText(facts: PoolSourceFacts): string {
  const parts = [poolSetsText(facts.sets, facts.activeSetIds)]
  if (facts.choice) parts.push(libraryChoiceText(facts.choice))
  const tags = (facts.tags ?? []).map((tag) => tag.trim()).filter(Boolean)
  if (tags.length) parts.push(tags.map((tag) => `<${tag}>`).join(' '))
  const query = facts.filter?.enabled ? facts.filter.query.trim() : ''
  if (query) parts.push(`"${query}"`)
  return parts.join(POOL_SOURCE_SEPARATOR)
}

/** Whether anything beyond the sets narrows the pool: what the play order button marks. */
export function poolIsNarrowed(facts: { choice?: LibraryChoice | null; tags?: readonly unknown[] }): boolean {
  return Boolean(facts.choice) || (facts.tags?.length ?? 0) > 0
}

export function sameLibraryChoice(a: LibraryChoice | null | undefined, b: LibraryChoice | null | undefined): boolean {
  if (!a || !b) return !a && !b
  return a.length === b.length && a.every((value, index) => value === b[index])
}
