// A key combination and whether a key event is one. The declarations are where
// they are used: the editor's own in `packages/notes/editor/editorShortcuts.ts`,
// an app's in the app.

/** One physical key combination. Absent modifiers must be UP. */
export interface KeyChord {
  /** `KeyboardEvent.key`; letters compare case-insensitively. */
  key?: string
  /** `KeyboardEvent.code`, for a key whose `key` changes with modifiers (Space). */
  code?: string
  ctrl?: true | 'or-meta'
  /** Cmd. Display only: a declaration's Mac chords are matched by CodeMirror. */
  meta?: true
  shift?: true
  alt?: true
}

/** The keyboard facts a chord is matched against -- a `KeyboardEvent` satisfies it. */
export interface KeyEventLike {
  key: string
  code?: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

function chordMatches(chord: KeyChord, event: KeyEventLike): boolean {
  if (chord.code !== undefined && event.code !== chord.code) return false
  if (chord.key !== undefined && event.key.toLowerCase() !== chord.key.toLowerCase()) return false
  const ctrlOk = chord.ctrl === 'or-meta'
    ? (event.ctrlKey || event.metaKey)
    : event.ctrlKey === Boolean(chord.ctrl) && !event.metaKey
  if (!ctrlOk) return false
  if (event.shiftKey !== Boolean(chord.shift)) return false
  return event.altKey === Boolean(chord.alt)
}

/**
 * The chord among `chords` that `event` is, or null. The chord rather than a
 * yes, so a declaration with several (Alt+Left and Alt+Right) still tells its
 * handler which one was pressed.
 */
export function matchChord(event: KeyEventLike, chords: readonly KeyChord[]): KeyChord | null {
  for (const chord of chords) {
    if (chordMatches(chord, event)) return chord
  }
  return null
}

export const ARROWS_LR: readonly KeyChord[] = [{ key: 'ArrowLeft' }, { key: 'ArrowRight' }]
export const ARROWS_UD: readonly KeyChord[] = [{ key: 'ArrowUp' }, { key: 'ArrowDown' }]

export const withModifiers = (chords: readonly KeyChord[], modifiers: Omit<KeyChord, 'key' | 'code'>): KeyChord[] =>
  chords.map((chord) => ({ ...chord, ...modifiers }))
