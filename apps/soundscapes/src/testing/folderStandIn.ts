/** A picked folder in memory, as NotesPlugin.java has one, for tests: `allow` is how many more new files and folders it takes before the app is closed or the storage is full. */
import type { NoteFiles } from '../noteFiles'

export function folderStandIn(source = 'content://tree/library') {
  /** By their path, which is their document; null for a folder. */
  const entries = new Map<string, Uint8Array | null>()
  const inside = (parent: string | null) => (parent === null || parent === '' ? '' : `${parent}/`)
  const adding = (path: string, content: Uint8Array | null) => {
    if (stand.allow <= 0) throw new Error('cut off')
    stand.allow -= 1
    entries.set(path, content)
  }
  const files: NoteFiles = {
    pickFolder: async () => ({ uri: source, name: 'Library' }),
    pickFiles: async () => [],
    keep: async (uris) => ({ held: [source, ...uris], leftOut: 0, limit: 512 }),
    release: async () => {},
    pictureSrc: (_source, document) => `picture:${document}`,
    list: async (_source, folders) => (folders.length === 0 ? [null] : folders).map((folder) => {
      if (folder !== null && entries.get(folder) !== null) throw new Error(`no folder ${folder}`)
      const start = inside(folder)
      const children = [...entries].filter(([path]) => path.startsWith(start) && !path.slice(start.length).includes('/')).map(([id, content]) => ({ id, name: id.slice(start.length), content }))
      return { folders: children.filter(({ content }) => content === null), files: children.filter(({ content }) => content !== null) }
    }),
    read: async (_source, document) => {
      const bytes = entries.get(document ?? '')
      if (!bytes) throw new Error('no such file')
      return { bytes, version: String(bytes) }
    },
    createFolder: async (_source, parent, name) => {
      let path = `${inside(parent)}${name}`
      for (let number = 1; entries.has(path); number += 1) path = `${inside(parent)}${name} (${number})`
      adding(path, null)
      return path
    },
    create: async (_source, folder, name, bytes) => {
      const path = `${inside(folder)}${name}`
      if (entries.has(path)) throw new Error('the name is taken')
      adding(path, bytes)
    },
    drafts: async () => [],
    dropDraft: async () => {},
  }
  const stand = {
    source,
    files,
    entries,
    allow: Infinity,
    textOf: (path: string) => new TextDecoder().decode(entries.get(path) ?? undefined),
    /** The files, without the folders. */
    paths: () => [...entries].filter(([, content]) => content !== null).map(([path]) => path).sort(),
  }
  return stand
}
