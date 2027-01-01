import { StateEffect, type Extension } from '@codemirror/state';
import type { ReviewFlagsApi } from './reviewFlags';

/*
 * WHAT THE EDITOR ASKS OF THE APP IT RUNS IN.
 *
 * The editor is shared; these are the services around it that differ from app
 * to app, or that an app may not have. Every one is optional, and the editor
 * does without what is missing: no sounds, no flags, no spell checking. What a
 * NOTE is told (its text changed, a key asks for a transform) is not here but
 * in `EditorBindings` (EditorContract.ts), which belongs to the slot.
 *
 * An app hands over one constant object: the editor reads it when it mounts.
 */

export type EditorArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/**
 * The keys whose sound the editor itself has to announce, because no change of
 * text says they were pressed. Typed characters are heard through
 * `EditorBindings.onTextChange`. `keyId` names the key with its modifiers.
 */
export interface EditorKeySounds {
  arrow(key: EditorArrowKey, keyId: string): void;
  /** Tab, whatever it goes on to do; the text it may change makes no sound of its own. */
  tab(shiftKey: boolean): void;
  undo(keyId: string): void;
  redo(keyId: string): void;
}

export interface EditorSpellCheckOptions {
  /** The editor's current row height and cell width. */
  readGrid: () => { lineHeightPx: number; cellWidthPx: number };
  /** The element the outlines are drawn into, positioned in the scroller's content coordinates. */
  host: () => HTMLElement | null;
}

/** An image of the app's own library dropped on the text; `ready` is awaited before it is referenced. */
export interface DroppedLibraryImage {
  id: string;
  ready: Promise<void> | null;
}

export interface EditorHost {
  /**
   * How the editor is typed into. As a text field, the default, the browser
   * edits the text and the editor follows. With 'keys' the text is only
   * something that holds the keyboard: nothing on it asks the system for an
   * on-screen keyboard or its selection handles.
   */
  input?: 'text-field' | 'keys';
  keySounds?: EditorKeySounds;
  /** Where the flags beside the lines are kept, asked for at each use. */
  reviewFlags?: () => ReviewFlagsApi | undefined;
  /** The spell checker, as an extension for one editor. */
  spellCheck?: (options: EditorSpellCheckOptions) => Extension;
  /** Registers what must be written before the app stops; returns the unregister. */
  registerQuitParticipant?: (name: string, settle: () => Promise<unknown> | void) => () => void;
  droppedLibraryImage?: (data: DataTransfer | null) => DroppedLibraryImage | null;
}

export const NO_EDITOR_HOST: EditorHost = {};

/**
 * The text moved sideways or down inside the editor with no edit and no
 * change CM6 reports: the content's padding, which makes room for the line
 * numbers, is a style this app writes, and CM6's `geometryChanged` leaves
 * horizontal padding out.
 */
export const textMovedByPadding = StateEffect.define<null>();
