/**
 * GIVING THE KEY BAR ITS KEYS (keyBar.ts), a part of the keyboard's settings:
 * while it is switched on, the bar on the keyboard below shows its sections
 * apart; those tapped there get the key chosen here. Folding the part away or
 * leaving the settings switches it off (KeyboardSettings.tsx).
 */
import { OptionsSubsectionLabel } from '@thockdown/interaction/OptionsSubsectionLabel'
import { editKeyboard, setBarEdit, useKeyboard, useNotes } from '../noteStore'
import { assignSections, BAR_KEYS, barKey, type SectionRange } from './keyBar'

function KeysToChoose({ chosen }: { chosen: SectionRange | null }) {
  const { keyBar } = useKeyboard()
  const given = chosen === null ? [] : keyBar.slice(chosen.from, chosen.to + 1).map(({ tap }) => tap)
  const gone = chosen === null ? null : BAR_KEYS[0].keys.map(({ id }) => assignSections(keyBar, chosen, id)).find((result) => 'gone' in result) ?? null
  return (
    <>
      <p className="mobile-bar-hint" role="status">
        {chosen === null ? 'Tap a section of the bar at the very bottom, or slide across several.'
          : gone !== null ? `${barKey(gone.gone).name} needs a place. Give it another section first.`
          : 'Choose the key for it.'}
      </p>
      {BAR_KEYS.map(({ name, keys }) => (
        <div key={name}>
          <OptionsSubsectionLabel>{name}</OptionsSubsectionLabel>
          <div className="options-loadout-grid" role="group" aria-label={name}>
            {keys.map(({ id, name: label, icon, face }) => {
              const result = chosen === null ? null : assignSections(keyBar, chosen, id)
              const isGiven = given.length > 0 && given.every((tap) => tap === id)
              return (
                <button key={id} type="button" className={`btn-icon options-chip options-loadout-btn${isGiven ? ' is-active' : ''}`} aria-label={`Key: ${label}`} aria-pressed={isGiven} disabled={result === null || !('bar' in result)} onClick={() => { if (result && 'bar' in result) editKeyboard(() => ({ keyBar: result.bar })) }}>
                  {icon ? <span className={`fa-solid ${icon}`} aria-hidden="true" /> : <span className="mobile-bar-key-face" aria-hidden="true">{face || '\u2423'}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </>
  )
}

export function KeyBarOptions() {
  const { barEdit } = useNotes()
  return (
    <>
      <div className="options-loadout-grid mobile-named-choices" role="group" aria-label="Key bar">
        {([['Type', 'fa-keyboard', false], ['Assign keys', 'fa-hand-pointer', true]] as const).map(([name, icon, edits]) => (
          <button key={name} type="button" className={`btn-icon options-chip options-loadout-btn${(barEdit !== null) === edits ? ' is-active' : ''}`} aria-label={name} aria-pressed={(barEdit !== null) === edits} onClick={() => setBarEdit(edits ? { chosen: null } : null)}>
            <span className={`fa-solid ${icon}`} aria-hidden="true" />
            <span className="mobile-choice-name">{name}</span>
          </button>
        ))}
      </div>
      {barEdit !== null ? <KeysToChoose chosen={barEdit.chosen} /> : null}
    </>
  )
}
