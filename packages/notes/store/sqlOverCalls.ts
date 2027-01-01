// A SqlDatabase over a database that is asked by CALLS, each of which takes a
// while however little it asks (the phone's, apps/soundscapes/src/nativeSql.ts).
// So a write inside a transaction waits for the next question, and goes with it:
// what a save costs is then the questions it asks and not the rows it writes.

import type { SqlDatabase, SqlStatement } from './sqlDatabase'

export type SqlValue = null | number | string | Uint8Array

export interface SqlRequest {
  sql: string
  values?: readonly SqlValue[]
}

export interface SqlAnswer {
  columns: string[]
  rows: SqlValue[][]
}

/** Runs the requests in order until one fails, which it throws, and answers with the last one's rows. */
export type SqlCall = (...requests: SqlRequest[]) => SqlAnswer

export function sqlOverCalls(call: SqlCall): SqlDatabase {
  /** Writes not sent yet; only ever inside a transaction. */
  let waiting: SqlRequest[] = []
  let writes = 0
  let depth = 0

  const ask = (...requests: SqlRequest[]): SqlAnswer => {
    const all = [...waiting, ...requests]
    waiting = []
    return all.length > 0 ? call(...all) : { columns: [], rows: [] }
  }
  const write = (request: SqlRequest) => {
    writes += 1
    waiting.push(request)
    if (depth === 0) ask()
  }

  const prepare = (sql: string): SqlStatement => {
    const names = [...new Set(sql.match(/@\w+/g) ?? [])].map((name) => name.slice(1))
    const request = (given: unknown[]): SqlRequest => {
      const [first] = given
      const named = typeof first === 'object' && first !== null && !(first instanceof Uint8Array) ? first as Record<string, unknown> : null
      const values = named ? names.map((name) => named[name]) : given
      for (const value of values) {
        if (value !== null && typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Uint8Array)) {
          throw new TypeError(`SQLite cannot hold ${typeof value}: ${sql}`)
        }
      }
      return { sql, values: values as SqlValue[] }
    }
    const read = (given: unknown[]): unknown[] => {
      const { columns, rows } = ask(request(given))
      return rows.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index]])))
    }
    return {
      get: (...given) => read(given)[0],
      all: (...given) => read(given),
      run: (...given) => {
        write(request(given))
        const own = writes
        const outcome = (sqlOfIt: string): number => {
          // SQLite tells it of the latest write alone.
          if (own !== writes) throw new Error('Read what a write did before the next one')
          return ask({ sql: sqlOfIt }).rows[0][0] as number
        }
        return {
          get changes() { return outcome('SELECT changes()') },
          get lastInsertRowid() { return outcome('SELECT last_insert_rowid()') },
        }
      },
    }
  }

  return {
    prepare,
    exec: (sql) => {
      // One call for the whole script, in a transaction or out of one.
      const statements = statementsIn(sql)
      writes += statements.length
      waiting.push(...statements.map((statement) => ({ sql: statement })))
      if (depth === 0) ask()
    },
    transaction: (work) => () => {
      const point = `t${depth}`
      const isOutermost = depth === 0
      depth += 1
      waiting.push({ sql: isOutermost ? 'BEGIN' : `SAVEPOINT ${point}` })
      try {
        const result = work()
        // Asked here, a part's failing is thrown out of that part.
        ask({ sql: isOutermost ? 'COMMIT' : `RELEASE ${point}` })
        return result
      } catch (error) {
        waiting = []
        // Refused where the failure ended the transaction already, or it never began.
        try { call({ sql: isOutermost ? 'ROLLBACK' : `ROLLBACK TO ${point}` }, ...(isOutermost ? [] : [{ sql: `RELEASE ${point}` }])) } catch { /* the first failure is the one to tell */ }
        throw error
      } finally {
        depth -= 1
      }
    },
  }
}

/** The statements of a script, since a call takes one at a time. A trigger's body is part of its statement. */
export function statementsIn(sql: string): string[] {
  const statements: string[] = []
  let statement = ''
  for (const [token] of sql.matchAll(/--[^\n]*|\/\*[^]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|;|[^;'"/-]+|[^]/g)) {
    if (token.startsWith('--') || token.startsWith('/*')) continue
    if (token !== ';') {
      statement += token
      continue
    }
    if (/^\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(statement) && !/\bEND\s*$/i.test(statement)) statement += ';'
    else {
      if (statement.trim()) statements.push(statement.trim())
      statement = ''
    }
  }
  if (statement.trim()) statements.push(statement.trim())
  return statements
}
