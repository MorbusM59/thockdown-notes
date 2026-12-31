/**
 * The page's side of the note database (NoteDatabase.java): statements run from a
 * WORKER, each call waiting for its answer. Works nowhere else, since a worker is
 * the only place that may wait without the reader waiting too.
 */

export type SqlValue = null | number | string | Uint8Array

export interface SqlStatement {
  sql: string
  values?: readonly SqlValue[]
}

export interface SqlAnswer {
  columns: string[]
  rows: SqlValue[][]
}

/** Must match NoteDatabase.java. */
export const NATIVE_SQL_PATH = '/_note-database/'
export const NATIVE_SQL_PORT_MESSAGE = 'note-database'

function base64Of(bytes: Uint8Array): string {
  let characters = ''
  // In runs, because a call takes only so many arguments.
  for (let from = 0; from < bytes.length; from += 8192) characters += String.fromCharCode(...bytes.subarray(from, from + 8192))
  return btoa(characters)
}

/** A call as NoteDatabase.java's `call` reads it: texts go as they are, behind one line that says how long each is. */
export function messageOf(number: number, statements: readonly SqlStatement[]): string {
  const texts: string[] = []
  const head = statements.map(({ sql, values = [] }) => [sql, values.map((value) => {
    if (value === null || typeof value === 'number') return value
    const text = typeof value === 'string' ? value : base64Of(value)
    texts.push(text)
    return typeof value === 'string' ? { text: text.length } : { blob: text.length }
  })])
  return `${JSON.stringify([number, head])}\n${texts.join('')}`
}

/** An answer as NoteDatabase.java's `writeRows` writes it; throws the failure it may hold instead. */
export function answerOf(buffer: ArrayBuffer): SqlAnswer {
  const view = new DataView(buffer)
  const decoder = new TextDecoder()
  let at = 1
  if (view.getUint8(0) === 0) throw new Error(decoder.decode(new Uint8Array(buffer, 1)))
  const bytes = () => {
    const length = view.getInt32(at)
    at += 4 + length
    return new Uint8Array(buffer, at - length, length)
  }
  const value = (): SqlValue => {
    const kind = view.getUint8(at)
    at += 1
    if (kind === 1) {
      at += 8
      return view.getFloat64(at - 8)
    }
    if (kind === 2) return decoder.decode(bytes())
    return kind === 3 ? bytes().slice() : null
  }
  const columnCount = view.getInt32(at)
  at += 4
  const columns = Array.from({ length: columnCount }, () => decoder.decode(bytes()))
  const rows: SqlValue[][] = []
  while (view.getUint8(at) === 1) {
    at += 1
    rows.push(columns.map(value))
  }
  return { columns, rows }
}

/**
 * Runs statements in order over `port` until one fails, and answers with the last
 * one's rows. Statements whose rows nobody needs go together, since what a call
 * costs is mostly the call.
 */
export function nativeSql(port: MessagePort): (...statements: SqlStatement[]) => SqlAnswer {
  let calls = 0
  return (...statements) => {
    calls += 1
    port.postMessage(messageOf(calls, statements))
    const request = new XMLHttpRequest()
    request.open('GET', `${self.location.origin}${NATIVE_SQL_PATH}${calls}`, false)
    request.responseType = 'arraybuffer'
    request.send()
    if (request.status !== 200) throw new Error('The note database did not answer')
    return answerOf(request.response as ArrayBuffer)
  }
}
