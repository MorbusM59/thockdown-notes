import type { InvokeChannels } from '@thockdown/visualizer/shared/ipcContract'
import { detachString } from '../text/detachString'
import { imagesInLine } from './imageSyntax'

// STORED IMAGES: the bytes of an image kept in the database, and the `&ID`
// a note uses to name one (`![Logo](&LOGO)`). The tables, the scheme that
// serves the bytes and the reference index are in electron/databaseService.ts
// and electron/main.ts; the plan is /mnt/project-files/notes/images-plan.md.
//
// The renderer never builds an image's URL. It asks for an id and is told
// what to load (`src`) and how big the image is, so the preview can reserve
// its box before the bytes arrive and the page never reflows when they do.
// That also lets the browser-mode mock answer with a blob: URL where the
// real app answers with its own scheme.

export const IMAGE_CHANNELS = {
  importImage: 'images:import',
  resolveImages: 'images:resolve',
  storeImageSources: 'images:store-sources',
  listImages: 'images:list',
  setImageTags: 'images:set-tags',
  setImageTrashed: 'images:set-trashed',
  purgeImage: 'images:purge',
  renameImage: 'images:rename',
  importImagePaths: 'images:import-paths',
} as const satisfies InvokeChannels<ImagesApi>

/** The scheme stored images are served under (electron/main.ts). */
export const IMAGE_SCHEME = 'thockdown-image'

/** The largest image the app stores (decided 2026-10-11). */
export const MAX_STORED_IMAGE_BYTES = 20 * 1024 * 1024

export interface ImageImportRequest {
  bytes: Uint8Array
  /** The file path or URL the bytes came from; null for a clipboard image. What a restore writes back. */
  origin: string | null
  /**
   * The id the reader chose (`&NAME` in the image's title), or null for the
   * next automatic one. Taken as asked when it is free or already names
   * these bytes; otherwise the image gets `&NAME-2` (then -3, ...), never
   * another picture's name.
   */
  requestedId?: string | null
}

export interface ImageSourceRequest {
  /** What the note points at: an http(s) URL, a file: URL or an absolute path. */
  source: string
  requestedId: string | null
}

export type ImageSourceResult =
  | ImageImportResult
  | { ok: false; reason: 'unreachable' | 'unsupported' }

export type ImageImportResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'too-large' | 'not-an-image' }

/** Why an image could not be stored, in words for a tooltip. */
export function describeImageFailure(reason: 'too-large' | 'not-an-image' | 'unreachable' | 'unsupported'): string {
  switch (reason) {
    case 'too-large': return 'larger than 20 MB'
    case 'not-an-image': return 'not an image the app can show'
    case 'unreachable': return 'could not be fetched'
    case 'unsupported': return 'not a web address or a full file path'
  }
}

export interface ResolvedImage {
  src: string
  /** Intrinsic size in pixels; 0 when the format did not say. */
  width: number
  height: number
  /** The URL or file path it was stored from; null for a clipboard image. */
  origin: string | null
  /** In the library's trash: a note still using it shows that instead of the picture. */
  trashed: boolean
}

/**
 * One stored image as the library lists it. Whether it is ARCHIVED is not
 * stored anywhere: an image no note's current text uses is archived
 * (`useCount === 0`), so the library can never disagree with the notes.
 * Trash is the one deliberate state, and an image in it is in no other view.
 */
export interface StoredImageSummary {
  id: string
  src: string
  width: number
  height: number
  mime: string
  byteLength: number
  origin: string | null
  /** ISO time it was first stored. */
  createdAt: string
  /** The image's own tags, in order (an image's tags are not its notes'). */
  tags: string[]
  /** How many notes' current text uses it, by its name or one it used to have. */
  useCount: number
}

/** In the trash: it carries the protected 'deleted' tag, as a note in the trash does (isDeletedNote). */
export function isImageTrashed(image: { tags: readonly string[] }): boolean {
  return image.tags.includes('deleted')
}

