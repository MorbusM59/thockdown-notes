/** The worker the phone's notes are read and written in (notesDatabase.ts). */
import { sqlOverCalls } from '@thockdown/notes/store/sqlOverCalls'
import { nativeSql } from './nativeSql'
import type { FromWorker, NotesDatabase, ToWorker } from './notesDatabase'
import { openNotes } from './phoneNotes'

let database: NotesDatabase | null = null
let failure = 'The notes are not open'

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if ('port' in data) {
    try {
      database = openNotes(sqlOverCalls(nativeSql(data.port)), data.build)
    } catch (error) {
      failure = `The notes did not open: ${String(error)}`
    }
    return
  }
  const { call, method, values } = data
  const answer = (message: FromWorker) => self.postMessage(message)
  try {
    if (!database) throw new Error(failure)
    answer({ call, result: (database[method] as (...given: unknown[]) => unknown)(...values) })
  } catch (error) {
    answer({ call, error: String(error) })
  }
}
