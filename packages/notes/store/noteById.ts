import type { NoteSummary } from './noteLifecycle'

const indexes = new WeakMap<readonly NoteSummary[], ReadonlyMap<string, NoteSummary>>()

/**
 * The list's notes by id. Built once per list, however many components ask
 * (App keeps the list object while nothing in it changes), and gone when the
 * list is. Lists are never changed in place, so it cannot fall behind.
 */
export function notesByIdOf(notes: readonly NoteSummary[]): ReadonlyMap<string, NoteSummary> {
  let index = indexes.get(notes)
  if (!index) {
    index = new Map(notes.map((note) => [note.id, note]))
    indexes.set(notes, index)
  }
  return index
}

export function noteById(notes: readonly NoteSummary[], id: string): NoteSummary | undefined {
  return notesByIdOf(notes).get(id)
}
