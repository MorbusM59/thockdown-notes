/**
 * What each song list hands its curtain (songListCurtain.ts): which of its
 * elements stands for each kind of row, and the order of kinds down a tile.
 * One reader per list, beside each other so the two cannot drift apart in how
 * they say it. The sequences are pure, and tested.
 */
import type { CurtainRowTemplate, SongListCurtainRows } from './songListCurtain'
import { seededRandom } from './songListCurtain'
import { SLICE_ARTIST_START } from './poolListGroups'

/** About how tall a tile is: enough rows that the repeat is not noticed in flight. */
const TILE_ROWS = 64

// ---------------------------------------------------------------------------
// The set list (MusicLibraryPanel.tsx): sections (an artist or a folder) that
// fold, holding dividers (an album or a file type) that fold, holding songs.

export type SetListRowKind = 'heading' | 'heading-open' | 'divider' | 'divider-open' | 'song' | 'song-last'

/**
 * A tile's rows for the set list, from the kinds that are on screen to be
 * measured: a section is closed or open in the proportion the screen shows
 * (only closed when none is open, only open when none is closed); an open
 * one holds one to three dividers, each closed or open the same way, and an
 * open divider two to ten songs, the last a `song-last` (it carries the gap
 * to what follows). A list grouped without dividers has its songs straight
 * under the heading. Whole sections only, so the tile joins its own start.
 */
export function setListSequence(available: ReadonlySet<SetListRowKind>, openShare: number, seed = 0x5e7): SetListRowKind[] {
  const random = seededRandom(seed)
  const canClose = available.has('heading')
  const canOpen = available.has('heading-open') && (available.has('song') || available.has('divider'))
  if (!canClose && !canOpen) return []
  const songs = (into: SetListRowKind[]) => {
    const count = 2 + Math.floor(random() * 9)
    for (let index = 0; index < count - 1; index += 1) into.push('song')
    into.push(available.has('song-last') ? 'song-last' : 'song')
  }
  const sequence: SetListRowKind[] = []
  while (sequence.length < TILE_ROWS) {
    const open = canOpen && (!canClose || random() < openShare)
    if (!open) {
      sequence.push('heading')
      continue
    }
    sequence.push('heading-open')
    const hasDividers = available.has('divider') || available.has('divider-open')
    if (!hasDividers) {
      songs(sequence)
      continue
    }
    const dividers = 1 + Math.floor(random() * 3)
    for (let index = 0; index < dividers; index += 1) {
      const dividerOpen = available.has('divider-open') && available.has('song') && (!available.has('divider') || random() < 0.5)
      if (!dividerOpen) {
        sequence.push('divider')
        continue
      }
      sequence.push('divider-open')
      songs(sequence)
    }
  }
  return sequence
}

/**
 * The set list's rows, read off the list as it is drawn: every section,
 * divider and song in document order, each classified, and the first of each
 * kind followed by another row taken as its template (its span runs to that
 * next row's top, so it carries the gap after it).
 */
