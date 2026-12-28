import { findOpenItemSourceAtLine, toggleChecklistItem, type OpenItemSource } from '@thockdown/notes/text/openItemsText'
import type { NoteDocumentStore } from './noteDocumentStore'

/**
 * Ticks and unticks the Open Items chapter's checkboxes, each in the note its
 * item comes from. `toggle(text, line)` flips the item that line `line` of
 * the chapter, whose text on screen is `text`, stands for, and answers
 * whether it was there to flip.
 *
 * The line is read against the text ON SCREEN: the stored chapter may have
 * been regenerated since, with other items on its lines. And a source note
 * open in a slot is changed as every other outside change to an open note
 * is, through its document: written to the database behind it, the change
 * was undone by that note's next save.
 *
 * One toggle at a time: which item a line stands for depends on which lines
 * before it are ticked.
 */
export function createOpenItemToggle(
  documents: Pick<NoteDocumentStore, 'change'>,
  toggleStored: (item: OpenItemSource) => Promise<number | null>,
) {
  let listText = ''
  /** The lines ticked since the chapter was written, each with its item's place among all of its wording. */
  const ticked = new Map<number, number>()
  let queue: Promise<unknown> = Promise.resolve()

  const toggleNow = async (text: string, line: number): Promise<boolean> => {
    if (text !== listText) {
      listText = text
      ticked.clear()
    }
    const found = findOpenItemSourceAtLine(text, line, (other) => ticked.has(other))
    if (!found) return false
    const tickedAt = ticked.get(line)
    const item: OpenItemSource = tickedAt === undefined ? found : { ...found, occurrenceIndex: tickedAt, among: 'all' }
    let index: number | null = null
    const isOpen = documents.change(item.noteId, (source) => {
      const toggled = toggleChecklistItem(source, item)
      index = toggled?.index ?? null
      return toggled?.text ?? source
    })
    if (!isOpen) index = await toggleStored(item)
    if (index === null) return false
    if (tickedAt === undefined) ticked.set(line, index)
    else ticked.delete(line)
    return true
  }

  return (text: string, line: number): Promise<boolean> => {
    const run = queue.then(() => toggleNow(text, line))
    queue = run.catch(() => {})
    return run
  }
}
