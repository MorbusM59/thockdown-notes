// THE DATABASE THE NOTES ARE KEPT IN, as the note code sees it: SQLite, asked
// and answered on the spot. The desktop's is better-sqlite3, whose shape this
// is, and the phone's stands in for it (apps/soundscapes/src/nativeSql.ts). A
// statement takes its values by position, or as one object for named ones
// (`@name`).

export interface SqlStatement {
  get(...values: unknown[]): unknown
  all(...values: unknown[]): unknown[]
  run(...values: unknown[]): { changes: number; lastInsertRowid: number | bigint }
}

export interface SqlDatabase {
  prepare(sql: string): SqlStatement
  exec(sql: string): unknown
  /** `work` as one unit, stored whole or not at all. Inside another it is a part of that one, and failing takes back only the part. */
  transaction<T>(work: () => T): () => T
}
