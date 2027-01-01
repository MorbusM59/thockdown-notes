import { ChangeSet, Compartment, EditorState, type Extension, type StateEffect, type Text, type Transaction } from '@codemirror/state';
import { history, historyField, isolateHistory, redo, redoDepth, undoDepth } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { doneSteps } from './storedUndoHistory';

/**
 * One undo history per DOCUMENT, not per editor.
 *
 * An editor (one per slot) is mounted once and shows many documents in turn:
 * notes, the User Guide's chapters, Time Machine snapshots. CM6 keeps a
 * single history per editor state, so without this the history outlived the
 * document it described. Loading the next document was itself a recorded,
 * undoable full-document replace, and undoing past the reader's own typing
 * reverted it: the previous document's text (the User Guide, in the report
 * that found this) was written into the current note and then saved.
 *
 * The rule here: a history is bound to a key naming the document it was
 * recorded against. Switching documents removes the history field for the
 * replace itself (so loading is never an undo step), sets the old history
 * aside under the old key, and installs the new document's own history --
 * the one it had when it was left, if its text is exactly what it was then,
 * otherwise an empty one.
 */
export interface UndoHistoryScope {
  readonly compartment: Compartment;
  readonly archive: Map<string, ArchivedUndoHistory>;
  /** Set where histories outlive the app (`LastingUndo`). */
  readonly lasting: LastingUndo | null;
  /** How many steps the shown document had to undo when it was opened. */
  openedDepth: number;
  /** The document on screen and its history as it is now, where `lasting` is set. */
  shown: { key: string; history: unknown } | null;
}

/**
 * Undo that outlives the app: the app stores each document's history and hands
 * it back when the document is opened (storedUndoHistory.ts).
 */
export interface LastingUndo {
  /** How many steps a document keeps at least. */
  minDepth: number;
  /** The stored history of `key` as it was at `doc`, or undefined. Asked where the archive has none. */
  restore: (key: string, doc: Text) => unknown;
}

/**
 * A set-aside history and the text it was recorded against. Restored only
 * onto identical text: history events are position-based, and replayed over
 * different text (the note edited in another slot since, or restored from a
 * snapshot) an undo would splice fragments into the wrong places.
 */
export interface ArchivedUndoHistory {
  doc: Text;
  history: unknown;
  /** The scope's, when it was set aside. */
  openedDepth: number;
}

/**
 * How many set-aside histories one editor keeps. Each holds its document's
 * text and every deleted fragment, so this bounds memory; the least recently
 * left document is dropped first and comes back with an empty history.
 */
export const UNDO_HISTORY_ARCHIVE_LIMIT = 16;

export function createUndoHistoryScope(lasting: LastingUndo | null = null): UndoHistoryScope {
  return { compartment: new Compartment(), archive: new Map(), lasting, openedDepth: 0, shown: null };
}

function recordingExtension(scope: UndoHistoryScope): Extension {
  if (!scope.lasting) return history();
  return [
    history({ minDepth: scope.lasting.minDepth }),
    EditorView.updateListener.of(({ view, state, transactions }) => {
      if (scope.shown) scope.shown.history = state.field(historyField, false) ?? scope.shown.history;
      for (const transaction of transactions) {
        const kept = historyKeepingUndoneText(scope, transaction);
        // Only ever for the last one: the history is that of the text now shown.
        if (kept === null || transaction.state !== view.state) continue;
        view.dispatch({ effects: scope.compartment.reconfigure([]) });
        view.dispatch({ effects: scope.compartment.reconfigure([historyField.init(() => kept), recordingExtension(scope)]) });
      }
    }),
  ];
}

/**
 * Typing after an undo gives up what could be redone. Past the point where the
 * document was opened that would be work of another day, gone by one accidental
 * key, so there the undoing itself becomes a step: the history as if the text
 * from before it had been replaced by the undone one, or null where nothing is
 * to be kept. Follows `openedDepth` through the transaction as well.
 */