export interface ImagesApi {
  /**
   * Stores an image and names it. Bringing in the same bytes from the same
   * origin again returns the id it already has; anything else gets the next
   * free automatic id (`&1`, `&2`, ...).
   */
  importImage(request: ImageImportRequest): Promise<ImageImportResult>
  /** What each id shows; an id with no stored image maps to null. */
  resolveImages(ids: string[]): Promise<Record<string, ResolvedImage | null>>
  /**
   * Fetches what each source points at (a download or a file read) and
   * stores it, answering per source. Called only from the image button's
   * hold, which is the reader's consent to reach the web for these.
   */
  storeImageSources(requests: ImageSourceRequest[]): Promise<Record<string, ImageSourceResult>>
  /**
   * Stores the image files among files and folders dropped from the file
   * manager, each folder searched through, and tags what came from a folder
   * after the folders it was found in (`imageTagsFromFolders`). Answers how
   * many were stored and how many could not be.
   */
  importImagePaths(paths: string[]): Promise<{ imported: number; failed: number }>
  /** Every stored image, newest first. */
  listImages(): Promise<StoredImageSummary[]>
  /** Replaces an image's tags (normalized like a note's, duplicates dropped); answers what was kept. */
  setImageTags(id: string, tags: string[]): Promise<string[]>
  /** Puts an image in the trash or takes it out. */
  setImageTrashed(id: string, trashed: boolean): Promise<void>
  /**
   * Removes an image that is in the trash for good: its name, tags and, when
   * no other name uses them, its bytes. False when it is not in the trash or
   * a note still uses it.
   */
  purgeImage(id: string): Promise<boolean>
  /**
   * Renames an image and rewrites every note whose current text uses it,
   * except those in `openNoteIds`: an open note gets the change as an editor
   * edit instead (so neither its undo history nor an unsaved edit is written
   * over), which the caller applies with renameImageReferences. Frozen notes
   * and snapshots keep the old name, which goes on resolving through an alias.
   */
  renameImage(request: { id: string; newId: string; openNoteIds: string[] }): Promise<ImageRenameResult>
}

export type ImageRenameResult =
  | { ok: true; id: string; rewrittenNoteIds: string[] }
  | { ok: false; reason: 'invalid' | 'taken' | 'missing' }

