/** The web page's interface to Android's folders and files, for notes (NotesPlugin.java). */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { installNoteFiles, type FolderListing, type NamedDocument, type PickedSource } from './noteFiles'

/** Bytes cross in base64. */
interface NativeContent {
  data: string
  version: string
}

const bytesOf = (data: string): Uint8Array => Uint8Array.from(atob(data), (character) => character.charCodeAt(0))

function dataOf(bytes: Uint8Array): string {
  let characters = ''
  // In runs, because a call takes only so many arguments.
  for (let from = 0; from < bytes.length; from += 8192) characters += String.fromCharCode(...bytes.subarray(from, from + 8192))
  return btoa(characters)
}

const fileOf = (source: string, document: string | null) => (document === null ? { source } : { source, document })

export interface NativeNotesPlugin {
  pickFolder(): Promise<Partial<PickedSource>>
  pickFiles(): Promise<{ files: PickedSource[] }>
  keepSources(options: { uris: readonly string[] }): Promise<{ held: string[]; leftOut: number; limit: number }>
  releaseSource(options: { uri: string }): Promise<void>
  listFolders(options: { uri: string; folders: readonly string[]; pictures: boolean }): Promise<{ listings: FolderListing[] }>
  readFile(options: { source: string; document?: string }): Promise<NativeContent>
  writeFile(options: { source: string; document?: string; data: string; version: string; key: string; record: string }): Promise<{ version: string; found?: string }>
  createFile(options: { source: string; folder?: string; name: string; data: string }): Promise<NamedDocument>
  renameFile(options: { source: string; document: string; name: string }): Promise<NamedDocument>
  createOwnFile(options: { name: string; data: string }): Promise<PickedSource>
  keepDraft(options: { key: string; record: string; base?: string }): Promise<void>
  listDrafts(): Promise<{ drafts: Array<{ key: string; record: string; base: string }> }>
  dropDraft(options: { key: string }): Promise<void>
}

export function installNativeNotes(): void {
  if (!Capacitor.isNativePlatform()) return
  const plugin = registerPlugin<NativeNotesPlugin>('Notes')
  installNoteFiles({
    pickFolder: async () => {
      const { uri, name = '' } = await plugin.pickFolder()
      return uri === undefined ? null : { uri, name }
    },
    pickFiles: async () => (await plugin.pickFiles()).files,
    keep: (uris) => plugin.keepSources({ uris }),
    release: (uri) => plugin.releaseSource({ uri }),
    list: async (uri, folders, pictures = false) => (await plugin.listFolders({ uri, folders, pictures })).listings,
    // The document's own address, which Capacitor's local server reads for the page.
    pictureSrc: (source, document) => Capacitor.convertFileSrc(`${source}/document/${encodeURIComponent(document)}`),
    read: async (source, document) => {
      const { data, version } = await plugin.readFile(fileOf(source, document))
      return { bytes: bytesOf(data), version }
    },
    write: async (source, document, bytes, expected, { key, record }) => {
      const { version, found } = await plugin.writeFile({ ...fileOf(source, document), data: dataOf(bytes), version: expected, key, record })
      return found === undefined ? { version } : { found: { bytes: bytesOf(found), version } }
    },
    create: (source, folder, name, bytes) => plugin.createFile({ source, ...(folder === null ? {} : { folder }), name, data: dataOf(bytes) }),
    rename: (source, document, name) => plugin.renameFile({ source, document, name }),
    createOwn: (name, bytes) => plugin.createOwnFile({ name, data: dataOf(bytes) }),
    keepDraft: (key, record, base) => plugin.keepDraft({ key, record, ...(base === null ? {} : { base: dataOf(base) }) }),
    drafts: async () => (await plugin.listDrafts()).drafts.map(({ key, record, base }) => ({ key, record, base: bytesOf(base) })),
    dropDraft: (key) => plugin.dropDraft({ key }),
  })
}
