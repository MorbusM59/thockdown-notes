import { externalImageSrc } from '@thockdown/notes/images/remoteImages'
import { namesBeside, type NoteSurroundings } from '@thockdown/notes/reader/besideNote'
import { openWebLink } from '@thockdown/notes/reader/webLinks'

// What lies beside a note that is a file on this computer (besideNote.ts):
// the relative addresses in it, worked out from the file's own path.

/** The files the app opens as notes (electron/main.ts, `OPENABLE_EXTENSIONS`). */
const NOTE_FILE = /\.(md|txt)$/i

/** The path of what `relative` names beside the file `filePath`, or null when it leads out above the drive's top. */
export function pathBeside(filePath: string, relative: string): string | null {
  // A drive, or a share on another computer, whose name is no folder to step out of.
  const windows = /^(?:[A-Za-z]:|[\\/]{2}[^\\/]+[\\/][^\\/]+)(?=[\\/])/.exec(filePath)?.[0]
  const top = windows ?? ''
  const separator = windows === undefined ? '/' : '\\'
  const folder = filePath.slice(top.length).split(windows === undefined ? '/' : /[\\/]/).filter((name) => name !== '').slice(0, -1)
  const names = namesBeside(folder, relative)
  return names && `${top}${separator}${names.join(separator)}`
}

export function fileUrl(path: string): string {
  const names = path.replace(/\\/g, '/').split('/').map((name, index) => (index === 0 && /^[A-Za-z]:$/.test(name) ? name : encodeURIComponent(name))).join('/')
  return names.startsWith('//') ? `file:${names}` : `file://${names.startsWith('/') ? '' : '/'}${names}`
}

/** The surroundings of the note in the file `filePath`. A linked note is opened by `openNote`; any other file is shown in its folder, as a `file:` link is. */
export function fileSurroundings(
  filePath: string,
  remoteImagesAllowed: boolean,
  openNote: (path: string, anchorId: string | null) => void,
): NoteSurroundings {
  return {
    imageSrc: (relative) => externalImageSrc(pathBeside(filePath, relative) ?? undefined, remoteImagesAllowed),
    openFile: (relative, anchorId) => {
      const path = pathBeside(filePath, relative)
      if (path === null) return
      if (NOTE_FILE.test(path)) openNote(path, anchorId)
      else openWebLink(fileUrl(path))
    },
  }
}
