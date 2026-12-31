import { useEffect, useSyncExternalStore } from 'react'
import { IMAGE_DRAG_MIME_TYPE, IMAGE_DRAG_TRASHED_MIME_TYPE, imageReferenceRenameEdits, normalizeImageId, type ImageRenameResult, type StoredImageSummary } from '@thockdown/notes/images/images'
import { invalidateStoredImage, onStoredImagesChanged } from '@thockdown/notes/images/storedImages'
import { reportActionFailure } from '@thockdown/interaction/actionFailures'
import { referenceRenameEdits } from '../shared/notesBackup'
import { isProtectedTagName } from '@thockdown/notes/store/tags'
import { normalizeAssignedIdInput } from '@thockdown/notes/store/assignedIds'

// THE IMAGE LIBRARY'S LIST: every stored image, as the main process answers
// (listImages), held in one module store. It is re-asked whenever something
// that could change it happens -- an image stored, tagged, trashed, restored
// or purged (each of which calls invalidateImageLibrary), or the library
// coming into view, since saving a note changes which images are in use and
// that is answered by the reference index rather than told to anyone.

let images: readonly StoredImageSummary[] = []
let loaded = false
let generation = 0
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

export function subscribeToImageLibrary(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Asks the main process for the list again; the answer of the newest ask wins. */
export function invalidateImageLibrary(): void {
  const api = window.thockdownImages
  if (!api) return
  const ask = ++generation
  void api.listImages().then((next) => {
    if (ask !== generation) return
    images = next
    loaded = true
    notify()
  }, () => {
    // Left as it was; the next change or the library coming into view asks again.
  })
}

onStoredImagesChanged(invalidateImageLibrary)

export const libraryImages = () => images
const loadedSnapshot = () => loaded

/** Every stored image, newest first, and whether the first answer has arrived; re-asked when the caller mounts. */
export function useImageLibrary(): { images: readonly StoredImageSummary[]; loaded: boolean } {
  useEffect(() => { invalidateImageLibrary() }, [])
  return {
    images: useSyncExternalStore(subscribeToImageLibrary, libraryImages, libraryImages),
    loaded: useSyncExternalStore(subscribeToImageLibrary, loadedSnapshot, loadedSnapshot),
  }
}

/** One image of the library by id: null when it is not (or no longer) stored. */
export function useLibraryImage(imageId: string | null): { image: StoredImageSummary | null; loaded: boolean } {
  const { images, loaded } = useImageLibrary()
  return { image: imageId ? images.find((each) => each.id === imageId) ?? null : null, loaded }
}

/**
 * Files and folders dropped from the file manager on the Images view (App.tsx's
 * drop handler, which also turns the view to the Image Vault): every image
 * among them stored, a folder searched through and its images tagged after
 * the folders they were found in (packages/notes/images/images.ts's `imageTagsFromFolders`).
 */
export async function importDroppedImageFiles(files: readonly File[]): Promise<void> {
  const paths = files.map((file) => window.thockdownExternalFiles?.getPathForFile(file) ?? '').filter(Boolean)
  if (paths.length === 0) return
  try {
    const result = await window.thockdownImages?.importImagePaths(paths)
    if (result && result.failed > 0) {
      reportActionFailure(`${result.failed} ${result.failed === 1 ? 'image' : 'images'} not stored`, `${result.imported} stored`)
    }
  } catch (error) {
    reportActionFailure('Images not stored', error)
  }
  invalidateImageLibrary()
}

export async function setImageTags(id: string, tags: string[]): Promise<string[]> {
  // Shown before the main process has stored it, so that the next edit of the
  // tags starts from this one; a list asked for earlier no longer counts.
  // The protected tags stay as they are, as the main process keeps them:
  // only setImageTrashed moves an image in or out of the trash.
  generation += 1
  images = images.map((image) => (image.id === id
    ? { ...image, tags: [...image.tags.filter(isProtectedTagName), ...tags.filter((tag) => !isProtectedTagName(tag))] }
    : image))
  notify()
  try {
    return (await window.thockdownImages?.setImageTags(id, tags)) ?? []
  } finally {
    invalidateImageLibrary()
  }
}

export async function setImageTrashed(id: string, trashed: boolean): Promise<void> {
  await window.thockdownImages?.setImageTrashed(id, trashed)
  invalidateStoredImage(id)
  invalidateImageLibrary()
}

/**
 * The library image a drop carries, read while the drop event lasts, and
 * when it may be referenced: at once, or once an image dragged out of the
 * trash has been taken out of it, so the note never points at a trashed image.
 */
export function droppedLibraryImage(data: DataTransfer | null): { id: string; ready: Promise<void> | null } | null {
  const id = data?.getData(IMAGE_DRAG_MIME_TYPE)
  if (!id) return null
  return { id, ready: data?.types.includes(IMAGE_DRAG_TRASHED_MIME_TYPE) ? setImageTrashed(id, false) : null }
}

export async function purgeImage(id: string): Promise<boolean> {
  const purged = (await window.thockdownImages?.purgeImage(id)) ?? false
  invalidateStoredImage(id)
  invalidateImageLibrary()
  return purged
}

/** A note open in an editor, as a rename needs it: its text, and a way to edit it like typing. */
export interface OpenNoteEditor {
  noteId: string
  readText: () => string
  applyEdit: (changes: Array<{ from: number; to: number; insert: string }>, expectedText: string) => boolean
}

/** What a rename needs from App: which notes editors hold, and where else the old id is held (the slot overlay). */
export interface ImageLibraryHost {
  openNoteEditors: () => OpenNoteEditor[]
  onImageRenamed: (fromId: string, toId: string, rewrittenNoteIds: string[]) => void
}

// Both are App's to know (its section registry, its overlay record); it
// registers them once, so a rename asked from the image tag bar does not
// need the sections threaded down to it.
let host: ImageLibraryHost = { openNoteEditors: () => [], onImageRenamed: () => {} }
export function registerImageLibraryHost(next: ImageLibraryHost): void {
  host = next
}

/**
 * Renames an image everywhere its name is written in a current note. The main
 * process rewrites the notes no editor holds; each one an editor holds gets
 * the change as an edit there, one undo step, saved like typing -- so neither
 * its undo history nor an unsaved change is written over from behind.
 */
export async function renameImage(id: string, rawNewId: string): Promise<ImageRenameResult> {
  const api = window.thockdownImages
  const newId = normalizeImageId(rawNewId.startsWith('&') ? rawNewId : `&${rawNewId}`)
  if (!api || !newId) return { ok: false, reason: 'invalid' }
  const editors = host.openNoteEditors()
  const result = await api.renameImage({ id, newId, openNoteIds: editors.map((editor) => editor.noteId) })
  if (!result.ok) return result
  for (const editor of editors) {
    const text = editor.readText()
    const edits = imageReferenceRenameEdits(text, id, result.id)
    if (edits.length > 0) editor.applyEdit(edits, text)
  }
  host.onImageRenamed(id, result.id, result.rewrittenNoteIds)
  invalidateStoredImage(id)
  invalidateStoredImage(result.id)
  invalidateImageLibrary()
  return result
}

/**
 * Applies ids a restored backup renamed (shared/notesBackup.ts) to the notes
 * open here, which the main process left alone for the same reason a rename
 * leaves them (renameImage above): each gets the change as one edit.
 */
export function applyBackupRenames(openEditors: OpenNoteEditor[], renamedNotes: ReadonlyArray<[string, string]>, renamedImages: ReadonlyArray<[string, string]>): void {
  const noteRenames = new Map(renamedNotes.map(([from, to]) => [normalizeAssignedIdInput(from), to]))
  const imageRenames = new Map(renamedImages)
  if (noteRenames.size === 0 && imageRenames.size === 0) return
  for (const editor of openEditors) {
    const text = editor.readText()
    const edits = referenceRenameEdits(text, noteRenames, imageRenames)
    if (edits.length > 0) editor.applyEdit(edits, text)
  }
  for (const [from, to] of renamedImages) {
    host.onImageRenamed(from, to, [])
    invalidateStoredImage(from)
    invalidateStoredImage(to)
  }
  invalidateImageLibrary()
}

/** The notes open in this window, as the host lists them. */
export function openNoteEditors(): OpenNoteEditor[] {
  return host.openNoteEditors()
}
