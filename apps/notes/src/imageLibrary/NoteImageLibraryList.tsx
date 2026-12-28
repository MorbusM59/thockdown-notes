import { useCallback, useEffect, useState } from 'react'
import type { SectionHandle } from '../editorSection/sectionRegistry'
import { hasSameFields } from '@thockdown/interaction/stableProps'
import { imageUsesIn, type NoteImageUse } from '@thockdown/notes/images/images'
import { ImageLibraryList, type ImageLibraryListProps } from './ImageLibraryList'

const NO_USES: readonly NoteImageUse[] = []

/** How long the note's text rests before its images are read out of it again. */
const TEXT_SETTLE_MS = 150

export interface FollowedNote {
  noteId: string
  /** The slot showing the note, or null for a note no slot shows any more (its text is then `readNoteContent`'s). */
  readSection: (() => SectionHandle | undefined) | null
  /** Calls the listener whenever that slot was drawn again, which includes every change to its text. */
  subscribe: (listener: () => void) => () => void
}

/**
 * The two image views that are about the current note, following its text and
 * its caret. They follow them HERE, so a caret move or a typed character
 * renders this list where it changes something in it, and not the app.
 */
export function NoteImageLibraryList({ note, readNoteContent, ...list }: Omit<ImageLibraryListProps, 'uses' | 'caretUseFrom'> & {
  note: FollowedNote | null
  readNoteContent: (noteId: string) => string
}) {
  const readText = useCallback(() => {
    if (!note) return ''
    return note.readSection?.()?.readEditorText() ?? readNoteContent(note.noteId)
  }, [note, readNoteContent])

  const [uses, setUses] = useState(NO_USES)
  useEffect(() => {
    let readVersion: number | undefined
    let timer: number | undefined
    const read = () => {
      readVersion = note?.readSection?.()?.editorTextVersion
      const next = imageUsesIn(readText())
      setUses((shown) => (areSameUses(shown, next) ? shown : next))
    }
    read()
    const unsubscribe = note?.readSection ? note.subscribe(() => {
      if (note.readSection?.()?.editorTextVersion === readVersion) return
      window.clearTimeout(timer)
      timer = window.setTimeout(read, TEXT_SETTLE_MS)
    }) : undefined
    return () => {
      window.clearTimeout(timer)
      unsubscribe?.()
    }
  }, [note, readText])

  const [caretUseFrom, setCaretUseFrom] = useState<number | null>(null)
  useEffect(() => {
    const section = note?.readSection?.()
    if (!section) {
      setCaretUseFrom(null)
      return
    }
    const follow = ({ start }: { start: number }) => setCaretUseFrom(uses.find((use) => start > use.from && start <= use.to)?.from ?? null)
    follow(section.latestEditorSelectionRef.current)
    return section.subscribeEditorSelection(follow)
  }, [note, uses])

  return <ImageLibraryList {...list} uses={uses} caretUseFrom={caretUseFrom} />
}

function areSameUses(a: readonly NoteImageUse[], b: readonly NoteImageUse[]): boolean {
  return a.length === b.length && a.every((use, index) => hasSameFields(use, b[index]))
}
