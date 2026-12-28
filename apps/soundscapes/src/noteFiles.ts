/**
 * WHERE THE PHONE'S NOTES COME FROM: the folders and files the reader picks.
 * The Notes tab asks for all of them here and never names a platform; the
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

/** A note's unsaved text as the app's own storage keeps it (noteSaving.ts): `record`, and the bytes the file had when the note was first edited. */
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
  /** Replaces what the file holds, if that is still `version`, and with it the record of the draft `after.key`; else changes nothing and answers with what the file holds now. */
  write(source: string, document: string | null, bytes: Uint8Array, version: string, after: Pick<StoredDraft, 'key' | 'record'>): Promise<{ version: string } | { found: FileContent }>
  /** A new file in the folder `folder` (null: the picked folder itself) of the picked folder `source`; another name when that one is taken. */
  create(source: string, folder: string | null, name: string, bytes: Uint8Array): Promise<NamedDocument>
  /** Gives a document of the picked folder `source` the name `name`, or another when that one is taken; either may change its id. */
  rename(source: string, document: string, name: string): Promise<NamedDocument>
  /** A new file in the app's own storage, read and written like a picked one, until it is released. */
  createOwn(name: string, bytes: Uint8Array): Promise<PickedSource>
  /** Keeps a draft past a restart. `base` is given with the first record of a key, null after that. */
  keepDraft(key: string, record: string, base: Uint8Array | null): Promise<void>
  drafts(): Promise<StoredDraft[]>
  dropDraft(key: string): Promise<void>
}

let installed: NoteFiles | null = null

export function installNoteFiles(files: NoteFiles): void {
  installed = files
}

/** Null where notes cannot be read at all: the app opened in a browser. */
export const noteFiles = (): NoteFiles | null => installed