export function readSetListCurtainRows(list: HTMLElement): SongListCurtainRows | null {
  const rows: Array<{ element: HTMLElement; kind: SetListRowKind }> = []
  for (const element of list.querySelectorAll<HTMLElement>('.sidebar-options-section, .options-divider, .options-music-song-row')) {
    // The pitch probe (windowedRows.tsx) is no row of the list.
    if (element.closest('.windowed-rows-probe')) continue
    if (element.matches('.sidebar-options-section')) {
      // A section of the set's songs, not the selector's (the phone's).
      if (!element.querySelector(':scope > details > summary .options-music-song-heading')) continue
      const details = element.querySelector<HTMLDetailsElement>(':scope > details')
      const summary = details?.querySelector<HTMLElement>(':scope > summary')
      if (details?.open && summary) rows.push({ element: summary, kind: 'heading-open' })
      else rows.push({ element, kind: 'heading' })
    } else if (element.matches('.options-divider')) {
      const details = element.querySelector<HTMLDetailsElement>(':scope > details')
      const summary = details?.querySelector<HTMLElement>(':scope > summary')
      if (details?.open && summary) rows.push({ element: summary, kind: 'divider-open' })
      else rows.push({ element, kind: 'divider' })
    } else {
      // Only the cards near the viewport are mounted, each placed at its own
      // row and kept in the DOM in slot order (windowedRows.tsx): a run's
      // last card says so itself.
      rows.push({ element, kind: element.closest('.windowed-row')?.hasAttribute('data-last-row') ? 'song-last' : 'song' })
    }
  }
  // In the order they stand, which for a run's cards is not the DOM's.
  // A row with no box (inside a closed fold) has no place to sort by.
  const tops = new Map(rows.map((row) => [row.element, row.element.getBoundingClientRect()]))
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (tops.get(rows[index].element)!.height === 0) rows.splice(index, 1)
  }
  rows.sort((a, b) => tops.get(a.element)!.top - tops.get(b.element)!.top)
  const templates = new Map<SetListRowKind, CurtainRowTemplate>()
  let sections = 0
  let openSections = 0
  for (let index = 0; index < rows.length; index += 1) {
    const { element, kind } = rows[index]
    if (kind === 'heading') sections += 1
    if (kind === 'heading-open') { sections += 1; openSections += 1 }
    if (templates.has(kind)) continue
    const next = rows[index + 1]
    if (!next) continue
    const top = tops.get(element)!.top
    const heightPx = tops.get(next.element)!.top - top
    // Not drawn (inside a fold that is closing), or not followed in order.
    if (heightPx > 0) templates.set(kind, { element, topPx: top, heightPx })
  }
  const sequence = setListSequence(new Set(templates.keys()), sections > 0 ? openSections / sections : 0)
  return sequence.length > 0 ? { templates, sequence, root: list } : null
}

// ---------------------------------------------------------------------------
// The pool list (PoolSongList.tsx): containers (an artist) of song slices,
// each slice one of a few kinds (poolListGroups.ts), every kind with a hidden
// measuring probe that is always drawn.

/**
 * A tile's rows for the pool list: the list's OWN kinds, from a container's
 * start (`start`, or the first container's after it) on, wrapping at the
 * list's end, until about `TILE_ROWS` slices are taken and stopping before a
 * container starts, so the tile joins its own start.
 */
export function poolListSequence(kinds: ArrayLike<number>, start: number): number[] {
  const count = kinds.length
  if (count === 0) return []
  let first = -1
  for (let step = 0; step < count; step += 1) {
    const index = (start + step) % count
    if (kinds[index] & SLICE_ARTIST_START) { first = index; break }
  }
  if (first < 0) return []
  const sequence: number[] = []
  for (let step = 0; ; step += 1) {
    const kind = kinds[(first + step) % count]
    if (step > 0 && (kind & SLICE_ARTIST_START) && sequence.length >= TILE_ROWS) break
    // A list shorter than a tile, taken round more than once, ends where it began.
    if (step > 0 && step % count === 0 && sequence.length >= TILE_ROWS) break
    sequence.push(kind)
    if (sequence.length > TILE_ROWS * 8) break
  }
  return sequence
}

/**
 * The pool list's rows: each probe (`data-pool-kind`) is its kind's template,
 * spanning its box and, for a slice opening a container that is not the
 * list's first, the gap above it (the probe's margin). The sequence starts at
 * the list's middle, so it shows the list's own run of container sizes rather
 * than always its opening.
 */
export function readPoolListCurtainRows(list: HTMLElement, probes: HTMLElement, kinds: ArrayLike<number>, gapPx: number): SongListCurtainRows | null {
  const templates = new Map<string, CurtainRowTemplate>()
  for (const probe of probes.children) {
    if (!(probe instanceof HTMLElement)) continue
    const kind = Number(probe.dataset.poolKind)
    const rect = probe.getBoundingClientRect()
    if (!(rect.height > 0)) continue
    const gap = kind & SLICE_ARTIST_START ? gapPx : 0
    templates.set(String(kind), { element: probe, topPx: rect.top - gap, heightPx: rect.height + gap })
  }
  const sequence = poolListSequence(kinds, Math.floor(kinds.length / 2)).map(String)
  return templates.size > 0 && sequence.length > 0 ? { templates, sequence, root: list } : null
}
