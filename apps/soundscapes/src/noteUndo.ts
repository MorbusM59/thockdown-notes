/**
 * THE UNDO HISTORY OF THE PHONE'S NOTES, which outlives the app: the Editor
 * records it (UndoHistoryScope.ts), noteStore.ts stores what each save added
 * and has it back when the note is opened. Kept apart from the store because
 * it comes with the editor's own code, loaded when the Editor is first shown.
 */
import { createUndoHistoryScope, currentUndoHistory } from '@thockdown/notes/editor/UndoHistoryScope'
import { openStoredUndoHistory, stepReplacing, type StoredUndoHistory } from '@thockdown/notes/editor/storedUndoHistory'
import type { StoredUndoSteps, UndoStepsChange } from '@thockdown/notes/store/undoSteps'
import { installUndoKeeper, readStoredUndo } from './noteStore'

/** What a note can take back at least, as long as its steps fit what is stored of them (STORED_UNDO_CHARACTERS). */
const UNDO_STEPS = 1000

/** Of each note opened here, what is stored of its history. */
const stored = new Map<string, StoredUndoHistory>()

/** Outlives the tab: a look at the Reader takes no undo away. */
export const UNDO_HISTORY = createUndoHistoryScope({
  minDepth: UNDO_STEPS,
  restore: (id, doc) => {
    const read = readStoredUndo(id)
    // A step is a place in the text it was made in, and splices the wrong one in any other.
    if (!read || doc.length !== read.text.length || doc.toString() !== read.text) return undefined
    const history = openStoredUndoHistory(read.steps)
    stored.set(id, history)
    return history.recorded()
  },
})

/** The step from the text and steps a closed note has to another text. */
export const stepTo = ({ text, steps }: { text: string; steps: StoredUndoSteps }, next: string): UndoStepsChange => stepReplacing(steps, text, next, UNDO_STEPS)

const NOTHING = { from: 0, keptTo: 0, steps: [] }

installUndoKeeper({
  takeChange: (id): UndoStepsChange | null => {
    const recorded = currentUndoHistory(UNDO_HISTORY, id)
    if (recorded === undefined) return null
    const known = stored.get(id)
    const history = known ?? openStoredUndoHistory()
    stored.set(id, history)
    const next = history.changesTo(recorded)
    next?.stored()
    // One that nothing is known to be stored of is stored whole, over whatever is there.
    return known ? next?.change ?? { done: null, undone: null } : { done: next?.change.done ?? NOTHING, undone: next?.change.undone ?? NOTHING }
  },
  startOver: (id) => { stored.delete(id) },
  forget: (id) => {
    stored.delete(id)
    UNDO_HISTORY.archive.delete(id)
    if (UNDO_HISTORY.shown?.key === id) UNDO_HISTORY.shown = null
  },
})
