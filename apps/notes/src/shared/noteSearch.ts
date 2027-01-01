export interface NoteSearchCandidate {
  title: string
  fileName: string
  tags: readonly string[]
  /** The whole text in lower case, asked for only when nothing shorter matched. */
  readLowerCaseText?: () => string
}

export type NoteSearch = (note: NoteSearchCandidate) => boolean

/**
 * The sidebar search a query stands for, or null for an empty one, which
 * finds everything. Always ignores letter case. A query that starts with `#`
 * looks at tags alone.
 */
export function noteSearchOf(query: string): NoteSearch | null {
  const wanted = query.trim().toLowerCase()
  if (!wanted) return null
  const hasTag = (tags: readonly string[], name: string) => tags.some((tag) => tag.toLowerCase().includes(name))
  if (wanted.startsWith('#')) {
    const tagQuery = wanted.slice(1).trim()
    return (note) => tagQuery === '' || hasTag(note.tags, tagQuery)
  }
  return (note) => (
    note.title.toLowerCase().includes(wanted)
    || note.fileName.toLowerCase().includes(wanted)
    || hasTag(note.tags, wanted)
    || Boolean(note.readLowerCaseText?.().includes(wanted))
  )
}
