// THE UNDO STEPS STORED WITH A NOTE, where an app keeps them past its closing
// (the phone). The database holds them as texts and knows nothing of what is in
// them; what makes and reads them is editor/storedUndoHistory.ts.

/** Steps at places that only go up, oldest first. */
export interface UndoStack {
  /** The place of the first one. */
  from: number;
  steps: string[];
}

export interface StoredUndoSteps {
  /** What undo takes back, the next one last. */
  done: UndoStack;
  /** What redo does again, the next one last. */
  undone: UndoStack;
}

export const EMPTY_UNDO_STEPS: StoredUndoSteps = { done: { from: 0, steps: [] }, undone: { from: 0, steps: [] } };

/** What a save changes in one of the two: only the places from `from` up to `keptTo` stay, and `steps` follow them. */
export interface UndoStackChange {
  from: number;
  keptTo: number;
  steps: string[];
}

export interface UndoStepsChange {
  done: UndoStackChange | null;
  undone: UndoStackChange | null;
}
