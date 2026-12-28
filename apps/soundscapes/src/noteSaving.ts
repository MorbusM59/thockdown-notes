/**
 * HOW AN EDITED NOTE GETS INTO ITS FILE. One keeper per open note, for one
 * file, which it names in every write: a note left or closed is saved by its
 * own keeper, whatever is open by then.
 *
 * - Half a second after an edit the text is in the app's own storage, as a
 *   DRAFT: the file's bytes from before the first edit, and the one change
 *   that leads from there to the note's text.
 * - After two seconds without one, and when the note or the app is left, it
 *   goes into the file (`save`).
 * - The draft says which text is being written, so a file cut off in the
 *   middle of it is known for what it is at the next start, and finished
 *   (`openDraft`).
 * - A file that holds anything else was changed by another program. The note
 *   keeps its text, and the other version is kept beside it (`keepOther`).
 *
 * Only what was edited is written (keepFileText.ts), in the file's own form
 * (textFileForm.ts), always worked out from the bytes before the first edit.
 */
import { computeMinimalTextReplacement } from '@thockdown/notes/editor/MinimalTextDiff'
import { keepFileText } from '@thockdown/notes/text/keepFileText'
import { decodeTextFile, encodeTextFile, type TextFileForm } from '@thockdown/notes/text/textFileForm'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import type { FileContent, NoteFiles, StoredDraft } from './noteFiles'

export const DRAFT_AFTER_MS = 500
export const SAVE_AFTER_MS = 2000

/** The file a note is in, and what to call it when it must be named. */
export interface NoteAddress {
  id: string
  source: string
  document: string | null
  /** The file's name, with its ending. */
  name: string
  /** The folders it is in below the picked one. */
  folder: string
}

/** The one change that leads from the text of the draft's base to another text. */
interface Edit {
  from: number
  to: number
  insert: string
}

interface DraftRecord {
  address: NoteAddress
  edit: Edit
  /** What the file was last known to hold, null for the base itself; and what a write under way is to leave in it. */
  written: Edit | null
  writing: Edit | null
  /** The file's version by another program that was last kept beside the note. */
  aside: string | null
}

interface Base {
  bytes: Uint8Array
  text: string
  form: TextFileForm
  /** The text the note shows for it. */
  shown: string
}

function baseOf(bytes: Uint8Array): Base {
  const { text, form } = decodeTextFile(bytes)
  return { bytes, text, form, shown: normalizeInternalText(text) }
}

const NO_EDIT: Edit = { from: 0, to: 0, insert: '' }

const editTo = (base: Base, text: string): Edit => (text === base.shown ? NO_EDIT : computeMinimalTextReplacement(base.shown, text))
const textAfter = (base: Base, edit: Edit): string => base.shown.slice(0, edit.from) + edit.insert + base.shown.slice(edit.to)
const sameEdit = (one: Edit, other: Edit): boolean => one.from === other.from && one.to === other.to && one.insert === other.insert

function bytesAfter(base: Base, edit: Edit): Uint8Array {
  if (sameEdit(edit, NO_EDIT)) return base.bytes
  // The line endings are in the text already, each line's own.
  return encodeTextFile(keepFileText(base.text, textAfter(base, edit), base.form.lineEnding), { ...base.form, lineEnding: '\n' })
}

const startsWith = (bytes: Uint8Array, start: Uint8Array): boolean => start.length <= bytes.length && start.every((byte, index) => byte === bytes[index])
const sameBytes = (one: Uint8Array, other: Uint8Array): boolean => one.length === other.length && startsWith(one, other)

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isEdit = (value: unknown): value is Edit => isRecord(value) && typeof value.from === 'number' && typeof value.to === 'number' && typeof value.insert === 'string'

function readRecord(stored: string): DraftRecord | null {
  try {
    const read: unknown = JSON.parse(stored)
    if (!isRecord(read) || !isRecord(read.address) || !isEdit(read.edit)) return null
    const { id, source, document, name, folder } = read.address
    if (typeof id !== 'string' || typeof source !== 'string' || typeof name !== 'string' || typeof folder !== 'string') return null
    if (document !== null && typeof document !== 'string') return null
    return {
      address: { id, source, document, name, folder },
      edit: read.edit,
      written: isEdit(read.written) ? read.written : null,
      writing: isEdit(read.writing) ? read.writing : null,
      aside: typeof read.aside === 'string' ? read.aside : null,
    }
  } catch {
    return null
  }
}