// An id is `&` and at least one character that is not whitespace, `;`
// (CommonMark would read `&NAME;` as a character entity), a bracket, a quote
// or another `&`. The same rule as the `&NAME` token in an image's title
// (packages/notes/images/imageLayout.ts), which names an image before it is stored.
const IMAGE_ID = /^&([^\s;()"'&<>]+)$/

/**
 * The canonical form of an image id, `&` plus the name upper-cased, or null
 * when `raw` is not one. Case-insensitive like note ids, so `&logo` finds
 * `&LOGO`.
 */
export function normalizeImageId(raw: string): string | null {
  const match = IMAGE_ID.exec(raw.trim())
  return match ? `&${match[1].toUpperCase()}` : null
}

// Nine digits: a longer number is a name the reader chose, past what counts safely.
const AUTO_IMAGE_ID = /^&(\d{1,9})$/

/** The number of an `&n` id, 0 for any other. */
export function autoImageNumber(id: string): number {
  const match = AUTO_IMAGE_ID.exec(id)
  return match ? Number(match[1]) : 0
}

/**
 * The next `&n`: one past every number in use and every number ever given
 * (`lastRetired`). Unlike a note's `$n` a number is never given again, because
 * snapshots and frozen notes keep the ids they were written with, and a reused
 * one would show them another image.
 */
export function buildNextAutoImageId(existingIds: Iterable<string>, lastRetired = 0): string {
  let last = lastRetired
  for (const id of existingIds) last = Math.max(last, autoImageNumber(id))
  return `&${last + 1}`
}

// An image whose destination is a stored id: `![alt](&ID` or `![alt](<&ID>`.
const IMAGE_REFERENCE = /!\[[^\]\n]*\]\([ \t]*<?(&[^\s;()"'&<>]+)/g
// The same, with everything before the id captured, for rewriting it.
const IMAGE_REFERENCE_WITH_PREFIX = /(!\[[^\]\n]*\]\([ \t]*<?)(&[^\s;()"'&<>]+)/g

/**
 * Bump when imageReferencesIn changes what it finds: the reference index is
 * rebuilt for every note on the next launch (DatabaseService).
 */
export const IMAGE_REFERENCE_SCANNER_VERSION = 2

// An inline code span: a run of backticks, then anything up to the same run,
// never across a blank line (CommonMark ends a paragraph there) -- which also
// bounds how far an unclosed run is searched.
const CODE_SPAN = /(`+)(?:[^`\n]|\n(?!\n)|`(?!\1))*?\1(?!`)/g

/**
 * `text` with its inline code spans blanked out, the same length, so a
 * reference written as an example -- `![name](&1)` in prose about images --
 * is not taken for one. Fenced blocks are not recognised and still count:
 * that only keeps an image out of the archive, the harmless direction.
 */
export function withoutCodeSpans(text: string): string {
  if (!text.includes('`')) return text
  return text.replace(CODE_SPAN, (span) => ' '.repeat(span.length))
}

/** Every stored image a note's text uses, normalized and de-duplicated. */
export function imageReferencesIn(rawText: string): string[] {
  if (!rawText.includes('](&') && !rawText.includes('](<&') && !/\]\([ \t]+<?&/.test(rawText)) return []
  const text = withoutCodeSpans(rawText)
  const ids = new Set<string>()
  IMAGE_REFERENCE.lastIndex = 0
  for (let match = IMAGE_REFERENCE.exec(text); match; match = IMAGE_REFERENCE.exec(text)) {
    const id = normalizeImageId(match[1])
    if (id) ids.add(id)
  }
  return [...ids]
}

/**
 * The edits that point every image reference in `text` somewhere else: each
 * reference's normalized id goes to `rewrite`, and a string answered replaces
 * the id where it is written (null leaves it). In the text's own coordinates,
 * ascending. Matches the way imageReferencesIn finds references, so a rewrite
 * reaches exactly what the reference index counted.
 */
export function imageReferenceEditsBy(text: string, rewrite: (id: string) => string | null): Array<{ from: number; to: number; insert: string }> {
  const edits: Array<{ from: number; to: number; insert: string }> = []
  // Positions are the same in both: the spans are blanked, not removed.
  const scanned = withoutCodeSpans(text)
  IMAGE_REFERENCE_WITH_PREFIX.lastIndex = 0
  for (let match = IMAGE_REFERENCE_WITH_PREFIX.exec(scanned); match; match = IMAGE_REFERENCE_WITH_PREFIX.exec(scanned)) {
    const id = normalizeImageId(match[2])
    const insert = id ? rewrite(id) : null
    if (insert === null) continue
    const at = match.index + match[1].length
    edits.push({ from: at, to: at + match[2].length, insert })
  }
  return edits
}

/** The edits that point every image reference to `fromId` in `text` at `toId` instead (empty when it has none). */
export function imageReferenceRenameEdits(text: string, fromId: string, toId: string): Array<{ from: number; to: number; insert: string }> {
  const from = normalizeImageId(fromId)
  if (!from) return []
  return imageReferenceEditsBy(text, (id) => (id === from ? toId : null))
}

/** `text` with imageReferenceRenameEdits applied, or null when there was nothing to rename. */
export function renameImageReferences(text: string, fromId: string, toId: string): string | null {
  const edits = imageReferenceRenameEdits(text, fromId, toId)
  if (edits.length === 0) return null
  let next = ''
  let at = 0
  for (const edit of edits) {
    next += text.slice(at, edit.from) + edit.insert
    at = edit.to
  }
  return next + text.slice(at)
}

/** The drag payload of an image card from the library (imageLibrary/): the image's id. */
export const IMAGE_DRAG_MIME_TYPE = 'application/x-thockdown-image'
/** Set beside IMAGE_DRAG_MIME_TYPE when the card dragged is in the trash. */
export const IMAGE_DRAG_TRASHED_MIME_TYPE = 'application/x-thockdown-image-trashed'

/** The Markdown a newly stored image is inserted as. */
export function imageMarkdown(alt: string, id: string): string {
  return `![${alt.replace(/[[\]\n]/g, ' ').trim()}](${id})`
}

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|avif|svg)$/i

/** Whether a file's name is one of the image formats the store takes. */
export function hasImageExtension(name: string): boolean {
  return IMAGE_EXTENSION.test(name)
}

/**
 * The tags an image dropped in a folder gets from the folders it was found
 * in: `folders` runs from the dropped folder down to the one holding the
 * file. The holding folder's parent is the PRIMARY tag and the holding folder
 * the SECONDARY, never reaching above the dropped folder: a file straight in
 * the dropped folder gets that folder's name alone. "pets/cats/a.jpg" dropped
 * as "pets" is pets, cats; "cats/a.jpg" dropped as "cats" is cats. The names
 * are made tags the way every tag is (`setImageTags` normalizes them).
 */
export function imageTagsFromFolders(folders: readonly string[]): string[] {
  if (folders.length === 0) return []
  if (folders.length === 1) return [folders[0]]
  return [folders[folders.length - 2], folders[folders.length - 1]]
}

/**
 * Whether a dropped or pasted file should be offered to the image store.
 * The type the browser reports can be empty for a format it does not know
 * (AVIF on some systems), so the name counts too; the store decides from
 * the bytes either way (electron/imageSniff.ts).
 */
export function isImageFile(file: { type: string; name: string }): boolean {
  return file.type.startsWith('image/') || hasImageExtension(file.name)
}

/** One image in a note, in the order the note uses them. */
export interface NoteImageUse {
  /** The stored image's id, or null for an external image (a URL or a file path). */
  id: string | null
  /** The destination as written, without angle brackets: the id itself for a stored image. */
  src: string
  /** The alt text as written at this use. */
  alt: string
  /** Offset of the image's `!` in the note's text, and one past its `)`. */
  from: number
  to: number
  /** The title as written, inside its quotes (the image's layout, packages/notes/images/imageLayout.ts), or null. */
  title: string | null
  /** The `##` heading the use falls under, or null before the first. */
  section: string | null
  /** The `###` heading under that section, or null. */
  subsection: string | null
}

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/
const SECTION_HEADING = /^ {0,3}(#{2,3})[ \t]+(.*?)[ \t#]*$/

/**
 * Every image in `rawText`, stored or external, in order, with the `##` and `###`
 * headings it falls under: the image sidebar's "Images in Order" and "Images
 * by Section" lists. A line scan rather than a parse, like imageReferencesIn,
 * so it is cheap enough to run as the note is typed; it skips fenced blocks
 * and inline code, so an example reference is not listed. Every string it
 * returns is detached from `rawText` (packages/notes/text/detachString.ts), so a kept list
 * does not keep the note alive.
 */
export function imageUsesIn(rawText: string): NoteImageUse[] {
  const uses: NoteImageUse[] = []
  if (!rawText.includes('](')) return uses
  const text = withoutCodeSpans(rawText)
  let section: string | null = null
  let subsection: string | null = null
  let fence: string | null = null
  let lineFrom = 0
  while (lineFrom <= text.length) {
    const end = text.indexOf('\n', lineFrom)
    const lineTo = end === -1 ? text.length : end
    const line = text.slice(lineFrom, lineTo)
    const fenceMatch = FENCE_LINE.exec(line)
    if (fence !== null) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
    } else if (fenceMatch) {
      fence = fenceMatch[1]
    } else {
      const heading = SECTION_HEADING.exec(line)
      if (heading) {
        if (heading[1].length === 2) {
          section = heading[2] ? detachString(heading[2]) : null
          subsection = null
        } else {
          subsection = heading[2] ? detachString(heading[2]) : null
        }
      }
      for (const span of imagesInLine(line)) {
        const written = line.slice(span.destinationFrom, span.destinationTo)
        const destination = written.startsWith('<') ? written.slice(1, -1) : written
        if (!destination) continue
        const id = destination.startsWith('&') ? normalizeImageId(destination) : null
        if (destination.startsWith('&') && !id) continue
        uses.push({
          id,
          src: detachString(destination),
          alt: detachString(rawText.slice(lineFrom + span.altFrom, lineFrom + span.altTo)),
          from: lineFrom + span.from,
          to: lineFrom + span.to,
          title: span.titleFrom === null || span.titleTo === null ? null : detachString(rawText.slice(lineFrom + span.titleFrom, lineFrom + span.titleTo)),
          section,
          subsection,
        })
      }
    }
    if (end === -1) break
    lineFrom = end + 1
  }
  return uses
}
