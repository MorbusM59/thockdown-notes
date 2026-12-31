/**
 * THE PHONE'S NOTES: the database they live in, as the page asks for them.
 * The database is Android's side (NoteDatabase.java), the rules are the
 * desktop's (packages/notes/store), and both are reached from a WORKER
 * (notesDatabase.worker.ts), so nothing here ever holds the page up. What is
 * asked for is done in the order it is asked in.
 */
import type { ListedNote } from '@thockdown/notes/store/noteIndex'
import type { StoredUndoSteps, UndoStepsChange } from '@thockdown/notes/store/undoSteps'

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
  /** For good, with all that is kept of it. */
  remove(id: string): void
}

type Method = keyof NotesDatabase
type Asked = { [Name in Method]: (...values: Parameters<NotesDatabase[Name]>) => Promise<ReturnType<NotesDatabase[Name]>> }

/** To the worker: the database first, then the calls; and back. */
export type ToWorker = { port: MessagePort; build: string } | { call: number; method: Method; values: unknown[] }
export type FromWorker = { call: number; result: unknown } | { call: number; error: string }

/** Opens the database and hands over the port statements go through (nativeSql.ts). */
type OpenDatabase = () => Promise<MessagePort>

let openDatabase: OpenDatabase | null = null
let worker: Promise<Worker> | null = null
let calls = 0
const waiting = new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>()

export function installNotesDatabase(open: OpenDatabase): void {
  openDatabase = open
}

/** False where there is none: the app opened in a browser. */
export const hasNotesDatabase = (): boolean => openDatabase !== null

function send(to: Worker, message: ToWorker, handed: Transferable[] = []): void {
  to.postMessage(message, handed)
}

async function start(open: OpenDatabase): Promise<Worker> {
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
  }
  send(started, { port, build: __BUILD_MARK__ }, [port])
  return started
}

async function ask(method: Method, values: unknown[]): Promise<unknown> {
  if (!openDatabase) throw new Error('No notes here')
  worker ??= start(openDatabase)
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

export const notesDatabase: Asked = {
  list: asking('list'),
  read: asking('read'),
  save: asking('save'),
  create: asking('create'),
  setTrashed: asking('setTrashed'),
  remove: asking('remove'),
}
