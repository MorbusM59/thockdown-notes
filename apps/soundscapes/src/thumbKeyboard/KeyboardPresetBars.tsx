/**
 * THE KEYBOARD TAB'S PRESETS (keyboardPresets.ts), in the two bars round its
 * page: the factory ones with the mute in the row under the tabs, as the
 * desktop's Keystroke Sounds view has them, and the active one's icon, name,
 * reset and restore or trash in the row above the keys, the desktop's dock.
 * The reader's own are on the page (KeyboardSettings.tsx).
 */
import { PresetDock, PresetGrid } from '@thockdown/interaction/PresetListControls'
import { SectionRow } from '@thockdown/interaction/SectionSelector'
import { setKeyboards, setKeystrokesMuted, useNotes } from '../noteStore'
import { KEYBOARD_KIND, NEUTRAL_KEYBOARD, type KeyboardPresets } from './keyboardPresets'

/** Choosing a keyboard is asking to hear it. */
const choose = (list: KeyboardPresets) => {
  setKeyboards(list)
  setKeystrokesMuted(false)
}

const GRID = { kind: KEYBOARD_KIND, onChange: choose, idPrefix: 'keys', plural: 'a keyboard' }

/** Goes into the section row. */
export function FactoryKeyboards() {
  const { keyboards, keystrokesMuted } = useNotes()
  return (
    <PresetGrid {...GRID} list={keyboards} label="Keyboards" scope="factory" showsActive={!keystrokesMuted} trailing={(
      <button type="button" className={`btn-icon options-chip options-loadout-btn${keystrokesMuted ? ' is-active' : ''}`} aria-label="Mute keystroke sounds" aria-pressed={keystrokesMuted} onClick={() => setKeystrokesMuted(true)}>
        <span className="fa-solid fa-ban" aria-hidden="true" />
      </button>
    )} />
  )
}

export function OwnKeyboards() {
  const { keyboards, keystrokesMuted } = useNotes()
  return <PresetGrid {...GRID} list={keyboards} label="Your keyboards" scope="custom" showsActive={!keystrokesMuted} />
}

export function KeyboardPresetBar() {
  const { keyboards } = useNotes()
  return <SectionRow><PresetDock kind={KEYBOARD_KIND} list={keyboards} onChange={setKeyboards} pickKind="keystrokeSound" resetTo={NEUTRAL_KEYBOARD} /></SectionRow>
}
