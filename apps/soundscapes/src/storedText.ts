/**
 * The page's localStorage texts, each remembered as last read or written, so
 * that saving a value whose text did not change writes nothing. The settings
 * are saved by effects that also run once at launch, with what was just
 * loaded; a value the loader sanitized or migrated has another text, and is
 * written.
 */
const known = new Map<string, string>()

/** The text under `key`, null when there is none. Throws where storage is refused. */
export function readStored(key: string): string | null {
  const text = localStorage.getItem(key)
  if (text !== null) known.set(key, text)
  return text
}

/** Stores `text` under `key` unless it is there already. Throws where storage is refused. */
export function writeStored(key: string, text: string): void {
  if (known.get(key) === text) return
  localStorage.setItem(key, text)
  known.set(key, text)
}
