/**
 * THE PHONE'S NOTES: the database they live in, as the page asks for them.
 * The database is Android's side (NoteDatabase.java), the rules are the
 * desktop's (packages/notes/store), and both are reached from a WORKER
 * (notesDatabase.worker.ts), so nothing here ever holds the page up. What is
 * asked for is done in the order it is asked in.
 */
import type { ListedNote } from '@thockdown/notes/store/noteIndex'
import type { StoredUndoSteps, UndoStepsChange } from '@thockdown/notes/store/undoSteps'

/** A picture a note names by its id (packages/notes/images/images.ts); `hash` names its bytes. */
export interface StoredPicture {
  hash: string
  mime: string
  width: number
  height: number
}

/** A note as it goes into a file: `hash` names the text, the same for the same text on every device. */
export interface NoteToWrite {
  text: string
  hash: string
  pictures: ReadonlyMap<string, StoredPicture>
}

/** What the Library asks of the notes its documents were sent from. */
export interface NoteState {
  hash: string
  inTrash: boolean
}

/** What the worker answers to, each by its name. */
export interface NotesDatabase {
  /** The notes `query` lets through, last edited first: those in the trash, or all others. */
  list(query: string, inTrash: boolean): ListedNote[]
  /** Null for a note that is gone. */
  read(id: string): { text: string; steps: StoredUndoSteps } | null
  /** False when the note's undo steps do not count for the text as it was stored (NoteLifecycleService.savePlainNote). */
  save(id: string, text: string, undo: UndoStepsChange | null): boolean
  /** New notes with these texts, all or none; their ids. */
  create(texts: readonly string[]): string[]
  setTrashed(id: string, trashed: boolean): void
  /**
   * Puts `text` in the place of the text `over`, which `undo` leads back to,
   * and takes the note out of the trash; `over` null is a note that is gone,
   * which is then there again. False, with nothing done, when the note does
   * not have that text any more.
   */
  restore(id: string, text: string, over: string | null, undo: UndoStepsChange | null): boolean
  /** For good, with all that is kept of it. */
  remove(id: string): void
  /** Null for a note that is gone. */
  readToWrite(id: string): NoteToWrite | null
  /** Those of `ids` that are there. */
  statesOf(ids: readonly string[]): Map<string, NoteState>
  /** Their ids, null for bytes that are no picture the app shows. The same bytes keep the id they have. */
  storePictures(pictures: readonly Uint8Array[]): (string | null)[]
  /** Those of `ids` that are there. */
  picturesOf(ids: readonly string[]): Map<string, StoredPicture>
  /** Null when there is none. */
  readPicture(hash: string): Uint8Array<ArrayBuffer> | null
}

type Method = keyof NotesDatabase
type Asked = { [Name in Method]: (...values: Parameters<NotesDatabase[Name]>) => Promise<ReturnType<NotesDatabase[Name]>> }

/** To the worker: the database first, then the calls; and back. */
export type ToWorker = { port: MessagePort; build: string } | { call: number; method: Method; values: unknown[] }
export type FromWorker = { call: number; result: unknown } | { call: number; error: string }

/** The database, as the app's native side has it. */
export interface NotesDatabaseFile {
  /** Opens it, and hands over the port statements go through (nativeSql.ts). */
  open(): Promise<MessagePort>
  /** Copies it as it is now to the picked folder `folder`; whether that has copies of another database too. */
  backUp(folder: string): Promise<boolean>
  /** Puts the newest copy in that folder in its place, and says when that was made, in ms; null when there is none, or a note was written meanwhile. */
  restore(folder: string): Promise<number | null>
}

let file: NotesDatabaseFile | null = null
let watcher = { changing: () => {}, changed: () => {} }
let worker: Promise<Worker> | null = null
let calls = 0
const waiting = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>()

export function installNotesDatabase(installed: NotesDatabaseFile): void {
  file = installed
}

/** Told before each change is asked for, since the app may be closed before the answer comes, and once it is made. */
export const watchNotesDatabase = (watching: { changing: () => void; changed: () => void }): void => { watcher = watching }

/** False where there is none: the app opened in a browser. */
export const hasNotesDatabase = (): boolean => file !== null

function send(to: Worker, message: ToWorker, handed: Transferable[] = []): void {
  to.postMessage(message, handed)
}

async function start(open: NotesDatabaseFile['open']): Promise<Worker> {
  const port = await open()
  const started = new Worker(new URL('./notesDatabase.worker.ts', import.meta.url), { type: 'module' })
  started.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    const asked = waiting.get(data.call)
    waiting.delete(data.call)
    if ('error' in data) asked?.reject(new Error(data.error))
    else asked?.resolve(data.result)
  }
  started.onerror = (event) => {
    const error = new Error(event.message || 'The notes are not reachable')
    for (const { reject } of waiting.values()) reject(error)
    waiting.clear()
    // It answers its own failures, so this is one that did not start and never would answer: the next question starts another.
    started.terminate()
    worker = null
  }
  send(started, { port, build: __BUILD_MARK__ }, [port])
  return started
}

async function ask(method: Method, values: unknown[]): Promise<unknown> {
  if (!file) throw new Error('No notes here')
  worker ??= start(file.open)
  // Asked again once it could not be opened, not refused for good.
  const to = await worker.catch((error: unknown) => {
    worker = null
    throw error
  })
  calls += 1
  const call = calls
  return new Promise((resolve, reject) => {
    waiting.set(call, { resolve, reject })
    send(to, { call, method, values })
  })
}

const asking = <Name extends Method>(method: Name) => ((...values: unknown[]) => ask(method, values)) as Asked[Name]
const changing = <Name extends Method>(method: Name) => (async (...values: unknown[]) => {
  watcher.changing()
  const result = await ask(method, values)
  watcher.changed()
  return result
}) as Asked[Name]

export const notesDatabase: Asked = {
  list: asking('list'),
  read: asking('read'),
  save: changing('save'),
  create: changing('create'),
  setTrashed: changing('setTrashed'),
  restore: changing('restore'),
  remove: changing('remove'),
  readToWrite: asking('readToWrite'),
  statesOf: asking('statesOf'),
  storePictures: changing('storePictures'),
  picturesOf: asking('picturesOf'),
  readPicture: asking('readPicture'),
}

export const backUpNotes = async (folder: string): Promise<boolean> => {
  if (!file) throw new Error('No notes here')
  return file.backUp(folder)
}

/** For when there are no notes: null once there is one. Whatever is asked for between the exchange and its answer is of the database before, and fails. */
export async function restoreNotes(folder: string): Promise<number | null> {
  if (!file) return null
  const restored = await file.restore(folder)
  if (restored === null) return null
  // The next question opens the one that is there now.
  const before = await worker?.catch(() => null)
  worker = null
  before?.terminate()
  for (const { reject } of waiting.values()) reject(new Error('The notes were restored meanwhile'))
  waiting.clear()
  return restored
}
