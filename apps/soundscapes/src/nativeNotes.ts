/** The web page's interface to Android's folders and files, for notes (NotesPlugin.java). */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { installNoteFiles, type FolderListing, type PickedSource } from './noteFiles'

export interface NativeNotesPlugin {
  pickFolder(): Promise<Partial<PickedSource>>
  pickFiles(): Promise<{ files: PickedSource[] }>
  keepSources(options: { uris: readonly string[] }): Promise<{ held: string[]; leftOut: number; limit: number }>
  releaseSource(options: { uri: string }): Promise<void>
  listFolders(options: { uri: string; folders: readonly string[]; pictures: boolean }): Promise<{ listings: FolderListing[] }>
  readFile(options: { source: string; document?: string }): Promise<{ data: string }>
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
      const { data } = await plugin.readFile(document === null ? { source } : { source, document })
      return Uint8Array.from(atob(data), (character) => character.charCodeAt(0))
    },
  })
}
