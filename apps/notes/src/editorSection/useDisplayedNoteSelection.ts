import { useState } from 'react'
import type { MutableRefObject } from 'react'
import type { EditorSelectionState } from '@thockdown/notes/editor/EditorContract'

const ZERO_SELECTION: EditorSelectionState = { anchor: 0, focus: 0, start: 0, end: 0, isCollapsed: true }

export interface DisplayedNoteSelection {
  /** The selection right now, written on every editor change. */
  latestEditorSelectionRef: MutableRefObject<EditorSelectionState>
  setEditorSelection: (selection: EditorSelectionState) => void
  /** Calls `listener` after each `setEditorSelection`; returns the function that stops it. */
  subscribeEditorSelection: (listener: (selection: EditorSelectionState) => void) => () => void
}

/**
 * The displayed note's caret and selection, held outside React state: they
 * change with every caret move, and hardly anything drawn depends on them. An
 * action reads the ref when it runs; what draws something that follows from
 * the selection (the toolbar's lit buttons, the word count of a selection)
 * subscribes and sets state of its own only when that changed, so an ordinary
 * caret move renders nothing in the slot.
 */
export function useDisplayedNoteSelection(): DisplayedNoteSelection {
  return useState(createDisplayedNoteSelection)[0]
}

function createDisplayedNoteSelection(): DisplayedNoteSelection {
  const latestEditorSelectionRef = { current: ZERO_SELECTION }
  const listeners = new Set<(selection: EditorSelectionState) => void>()
  return {
    latestEditorSelectionRef,
    setEditorSelection: (selection) => {
      latestEditorSelectionRef.current = selection
      for (const listener of listeners) listener(selection)
    },
    subscribeEditorSelection: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
