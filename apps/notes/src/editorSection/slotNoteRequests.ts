/**
 * Which note a slot is to show, when showing one takes a while.
 *
 * Every way of putting a note into a slot, or emptying it, is a request.
 * Loading a note waits on the database (and on the parse of a large one), so a
 * second request can be made before the first has its text. The latest one is
 * what the reader asked for: an earlier one must stop at its next step and
 * change nothing, or a slow load takes the slot away from the note the reader
 * has moved on to and what they are typing lands in the wrong one.
 */
export interface SlotNoteRequest {
  /** False once another request was made: change nothing any more. */
  isCurrent: () => boolean
  /** The slot shows what was asked for. */
  complete: () => void
  /** It could not be shown, and the slot keeps what it had. Nothing if the request is not current. */
  abandon: () => void
}

export interface SlotNoteRequests {
  /** Asks for `noteId` (null: an empty slot), which overtakes any request still on its way. */
  begin: (noteId: string | null) => SlotNoteRequest
  /** Whether a request is still on its way. */
  isPending: () => boolean
  /**
   * Whether `noteId` is what the slot is to show: the note it was last asked
   * for, there already or not. For work done to the note in the slot that
   * waits on something: the slot may be the reader's next note by then.
   */
  wants: (noteId: string) => boolean
}

export function createSlotNoteRequests(): SlotNoteRequests {
  let latest = 0
  let wanted: string | null = null
  let shown: string | null = null
  let pending = false
  return {
    begin: (noteId) => {
      latest += 1
      const own = latest
      wanted = noteId
      pending = true
      const isCurrent = () => own === latest
      return {
        isCurrent,
        complete: () => {
          if (!isCurrent()) return
          shown = noteId
          pending = false
        },
        abandon: () => {
          if (!isCurrent()) return
          wanted = shown
          pending = false
        },
      }
    },
    isPending: () => pending,
    wants: (noteId) => wanted === noteId,
  }
}
