import { modifiedDateInfo } from './modifiedDate'

/** When a note was last edited, on its card in both apps' lists. */
export function ModifiedDateLabel({ timestampMs }: { timestampMs: number }) {
  const info = modifiedDateInfo(timestampMs)
  return (
    <span className="note-list-modified">
      <span className="fa-solid fa-pen-to-square note-list-modified-icon" aria-hidden="true" />
      {info.kind === 'year' ? <span className="note-list-modified-suffix">in</span> : null}
      <span className="note-list-modified-value">{info.text}</span>
      {info.kind === 'relative' ? <span className="note-list-modified-suffix">ago</span> : null}
    </span>
  )
}
