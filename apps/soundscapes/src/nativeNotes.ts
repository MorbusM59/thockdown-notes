/** The web page's interface to Android's folders and files (NotesPlugin.java) and to the database of the notes (NoteDatabasePlugin.java). */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { NATIVE_SQL_PORT_MESSAGE } from './nativeSql'
import { installNoteFiles, type FolderListing, type PickedSource } from './noteFiles'
import { installNotesDatabase } from './notesDatabase'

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
  createFolder(options: { source: string; parent?: string; name: string }): Promise<{ id: string }>
  createFile(options: { source: string; folder?: string; name: string; data: string }): Promise<void>
  listDrafts(): Promise<{ drafts: Array<{ key: string; record: string; base: string }> }>
  dropDraft(options: { key: string }): Promise<void>
}

interface NativeNoteDatabasePlugin {
  connect(options: { name: string }): Promise<void>
  backUp(options: { name: string; folder: string }): Promise<{ others: boolean }>
  restore(options: { name: string; folder: string }): Promise<{ restored?: string }>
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
    createFolder: async (source, parent, name) => (await plugin.createFolder({ source, ...(parent === null ? {} : { parent }), name })).id,
    create: (source, folder, name, bytes) => plugin.createFile({ source, ...(folder === null ? {} : { folder }), name, data: dataOf(bytes) }),
    drafts: async () => (await plugin.listDrafts()).drafts.map(({ key, record, base }) => ({ key, record, base: bytesOf(base) })),
    dropDraft: (key) => plugin.dropDraft({ key }),
  })
  const database = registerPlugin<NativeNoteDatabasePlugin>('NoteDatabase')
  const name = 'notes.db'
  installNotesDatabase({
    open: () => new Promise((resolve, reject) => {
      const arrived = ({ data, ports }: MessageEvent) => {
        if (data !== NATIVE_SQL_PORT_MESSAGE) return
        window.removeEventListener('message', arrived)
        resolve(ports[0])
      }
      window.addEventListener('message', arrived)
      database.connect({ name }).catch((error: unknown) => {
        window.removeEventListener('message', arrived)
        reject(error instanceof Error ? error : new Error(String(error)))
      })
    }),
    backUp: async (folder) => (await database.backUp({ name, folder })).others,
    restore: async (folder) => {
      const { restored } = await database.restore({ name, folder })
      const [year, month, day, time] = restored?.split('-') ?? []
      return time ? new Date(+year, +month - 1, +day, +time.slice(0, 2), +time.slice(2, 4), +time.slice(4)).getTime() : null
    },
  })
}
