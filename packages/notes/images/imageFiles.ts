// STORED IMAGES AS FILES: how a note's text and its images are written outside
// the app, each an ordinary file, the text pointing at the images by their
// place relative to its own, and how such a text is read back. The desktop's
// Markdown backup, the phone's library and its export all write them so. Pure.
import { imageReferenceEditsBy, withoutCodeSpans } from './images'

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
const MAX_NAME_LENGTH = 100

/** A title, tag or id made safe as one file or folder name on every platform. */
export function safeName(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, '-')
    // Control characters are not allowed in Windows file names.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, MAX_NAME_LENGTH)
    .trim()
  const name = cleaned || fallback
  return WINDOWS_RESERVED.test(name) ? `_${name}` : name
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
}

export function imageExtensionFor(mime: string): string {
  return IMAGE_EXTENSIONS[mime] ?? 'bin'
}

const dirOf = (file: string) => file.split('/').slice(0, -1)

/** A path segment as a Markdown link destination may hold it: percent-encoded, parentheses included. */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

/** `target` relative to the folder holding `fromFile`, both paths from the same top, encoded for a link. */
export function relativeLink(fromFile: string, target: string): string {
  const from = dirOf(fromFile)
  const to = target.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common += 1
  return [...from.slice(common).map(() => '..'), ...to.slice(common).map(encodeSegment)].join('/')
}

/** The path a link destination in `fromFile` points at, or null when it leads out above the top or is not a path. */
export function resolveLink(fromFile: string, destination: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(destination) || destination.startsWith('/')) return null
  const parts = dirOf(fromFile)
  for (const raw of destination.split('/')) {
    let segment = raw
    try {
      segment = decodeURIComponent(raw)
    } catch {
      // A malformed escape is taken as written.
    }
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (parts.length === 0) return null
      parts.pop()
    } else {
      parts.push(segment)
    }
  }
  return parts.join('/')
}

export function applyTextEdits(text: string, edits: ReadonlyArray<{ from: number; to: number; insert: string }>): string {
  if (edits.length === 0) return text
  const sorted = [...edits].sort((a, b) => a.from - b.from)
  let next = ''
  let at = 0
  for (const edit of sorted) {
    next += text.slice(at, edit.from) + edit.insert
    at = edit.to
  }
  return next + text.slice(at)
}

/** A note's text as it is written into a file: every stored image it uses pointed at the image's own. */
export function exportNoteText(text: string, noteFile: string, imageFileById: ReadonlyMap<string, string>): string {
  return applyTextEdits(text, imageReferenceEditsBy(text, (id) => {
    const target = imageFileById.get(id)
    return target ? relativeLink(noteFile, target) : null
  }))
}

// An image destination that is a path rather than an id: what exportNoteText wrote.
const IMAGE_PATH_DESTINATION = /(!\[[^\]\n]*\]\([ \t]*<?)([^\s<>()&][^\s<>()]*)/g

/** The image paths `text` holds, with where each is written and the path from the top it leads to. */
function imagePathsIn(text: string, noteFile: string): Array<{ from: number; to: number; path: string }> {
  if (!text.includes('](')) return []
  const scanned = withoutCodeSpans(text)
  return [...scanned.matchAll(IMAGE_PATH_DESTINATION)].flatMap((match) => {
    const path = resolveLink(noteFile, match[2])
    const from = match.index + match[1].length
    return path === null ? [] : [{ from, to: from + match[2].length, path }]
  })
}

/** The files the images of `text` are in, each once. */
export const imageFilesIn = (text: string, noteFile: string): string[] => [...new Set(imagePathsIn(text, noteFile).map(({ path }) => path))]

/** The inverse of exportNoteText: every image path that names one of the files turned back into that image's id. */
export function importNoteText(text: string, noteFile: string, imageIdByFile: ReadonlyMap<string, string>): string {
  return applyTextEdits(text, imagePathsIn(text, noteFile).flatMap(({ from, to, path }) => {
    const insert = imageIdByFile.get(path)
    return insert ? [{ from, to, insert }] : []
  }))
}
