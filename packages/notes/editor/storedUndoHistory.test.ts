// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EditorState, Transaction, type Text } from '@codemirror/state';
import { redo, undo, undoDepth } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { attachUndoHistory, createUndoHistoryScope, currentUndoHistory, detachUndoHistory, undoHistoryExtension } from './UndoHistoryScope';
import { EMPTY_UNDO_STEPS, type StoredUndoSteps, type UndoStack, type UndoStackChange } from '../store/undoSteps';
import { openStoredUndoHistory, stepReplacing, STORED_UNDO_CHARACTERS } from './storedUndoHistory';

// CodeMirror measures its text a frame after it was put up, which jsdom cannot.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;

/** A note as an app stores it: its text and its steps, in one write. */
class Stored {
  text = '';
  steps: StoredUndoSteps = EMPTY_UNDO_STEPS;
  written = 0;

  private stackAfter(stack: UndoStack, change: UndoStackChange | null): UndoStack {
    if (!change) return stack;
    this.written += change.steps.length;
    return { from: change.from, steps: [...stack.steps.slice(change.from - stack.from, change.keptTo - stack.from), ...change.steps] };
  }

  /** Another text is put in its place while it is closed. */
  replace(text: string) {
    const change = stepReplacing(this.steps, this.text, text, 1000);
    this.steps = { done: this.stackAfter(this.steps.done, change.done), undone: this.stackAfter(this.steps.undone, change.undone) };
    this.text = text;
  }

  /** The app opens the note, in an editor of its own. */
  open(minDepth = 1000) {
    const history = openStoredUndoHistory(this.steps);
    const text = this.text;
    const scope = createUndoHistoryScope({ minDepth, restore: (_key: string, doc: Text) => (doc.toString() === text ? history.recorded() : undefined) });
    const view = new EditorView({ state: EditorState.create({ doc: text, extensions: undoHistoryExtension(scope) }) });
    view.dispatch({ effects: detachUndoHistory(scope, view.state, null) });
    view.dispatch({ effects: attachUndoHistory(scope, view.state, 'note') });
    let clock = 0;
    return {
      view,
      get text() { return view.state.doc.toString(); },
      get depth() { return undoDepth(view.state); },
      type: (insert: string, at = view.state.doc.length) => {
        view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent: 'input.type', annotations: Transaction.time.of((clock += 1000)) });
      },
      move: (to: number) => view.dispatch({ selection: { anchor: to } }),
      undo: () => undo(view),
      redo: () => redo(view),
      save: () => {
        this.text = view.state.doc.toString();
        const next = history.changesTo(currentUndoHistory(scope, 'note'));
        if (!next) return;
        this.steps = { done: this.stackAfter(this.steps.done, next.change.done), undone: this.stackAfter(this.steps.undone, next.change.undone) };
        next.stored();
      },
    };
  }
}

describe('undo that outlives the app', () => {
  it('goes on where it was after a restart, back and forth', () => {
    const note = new Stored();
    const first = note.open();
    for (const word of ['one ', 'two ', 'three ']) first.type(word);
    first.undo();
    first.save();
    const second = note.open();
    expect(second.text).toBe('one two ');
    second.redo();
    expect(second.text).toBe('one two three ');
    for (let i = 0; i < 3; i += 1) second.undo();
    expect(second.text).toBe('');
    second.save();
    const third = note.open();
    for (let i = 0; i < 3; i += 1) third.redo();
    expect(third.text).toBe('one two three ');
  });

  it('stores only the steps a save adds', () => {
    const note = new Stored();
    const editor = note.open();
    for (let i = 0; i < 50; i += 1) {
      editor.type(`${i} `);
      if (i % 10 === 9) editor.save();
    }
    expect(note.written).toBe(50);
    editor.move(3);
    editor.save();
    expect(note.written).toBe(50);
    editor.type('x');
    editor.save();
    expect(note.written).toBe(51);
    editor.undo();
    editor.save();
    // The one step now to be redone.
    expect(note.written).toBe(52);
    expect(note.steps.done.steps).toHaveLength(50);
  });

  it('drops the oldest steps past the limits, and never the newest', () => {
    const note = new Stored();
    const editor = note.open(100);
    for (let i = 0; i < 400; i += 1) {
      editor.type('a');
      if (i % 7 === 0) editor.save();
    }
    editor.save();
    expect(note.steps.done.steps.length).toBe(editor.depth);
    expect(note.steps.done.steps.length).toBeLessThan(130);
    const reopened = note.open(100);
    while (reopened.undo()) { /* all of them */ }
    expect(reopened.text).toBe('a'.repeat(400 - note.steps.done.steps.length));

    // A deletion is stored with what it took.
    const long = 'long '.repeat(STORED_UNDO_CHARACTERS / 4);
    editor.type(long);
    editor.view.dispatch({ changes: { from: 0, to: editor.view.state.doc.length }, annotations: Transaction.time.of(1e9) });
    editor.save();
    expect(note.steps.done.steps).toHaveLength(1);
    const last = note.open();
    last.undo();
    expect(last.text).toBe('a'.repeat(400) + long);
  });

  it('keeps the text from before an undo past the opening when something is typed', () => {
    const note = new Stored();
    const before = note.open();
    for (const word of ['one ', 'two ', 'three ']) before.type(word);
    before.save();
    const editor = note.open();
    editor.type('four ');
    for (let i = 0; i < 3; i += 1) editor.undo();
    expect(editor.text).toBe('one ');
    editor.type('oops');
    expect(editor.text).toBe('one oops');
    editor.save();
    const reopened = note.open();
    reopened.undo();
    expect(reopened.text).toBe('one ');
    reopened.undo();
    expect(reopened.text).toBe('one two three four ');
    reopened.undo();
    expect(reopened.text).toBe('one two three ');
    expect(reopened.redo() && reopened.redo() && reopened.redo()).toBe(true);
    expect(reopened.text).toBe('one oops');
  });

  it('gives up what was undone since the opening, as ever', () => {
    const note = new Stored();
    const editor = note.open();
    for (const word of ['one ', 'two ']) editor.type(word);
    editor.undo();
    editor.type('other');
    editor.undo();
    editor.undo();
    expect(editor.text).toBe('');
  });

  it('takes a text put in the place of another as one step more', () => {
    const note = new Stored();
    const editor = note.open();
    for (const word of ['one ', 'two ', 'three ']) editor.type(word);
    editor.undo();
    editor.save();
    note.replace('one 2 ');
    const reopened = note.open();
    reopened.undo();
    expect(reopened.text).toBe('one two ');
    reopened.undo();
    expect(reopened.text).toBe('one ');
    while (reopened.redo()) { /* to the end */ }
    expect(reopened.text).toBe('one 2 ');
    note.replace(note.text);
    expect(note.text).toBe('one 2 ');
  });
});
