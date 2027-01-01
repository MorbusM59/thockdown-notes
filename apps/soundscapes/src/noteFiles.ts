/**
 * WHERE THE LIBRARY'S FILES COME FROM: the folders and files the reader picks.
 * The app asks for all of them here and never names a platform; the
 * app installs Android's (nativeNotes.ts), and a check in a browser its own.
 * What is asked for is done in the order it is asked in.
 */

/** A picked folder or file: its address, kept as given, and its name. */
export interface PickedSource {
  uri: string
  name: string
}

/** A document in a picked folder: the provider's own name for it there, and the file's name. */
export interface NamedDocument {
  id: string
  name: string
}

/** What one folder holds. */
export interface FolderListing {
  folders: NamedDocument[]
  files: NamedDocument[]
}

/** What a file holds, and the version of it that says so: another content is another version. */
export interface FileContent {
  bytes: Uint8Array
  version: string
}

/** What an app from before the note database left behind (oldNotes.ts): a note's unsaved text, `record`, and the bytes its file had when it was first edited. */
export interface StoredDraft {
  key: string
  record: string
  base: Uint8Array
}

export interface NoteFiles {
  /** Null when the reader backs out. */
  pickFolder(): Promise<PickedSource | null>
  pickFiles(): Promise<PickedSource[]>
  /** Keeps the access to picked `uris` across restarts: all that is held now, and how many there was no room for past `limit`. */
  keep(uris: readonly string[]): Promise<{ held: string[]; leftOut: number; limit: number }>
  release(uri: string): Promise<void>
  /** The `folders` of the picked folder `uri`, in their order; none is the picked folder itself. Rejects when one cannot be read. Pictures are left out unless asked for: a camera's folder holds thousands. */
  list(uri: string, folders: readonly string[], pictures?: boolean): Promise<FolderListing[]>
  /** The address the page loads the picture `document` in the picked folder `source` from. */
  pictureSrc(source: string, document: string): string
  /** The bytes of a document in the picked folder `source`, or of the picked file `source` (null). */
  read(source: string, document: string | null): Promise<FileContent>
  /** A new folder `name` in the folder `parent` of the picked folder `source`, or in that itself; under another name when that one is taken. Its document. */
  createFolder(source: string, parent: string | null, name: string): Promise<string>
  /** A new file in the folder `folder` of the picked folder `source`, or in that itself: there whole under its name, or not at all. Rejects when the name is taken. */
  create(source: string, folder: string | null, name: string, bytes: Uint8Array): Promise<void>
  drafts(): Promise<StoredDraft[]>
  dropDraft(key: string): Promise<void>
}

let installed: NoteFiles | null = null

export function installNoteFiles(files: NoteFiles): void {
  installed = files
}

/** Null where notes cannot be read at all: the app opened in a browser. */
export const noteFiles = (): NoteFiles | null => installed
