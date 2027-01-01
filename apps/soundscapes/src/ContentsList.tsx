import { Fragment, useLayoutEffect, useRef } from 'react'
import { CHIP } from './noteDock'

interface ContentsEntry<Key> { key: Key; label: string; sections: readonly { key: Key; label: string }[] }

/** The CONTENTS of a document in place of its text: its chapters, and under the one shown its sections. `onPick` says which chapter was picked, and the key of it or of its section. */
export function ContentsList<Key extends string | number>({ entries, current, onPick }: { entries: readonly ContentsEntry<Key>[]; current: number; onPick: (chapter: number, key: Key) => void }) {
  const currentRef = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => { currentRef.current?.scrollIntoView({ block: 'center' }) }, [])
  return (
    <nav className="mobile-note-contents" aria-label="Contents">
      {entries.map(({ key, label, sections }, index) => (
        <Fragment key={key}>
          <button ref={index === current ? currentRef : undefined} type="button" className={`${CHIP}${index === current ? ' is-active' : ''}`} aria-current={index === current || undefined} onClick={() => onPick(index, key)}>
            <span>{label}</span>
          </button>
          {index === current ? sections.map((section) => (
            <button key={section.key} type="button" className={`${CHIP} is-section`} onClick={() => onPick(index, section.key)}><span>{section.label}</span></button>
          )) : null}
        </Fragment>
      ))}
    </nav>
  )
}