export function historyKeepingUndoneText(scope: UndoHistoryScope, transaction: Transaction): unknown {
  const { startState: before, state: after } = transaction;
  if (!transaction.docChanged || transaction.isUserEvent('undo') || transaction.isUserEvent('redo')) return null;
  if (before.field(historyField, false) === undefined || after.field(historyField, false) === undefined) return null;
  const depth = undoDepth(before);
  if (depth >= scope.openedDepth || redoDepth(before) === 0 || redoDepth(after) > 0) {
    // The oldest steps were dropped for the new one.
    if (undoDepth(after) < depth) scope.openedDepth = Math.max(0, scope.openedDepth - (depth + 1 - undoDepth(after)));
    return null;
  }
  const recorded = before.field(historyField);
  let state = EditorState.create({
    doc: before.doc,
    selection: before.selection,
    extensions: [historyField.init(() => recorded), history({ minDepth: scope.lasting?.minDepth ?? 0 })],
  });
  let redone = ChangeSet.empty(before.doc.length);
  while (redo({ state, dispatch: (step) => { redone = redone.compose(step.changes); state = step.state; } })) { /* to the text from before the undoing */ }
  const step = (changes: ChangeSet, selection = before.selection) => {
    state = state.update({ changes, selection, annotations: isolateHistory.of('full') }).state;
  };
  step(redone.invert(before.doc));
  step(transaction.changes, after.selection);
  return state.field(historyField);
}

/** The history extension an editor is created with. */
export function undoHistoryExtension(scope: UndoHistoryScope): Extension {
  return scope.compartment.of(recordingExtension(scope));
}

/**
 * Step one of a document switch, read from the state BEFORE the new text is
 * dispatched: sets the outgoing history aside under `previousKey` and returns
 * the effect that removes the history field. Dispatch it in the same
 * transaction as the replace, so the replace is not recorded at all.
 */
export function detachUndoHistory(scope: UndoHistoryScope, state: EditorState, previousKey: string | null): StateEffect<unknown> {
  const recorded = state.field(historyField, false);
  if (previousKey !== null) scope.archive.delete(previousKey);
  // Nothing to undo or redo is what a missing entry already means.
  if (previousKey !== null && recorded !== undefined && (scope.lasting || undoDepth(state) > 0 || redoDepth(state) > 0)) {
    scope.archive.set(previousKey, { doc: state.doc, history: recorded, openedDepth: scope.openedDepth });
    while (scope.archive.size > UNDO_HISTORY_ARCHIVE_LIMIT) {
      const oldest = scope.archive.keys().next().value;
      if (oldest === undefined) break;
      scope.archive.delete(oldest);
    }
  }
  scope.shown = null;
  return scope.compartment.reconfigure([]);
}

/**
 * Step two, read from the state AFTER the new text is in: the effect that
 * installs `nextKey`'s history -- the archived one if it was recorded against
 * exactly this text, otherwise an empty one.
 */
export function attachUndoHistory(scope: UndoHistoryScope, state: EditorState, nextKey: string | null): StateEffect<unknown> {
  const archived = nextKey === null ? undefined : scope.archive.get(nextKey);
  if (nextKey !== null) scope.archive.delete(nextKey);
  const isCurrent = archived?.doc.eq(state.doc) === true;
  const restored = isCurrent ? archived.history : nextKey === null ? undefined : scope.lasting?.restore(nextKey, state.doc);
  scope.openedDepth = isCurrent ? archived.openedDepth : restored === undefined ? 0 : doneSteps(restored);
  if (scope.lasting && nextKey !== null) scope.shown = { key: nextKey, history: restored };
  return scope.compartment.reconfigure(
    restored === undefined ? recordingExtension(scope) : [historyField.init(() => restored), recordingExtension(scope)],
  );
}

/** The history of `key` as it is now, on screen in `state` or set aside; undefined for one that has none. */
export function currentUndoHistory(scope: UndoHistoryScope, key: string): unknown {
  return (scope.shown?.key === key ? scope.shown : scope.archive.get(key))?.history;
}

/**
 * What makes a document read-only. `editable` alone stops typing but not
 * commands: CM6's undo/redo (and every editing command) check
 * `EditorState.readOnly`, so without it Ctrl+Z still rewrote a read-only
 * document such as the User Guide. Where the app hands the editor its keys
 * (`EditorHost.input`), its text is never a text field, whether or not it may
 * be changed.
 */
export function readOnlyExtension(readOnly: boolean, isTextField: boolean): Extension {
  return [EditorView.editable.of(isTextField && !readOnly), EditorState.readOnly.of(readOnly)];
}
