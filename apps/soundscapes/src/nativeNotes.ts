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

const fileOf = (source: string, document: string | null) => (document === null ? { source } : { source, document })

export interface NativeNotesPlugin {
  pickFolder(): Promise<Partial<PickedSource>>
  pickFiles(): Promise<{ files: PickedSource[] }>
  keepSources(options: { uris: readonly string[] }): Promise<{ held: string[]; leftOut: number; limit: number }>
  releaseSource(options: { uri: string }): Promise<void>
  listFolders(options: { uri: string; folders: readonly string[]; pictures: boolean }): Promise<{ listings: FolderListing[] }>
  readFile(options: { source: string; document?: string }): Promise<NativeContent>
  listDrafts(): Promise<{ drafts: Array<{ key: string; record: string; base: string }> }>
  dropDraft(options: { key: string }): Promise<void>
}

interface NativeNoteDatabasePlugin {
  connect(options: { name: string }): Promise<void>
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
    drafts: async () => (await plugin.listDrafts()).drafts.map(({ key, record, base }) => ({ key, record, base: bytesOf(base) })),
    dropDraft: (key) => plugin.dropDraft({ key }),
  })
  const database = registerPlugin<NativeNoteDatabasePlugin>('NoteDatabase')
  installNotesDatabase(() => new Promise((resolve, reject) => {
    const arrived = ({ data, ports }: MessageEvent) => {
      if (data !== NATIVE_SQL_PORT_MESSAGE) return
      window.removeEventListener('message', arrived)
      resolve(ports[0])
    }
    window.addEventListener('message', arrived)
    database.connect({ name: 'notes.db' }).catch((error: unknown) => {
      window.removeEventListener('message', arrived)
      reject(error instanceof Error ? error : new Error(String(error)))
    })
  }))
}
