/**
 * The keys a speed reading session is worked with
 * (`speedReadingSession.ts`), on the desktop and on the phone's connected keyboard: Space or Down holds
 * it (which stops what goes on by itself, and reads on in what does not), Up goes back, Left and Right change the pace.
 *
 * ## Which keys it takes
 * Its own keys are taken in the window's CAPTURE phase, before the editor or
 * the app's shortcuts see them: Space would otherwise type into the note and
 * the arrows move the caret. In the edit view the editor is read-only while
 * the session runs (the desktop's `useSpeedReading.ts`, the phone's `MobileEditor.tsx`), because the note under the reading
 * row is hidden and an edit there would be made blind; plain typing keys are
 * swallowed besides, so they do not move the hidden caret. Everything else
 * passes through and does what it does anywhere: Escape switches modes (and
 * the mode reads on in the other one), F9 switches the mode off, a shortcut
 * with a modifier is that shortcut, a click is a click, and what is typed into
 * a field beside the note (search, a tag) is that field's.
 *
 * Escape's press is also the edit view's moment to hand its position over
 * (`leave`): the desktop switches modes on Escape's RELEASE, and the caret has to be
 * where reading got to before then for the switch to carry it across.
 */
import { isTextEntryElement } from '@thockdown/interaction/focusOwnership'
import type { SpeedReadingSession } from './speedReadingSession'

/** A key that edits the note when pressed without a modifier. */
function editsText(event: KeyboardEvent): boolean {
  return event.key.length === 1 || event.key === 'Enter' || event.key === 'Tab'
    || event.key === 'Backspace' || event.key === 'Delete'
}

/** Whether a key goes to a field beside the note (search, a tag, a name), whose keys are its own. */
function isTypedIntoField(target: EventTarget | null): boolean {
  return target instanceof Element && isTextEntryElement(target) && !target.closest('.cm-editor')
}

const ADVANCE_CODES = new Set(['Space', 'ArrowDown'])
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock', 'Fn'])

/** Hands the keys above to `session`. Returns what takes them back, which its end needs. */
export function installSpeedReadingKeys(session: SpeedReadingSession, view: 'edit' | 'render'): () => void {
  const heldCodes = new Set<string>()
  let paceKey: string | null = null

  const swallow = (event: KeyboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || MODIFIER_KEYS.has(event.key) || isTypedIntoField(event.target)) return
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey
    if (event.key === 'Escape') {
      if (!event.repeat) session.leave()
      return
    }
    const ownKey = plain && (ADVANCE_CODES.has(event.code) || event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp')
    if (!ownKey) {
      if (view === 'edit' && plain && editsText(event)) swallow(event)
      return
    }
    swallow(event)
    if (event.repeat) return
    if (ADVANCE_CODES.has(event.code)) {
      heldCodes.add(event.code)
      session.hold()
    } else if (event.key === 'ArrowUp') {
      session.back()
    } else {
      session.endPaceChange()
      paceKey = event.key
      session.startPaceChange(event.key === 'ArrowRight' ? 1 : -1)
    }
  }

  const onKeyUp = (event: KeyboardEvent) => {
    if (heldCodes.delete(event.code)) {
      swallow(event)
      if (heldCodes.size === 0) session.release()
    } else if (paceKey !== null && event.key === paceKey) {
      swallow(event)
      paceKey = null
      session.endPaceChange()
    }
  }

  const releaseAll = () => {
    heldCodes.clear()
    paceKey = null
    session.release()
    session.endPaceChange()
  }

  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', releaseAll, true)
  return () => {
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', releaseAll, true)
  }
}