/** What a keeper needs of the app around it. */
export interface KeeperOptions {
  files: NoteFiles
  /** Keeps the version of the file another program wrote as a note of its own. */
  keepOther: (address: NoteAddress, bytes: Uint8Array) => Promise<void>
  /** The note's text could not be written into its file; said once until it can be again. */
  onFailure: (address: NoteAddress, error: unknown) => void
}

export interface NoteKeeper {
  readonly address: NoteAddress
  /** The note's file gets another address through `rename`, which answers with it: saved first, and nothing written until it is through. */
  move: (rename: () => Promise<NoteAddress>) => Promise<void>
  /** The file's version this note stands against. */
  version: () => string
  /** Whether the note holds an edit the file does not have. */
  isUnsaved: () => boolean
  /** The note's text was changed to what `readText` now answers. */
  changed: () => void
  /** Writes the note into its file, unless it is there; what is asked of the files is asked before this returns, since a page in the background may not go on. */
  save: () => Promise<void>
  /** The note is left with `text`: saved, and its draft dropped once it is. The keeper is over. */
  finish: (text: string) => Promise<void>
}

function createKeeper(at: NoteAddress, base: Base, fileVersion: string, draft: DraftRecord | null, readText: () => string, { files, keepOther, onFailure }: KeeperOptions): NoteKeeper {
  let address = at
  let version = fileVersion
  let written: Edit | null = draft?.written ?? null
  let writing: Edit | null = draft?.writing ?? null
  let aside: string | null = draft?.aside ?? null
  let read = readText
  let edited = draft !== null
  let stored = draft !== null
  let failed = false
  let saving: Promise<void> | null = null
  let draftTimer: ReturnType<typeof setTimeout> | null = null
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  const record = (edit: Edit): string => JSON.stringify({ address, edit, written, writing, aside } satisfies DraftRecord)
  const keep = (edit = editTo(base, read())) => {
    const kept = files.keepDraft(address.id, record(edit), stored ? null : base.bytes)
    stored = true
    // The next record brings the base again.
    return kept.catch((error: unknown) => {
      stored = false
      throw error
    })
  }
  const report = (error: unknown) => {
    if (!failed) onFailure(address, error)
    failed = true
  }
  const stopTimers = () => {
    if (draftTimer !== null) clearTimeout(draftTimer)
    if (saveTimer !== null) clearTimeout(saveTimer)
    draftTimer = null
    saveTimer = null
  }

  const writeNow = async (): Promise<void> => {
    edited = false
    const edit = editTo(base, read())
    if (writing === null && sameEdit(edit, written ?? NO_EDIT)) return
    const bytes = bytesAfter(base, edit)
    // What the file may hold from before: a write that failed can have got part of the way.
    const left = { written, writing }
    writing = edit
    const write = (over: string) => files.write(address.source, address.document, bytes, over, {
      key: address.id,
      record: JSON.stringify({ address, edit, written: edit, writing: null, aside } satisfies DraftRecord),
    })
    try {
      let [, answer] = await Promise.all([keep(edit), write(version)])
      if ('found' in answer && !sameBytes(answer.found.bytes, bytes)) {
        const { found } = answer
        if (found.version !== aside && !isOwn(base, left, found.bytes)) {
          await keepOther(address, found.bytes)
          aside = found.version
          await keep()
        }
        answer = await write(found.version)
        // Changed once more within the moment: the next save meets it.
        if ('found' in answer) throw new Error('the file is being changed by another program')
      }
      version = 'found' in answer ? answer.found.version : answer.version
      written = edit
      writing = null
      failed = false
      // The write left the draft's record right, unless there was typing since, or nothing to write.
      if (edited || 'found' in answer) await keep()
    } catch (error) {
      edited = true
      throw error
    }
  }

  const save = (): Promise<void> => {
    stopTimers()
    if (saving) {
      // The text of now, once the write under way is through.
      if (edited) void keep().catch(report)
      return saving.then(() => (edited && !failed ? save() : undefined))
    }
    if (!edited) return Promise.resolve()
    const run = writeNow().catch(report).finally(() => { saving = null })
    saving = run
    return run
  }

  const move = async (rename: () => Promise<NoteAddress>): Promise<void> => {
    await save()
    // Asked for again while the note was edited meanwhile.
    while (saving) await saving
    const run = rename().then(async (next) => {
      address = next
      if (stored) await keep().catch(report)
    }).finally(() => { saving = null })
    saving = run.catch(() => {})
    return run
  }

  return {
    get address() { return address },
    move,
    version: () => version,
    isUnsaved: () => edited || saving !== null,
    changed: () => {
      edited = true
      draftTimer ??= setTimeout(() => {
        draftTimer = null
        void keep().catch(report)
      }, DRAFT_AFTER_MS)
      if (saveTimer !== null) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => { void save() }, SAVE_AFTER_MS)
    },
    save,
    finish: async (text) => {
      read = () => text
      await save()
      // A rename under way ends first: it keeps the draft under the new address.
      while (saving) await saving
      // One that could not be written stays, and is tried again at the next start.
      if (edited || !stored) return
      stored = false
      await files.dropDraft(address.id).catch(report)
    },
  }
}

