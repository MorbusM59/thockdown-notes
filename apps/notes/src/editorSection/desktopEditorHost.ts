import type { EditorHost } from '@thockdown/notes/editor/editorHost'
import { droppedLibraryImage } from '../imageLibrary/imageLibraryStore'
import { registerQuitParticipant } from '../shared/quitParticipants'
import { ARROW_KEY_VOICES, SHIFT_TAB_KEY_VOICE, TAB_KEY_VOICE } from '@thockdown/keystrokes/keyVoices'
import { suppressNextPlainTypingSoundOnce, typingSoundManager } from '@thockdown/keystrokes/TypingSoundManager'
import { spellCheckExtension } from '../spellCheck/spellCheckExtension'

/** What the desktop app gives the shared editor (`packages/notes/editor/editorHost.ts`). */
export const desktopEditorHost: EditorHost = {
  // The voices are named in packages/keystrokes/keyVoices.ts, so the escape-hold ring, which
  // arrows and Tab also turn, sounds like the editor's keyboard.
  keySounds: {
    arrow: (key, keyId) => { void typingSoundManager.playRandomClick({ ...ARROW_KEY_VOICES[key], keyId }) },
    tab: (shiftKey) => {
      // The burst is the sound for this key: the click of the text it changes is left out.
      suppressNextPlainTypingSoundOnce()
      void typingSoundManager.playRandomClick(shiftKey ? SHIFT_TAB_KEY_VOICE : TAB_KEY_VOICE)
    },
    undo: (keyId) => { void typingSoundManager.playRandomClick({ keyId, reverse: true, detune: -1200, gain: 0.7 }) },
    redo: (keyId) => { void typingSoundManager.playRandomClick({ keyId, detune: -1200, gain: 0.7 }) },
  },
  reviewFlags: () => window.thockdownReviewFlags,
  spellCheck: spellCheckExtension,
  registerQuitParticipant,
  droppedLibraryImage,
}
