/**
 * The pool filter as it stands in a filter field while it is being edited,
 * ahead of the one playback reads (`NowPlaying.pool.filter`): the song list
 * follows every keystroke, playback only a filter that is APPLIED.
 *
 * THE LIST AND PLAYBACK NEVER DISAGREE OUTSIDE TEXT ENTRY (Joe, 2026-12-17).
 * Leaving a field either applies what it holds (Enter, the toggle, a song
 * picked from the list as filtered) or clears the filter (Escape, a clear
 * button); any other way out (a press elsewhere, Tab, the field unmounting)
 * drops the edit (`endPoolFilterEdit`), so the field shows the applied
 * filter again. The draft is null whenever nothing is being edited, so a
 * filter changed from outside (Android Auto, a voice search, a restored
 * session) is what every field shows.
 */

import { EMPTY_POOL_FILTER, samePoolFilter, type MusicPoolFilter } from '../shared/audioPlayer'
import { readNowPlaying, subscribeNowPlaying } from '../sound/nowPlaying'

let draft: MusicPoolFilter | null = null
const listeners = new Set<() => void>()

function appliedPoolFilter(): MusicPoolFilter {
  return readNowPlaying().pool?.filter ?? EMPTY_POOL_FILTER
}

/** The filter the song list shows: the edit under way, or the applied one. */
export function readShownPoolFilter(): MusicPoolFilter {
  return draft ?? appliedPoolFilter()
}

/** The field's text as typed: editing the query switches the filter on. */
export function setPoolFilterQuery(query: string): void {
  landing = null
  setDraft({ query, enabled: true })
}

/**
 * Hand `filter` to playback (`NowPlaying.setPoolFilter`, which ignores an
 * unchanged filter) and end the edit. What the playing song does is the pool
 * rule's, in one place per app (AudioControls' pool-following effect,
 * MusicRenderer.followPool): a song the filter leaves out moves on to the
 * pool's next pick while playing, is let go while paused, and an empty pool
 * leaves it playing to its end.
 */
function apply(filter: MusicPoolFilter): void {
  readNowPlaying().setPoolFilter(filter)
  // Shown as applied until playback publishes it (on the desktop a render
  // later), so the field and the list never show the old filter between.
  landing = samePoolFilter(appliedPoolFilter(), filter) ? null : filter
  setDraft(landing)
}

/** A filter applied and not yet published by playback (`apply`). */
let landing: MusicPoolFilter | null = null

function followApplied(): void {
  if (!landing || !samePoolFilter(appliedPoolFilter(), landing)) return
  landing = null
  setDraft(null)
}

/** Apply what the field shows (Enter, or a song picked from the list as filtered). */
export function applyPoolFilterDraft(): void {
  if (draft) apply(draft)
}

/**
 * Apply what the field shows, switched ON (the phone's Enter, which closes
 * its field): a filter is active while it is applied, field open or not. An
 * empty query switches it off, as nothing would be filtered.
 */
export function applyPoolFilterOn(): void {
  const shown = readShownPoolFilter()
  apply({ ...shown, enabled: shown.query.trim() !== '' })
}

/** Remove the filter: the query emptied and switched off (Escape, a clear button). */
export function clearPoolFilter(): void {
  apply(EMPTY_POOL_FILTER)
}

/**
 * The pool back to its song sets alone (a hold of the line naming it): the
 * filter removed, text included, and the library choice and every tag dropped.
 * Each only where it stands, so nothing is written for a pool already whole.
 */
export function resetPool(): void {
  const { pool, clearPoolNarrowing } = readNowPlaying()
  if (!samePoolFilter(readShownPoolFilter(), EMPTY_POOL_FILTER)) clearPoolFilter()
  if (pool && (pool.tags.length > 0 || pool.narrowing?.choice)) clearPoolNarrowing()
}

/** Switch the filter on or off, applying the shown query (the toggle). */
export function togglePoolFilter(): void {
  const shown = readShownPoolFilter()
  apply({ ...shown, enabled: !shown.enabled })
}

/** A field was left without applying or clearing: the edit is dropped. */
export function endPoolFilterEdit(): void {
  if (!landing) setDraft(null)
}

function setDraft(next: MusicPoolFilter | null): void {
  if (draft === next || (draft && next && samePoolFilter(draft, next))) return
  draft = next
  for (const listener of listeners) listener()
}

type PoolFilterField = keyof MusicPoolFilter

/** What the mounted filter field offers the keyboard handling in App.tsx. */
export interface PoolFilterFields {
  /** The field holding the keyboard, if any. */
  focused(): PoolFilterField | null
  /** Give the field the keyboard, its caret at the end. */
  focus(field: PoolFilterField): void
  /**
   * Append `text` to the query and give it the keyboard, its caret at the end.
   * `fresh` empties the filter first, so the text starts a new search.
   */
  type(field: PoolFilterField, text: string, fresh: boolean): void
}

let fields: PoolFilterFields | null = null

export function registerPoolFilterFields(api: PoolFilterFields): () => void {
  fields = api
  return () => { if (fields === api) fields = null }
}

/** The mounted filter field, or null while the visualizer has none. */
export function readPoolFilterFields(): PoolFilterFields | null {
  return fields
}

/** Called whenever the shown filter can have changed: an edit, or the applied filter. */
export function subscribePoolFilterDraft(listener: () => void): () => void {
  listeners.add(listener)
  const unsubscribe = subscribeNowPlaying(() => {
    followApplied()
    listener()
  })
  return () => {
    listeners.delete(listener)
    unsubscribe()
  }
}