/** Whether `found` is what this app left in the file: the base, the text last written, or as much of one being written as there was time for. */
function isOwn(base: Base, { written, writing }: Pick<DraftRecord, 'written' | 'writing'>, found: Uint8Array): boolean {
  return sameBytes(found, base.bytes)
    || (written !== null && sameBytes(found, bytesAfter(base, written)))
    || (writing !== null && startsWith(bytesAfter(base, writing), found))
}

/** The keeper of a note just read from its file, and the text to show. */
export function openFile(address: NoteAddress, file: FileContent, readText: () => string, options: KeeperOptions): { text: string; keeper: NoteKeeper } {
  const base = baseOf(file.bytes)
  return { text: base.shown, keeper: createKeeper(address, base, file.version, null, readText, options) }
}

/**
 * The keeper of a note whose edits were left in a draft, and the text to
 * show: the edited one. What another program wrote into the file since is
 * kept beside it first. Null when the draft is not one, or has nothing the
 * file lacks; it is dropped then.
 */
export async function openDraft(address: NoteAddress, stored: StoredDraft, file: FileContent, readText: () => string, options: KeeperOptions): Promise<{ text: string; keeper: NoteKeeper } | null> {
  const record = readRecord(stored.record)
  const base = record && baseOf(stored.base)
  const isSaved = !record || !base || (record.writing === null && sameEdit(record.edit, record.written ?? NO_EDIT))
  if (isSaved || sameBytes(file.bytes, bytesAfter(base, record.edit))) {
    await options.files.dropDraft(stored.key)
    return null
  }
  let known: DraftRecord = { ...record, address }
  if (file.version !== record.aside && !isOwn(base, record, file.bytes)) {
    await options.keepOther(address, file.bytes)
    known = { ...known, aside: file.version }
    // Or a start cut off before the note is written would keep it again.
    await options.files.keepDraft(address.id, JSON.stringify(known), null)
  }
  return { text: textAfter(base, record.edit), keeper: createKeeper(address, base, file.version, known, readText, options) }
}

/** The file as it would be with a draft's edits, for one that can no longer be read; null when the edits are in it. */
export function draftedFile(stored: StoredDraft): { address: NoteAddress; bytes: Uint8Array } | null {
  const record = readRecord(stored.record)
  if (!record || (record.writing === null && sameEdit(record.edit, record.written ?? NO_EDIT))) return null
  return { address: record.address, bytes: bytesAfter(baseOf(stored.base), record.edit) }
}

/** The note a stored draft is of; null for a damaged one. */
export const draftAddress = (stored: StoredDraft): NoteAddress | null => readRecord(stored.record)?.address ?? null
