import { EditorState } from '@codemirror/state';
import { history, historyField, isolateHistory } from '@codemirror/commands';
import { EMPTY_UNDO_STEPS, type StoredUndoSteps, type UndoStackChange, type UndoStepsChange } from '../store/undoSteps';

/**
 * A document's undo history in the form an app stores it: two stacks of steps,
 * each a text, which grow at one end. A save names only what changed since the
 * last one, so what it costs follows the edit and not the history.
 */

/** A step as CodeMirror records it, which it exports only as part of a whole history. */
interface RecordedStep {
  /** Undefined in one that holds nothing but selections, which are not stored. */
  readonly changes?: object;
  readonly mapped?: object;
  toJSON(): { selectionsAfter: unknown };
}

interface RecordedHistory {
  readonly done: readonly RecordedStep[];
  readonly undone: readonly RecordedStep[];
}

const stepsIn = (steps: readonly RecordedStep[]): readonly RecordedStep[] => (steps.length > 0 && !steps[0].changes ? steps.slice(1) : steps);

/** How many steps a recorded history (`historyField`'s value) has to undo. */
export const doneSteps = (recorded: unknown): number => stepsIn((recorded as RecordedHistory).done).length;

/** The most a document's stored steps take, in characters. The newest is kept whatever it takes. */
export const STORED_UNDO_CHARACTERS = 1_000_000;

interface StoredStep {
  changes: object | undefined;
  mapped: object | undefined;
  text: string;
}

interface StoredStack {
  /** The place of its first step; places only go up, as the oldest are dropped. */
  from: number;
  steps: readonly StoredStep[];
}

const isSame = (stored: StoredStep, step: RecordedStep) => stored.changes === step.changes && stored.mapped === step.mapped;
const lengthOf = (steps: readonly StoredStep[]) => steps.reduce((sum, { text }) => sum + text.length, 0);

/** What `stack` becomes with `recorded`, in at most `room` characters but for its newest step. */
function stackAfter(stack: StoredStack, recorded: readonly RecordedStep[], room: number): StoredStack {
  // Where in the recorded steps the first stored one is, if it is there still:
  // the history is in memory from further back than it is stored, or the
  // other way round once it has dropped its oldest.
  let skippedStored = 0;
  let skippedRecorded = stack.steps.length === 0 ? 0 : recorded.findIndex((step) => isSame(stack.steps[0], step));
  if (skippedRecorded < 0) {
    skippedRecorded = 0;
    skippedStored = recorded.length === 0 ? 0 : Math.max(0, stack.steps.findIndex((stored) => isSame(stored, recorded[0])));
  }
  const kept = stack.steps.slice(skippedStored);
  const steps = recorded.slice(skippedRecorded).map((step, index): StoredStep => (
    kept[index] && isSame(kept[index], step) ? kept[index] : { changes: step.changes, mapped: step.mapped, text: JSON.stringify({ ...step.toJSON(), selectionsAfter: [] }) }
  ));
  let taken = lengthOf(steps);
  let dropped = 0;
  while (taken > room && dropped < steps.length - 1) {
    taken -= steps[dropped].text.length;
    dropped += 1;
  }
  return { from: stack.from + skippedStored + dropped, steps: steps.slice(dropped) };
}

function changeOf(before: StoredStack, after: StoredStack): UndoStackChange | null {
  const shift = after.from - before.from;
  let same = 0;
  while (same < after.steps.length && after.steps[same] === before.steps[same + shift]) same += 1;
  if (shift === 0 && same === after.steps.length && same === before.steps.length) return null;
  return { from: after.from, keptTo: after.from + same, steps: after.steps.slice(same).map(({ text }) => text) };
}

/** What to store for `after` to follow `before`, whose history `steps` is, as one step more. */
export function stepReplacing(steps: StoredUndoSteps, before: string, after: string, minDepth: number): UndoStepsChange {
  const stored = openStoredUndoHistory(steps);
  const state = EditorState.create({ doc: before, extensions: [historyField.init(() => stored.recorded()), history({ minDepth })] });
  // Only what differs, by its ends: a step holds the text it took away.
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  const changes = { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
  const next = state.update({ changes, annotations: isolateHistory.of('full') }).state;
  return stored.changesTo(next.field(historyField))?.change ?? { done: null, undone: null };
}

/** One open document's history as it is stored. */
export interface StoredUndoHistory {
  /** As CodeMirror takes it (`historyField`), for the text it was stored with. */
  recorded(): unknown;
  /** What to store for `recorded` to be what is stored, null when it is already; `stored` is called once it has been. */
  changesTo(recorded: unknown): { change: UndoStepsChange; stored: () => void } | null;
}

export function openStoredUndoHistory(steps: StoredUndoSteps = EMPTY_UNDO_STEPS): StoredUndoHistory {
  const parsed = (texts: readonly string[]) => texts.map((text) => JSON.parse(text) as unknown);
  // CodeMirror reads a history only as part of a state. Its text is not looked at.
  const history = EditorState.fromJSON(
    { doc: '', selection: { main: 0, ranges: [{ anchor: 0, head: 0 }] }, history: { done: parsed(steps.done.steps), undone: parsed(steps.undone.steps) } },
    { extensions: [historyField] },
    { history: historyField },
  ).field(historyField) as unknown as RecordedHistory;
  const stackOf = (recorded: readonly RecordedStep[], { from, steps: texts }: StoredUndoSteps['done']): StoredStack => ({
    from,
    steps: recorded.map((step, index) => ({ changes: step.changes, mapped: step.mapped, text: texts[index] })),
  });
  let done = stackOf(history.done, steps.done);
  let undone = stackOf(history.undone, steps.undone);
  return {
    recorded: () => history,
    changesTo: (value) => {
      const recorded = value as RecordedHistory;
      const nextUndone = stackAfter(undone, stepsIn(recorded.undone), STORED_UNDO_CHARACTERS);
      const nextDone = stackAfter(done, stepsIn(recorded.done), STORED_UNDO_CHARACTERS - lengthOf(nextUndone.steps));
      const change: UndoStepsChange = { done: changeOf(done, nextDone), undone: changeOf(undone, nextUndone) };
      if (!change.done && !change.undone) return null;
      return {
        change,
        stored: () => {
          done = nextDone;
          undone = nextUndone;
        },
      };
    },
  };
}
