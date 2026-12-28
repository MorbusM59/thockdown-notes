import { createContext } from 'react'

// WHAT LIES BESIDE A NOTE THAT IS A FILE: pictures and other notes it names
// by their place relative to its own (`![](images/plan.png)`,
// `[next](chapter-2.md#start)`), as Markdown is written outside this app.
// What such an address leads to is the app's to say, since only it knows
// where the note's file is and may read around it: it hands the Reader the
// note's SURROUNDINGS. A note without them (one kept in the app, not in a
// file) has nothing beside it, and its relative addresses stay plain text.

export interface NoteSurroundings {
  /** The address the page loads the picture at `path` from; null when there is none, or it may not be shown. */
  imageSrc(path: string): string | null | Promise<string | null>
  /** Follows a link to the file at `path`, and in it to the place `anchorId` names. */
  openFile(path: string, anchorId: string | null): void
}

export const NoteSurroundingsContext = createContext<NoteSurroundings | null>(null)

export interface BesideAddress {
  /** Relative to the note's folder, with forward slashes, decoded. */
  path: string
  anchorId: string | null
}

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    // A percent sign that is only a percent sign.
    return text
  }
}

/** The address of a file beside the note, or null when `url` is anything else: a web or disk address, a place in this note, one of the app's own links. */
export function besideAddress(url: string | undefined): BesideAddress | null {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || /^[/\\#$&@?]/.test(url)) return null
  const [address, ...fragment] = url.split('#')
  const path = decoded(address.split('?')[0]).replace(/\\/g, '/')
  // Decoding may have uncovered what was refused above.
  if (path === '' || path.startsWith('/')) return null
  return { path, anchorId: fragment.length > 0 ? decoded(fragment.join('#')) || null : null }
}

/** The names leading to `path` from the top, for a note in `folder`; null when it leads out above the top. */
export function namesBeside(folder: readonly string[], path: string): string[] | null {
  const names = [...folder]
  for (const name of path.split('/')) {
    if (name === '' || name === '.') continue
    if (name !== '..') names.push(name)
    else if (names.pop() === undefined) return null
  }
  return names
}
