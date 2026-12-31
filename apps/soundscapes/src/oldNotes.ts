/**
 * NOTES FROM BEFORE THE DATABASE, when each was a file: what only the app
 * itself held of them becomes a note, once, and is then let go. That is the
 * edits it was closed with before they reached their file (a DRAFT), and the
 * files in its own storage, kept there for want of a folder. The files the
 * reader picked are theirs, and stay in the Library.
 */
import { decodeTextFile } from '@thockdown/notes/text/textFileForm'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import type { StoredDraft } from './noteFiles'

interface Edit { from: number; to: number; insert: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isEdit = (value: unknown): value is Edit => isRecord(value) && typeof value.from === 'number' && typeof value.to === 'number' && typeof value.insert === 'string'

/** The text of the note a draft was left for, or null when its file has it already. */
export function unsavedTextOf({ record, base }: StoredDraft): string | null {
  let read: unknown
  try {
    read = JSON.parse(record)
  } catch {
    return null
  }
  if (!isRecord(read) || !isEdit(read.edit)) return null
  const { edit, written, writing } = read
  const saved = isEdit(written) ? written : { from: 0, to: 0, insert: '' }
  if (writing === null && saved.from === edit.from && saved.to === edit.to && saved.insert === edit.insert) return null
  const shown = normalizeInternalText(decodeTextFile(base).text)
  return shown.slice(0, edit.from) + edit.insert + shown.slice(edit.to)
}

/** Whether a picked file is one the app kept in its own storage. */
export const isOwnFile = ({ uri }: { uri: string }): boolean => uri.startsWith('file:')
