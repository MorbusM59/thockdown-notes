/**
 * The AUDIO OUTPUTS the listener can pick (audioConnection.ts), as the
 * dashboard's page while the dock's output button is open (Dashboard.tsx).
 * A six-column grid at the bottom of the page, two outputs to a row, the
 * first output on the bottom row and every next pair one row higher, each
 * output a name (two columns) and its icon (one column), mirrored about the
 * middle so the two icons of a row meet there:
 *
 *   name 3  icon 3 | icon 4  name 4
 *   name 1  icon 1 | icon 2  name 2
 *
 * The output media plays through shows pressed (none while disconnected); a
 * tap on another, on its name or its icon, plays through it (resuming, if
 * disconnected) and closes the page.
 */
import { useSyncExternalStore } from 'react'
import { audioOutputIcon, BLUETOOTH_B_PATH, readAudioConnection, resumeAudioConnection, subscribeAudioConnection, type AudioOutputKind } from '@thockdown/visualizer/sound/audioConnection'

/** An output kind's icon: Font Awesome's solid glyph, or Bluetooth's brand glyph from its path. */
export function AudioOutputIcon({ kind }: { kind: AudioOutputKind }) {
  return kind === 'bluetooth'
    ? <svg className="svg-inline--fa" viewBox="0 0 256 512" width="0.5em" height="1em" fill="currentColor" aria-hidden="true"><path d={BLUETOOTH_B_PATH} /></svg>
    : <span className={`fa-solid ${audioOutputIcon(kind)}`} aria-hidden="true" />
}

const BUTTON = 'btn-icon options-chip options-loadout-btn'

export function OutputPicker({ className = '', onPicked }: { className?: string; onPicked: () => void }) {
  const connection = useSyncExternalStore(subscribeAudioConnection, readAudioConnection)
  const rows = Math.ceil(connection.outputs.length / 2)
  return (
    <div className={`soundkeeper-outputs ${className}`} role="group" aria-label="Audio output">
      <div className="soundkeeper-outputs-grid">
        {connection.outputs.map((output, index) => {
          const active = output.active && connection.connected
          const row = rows - Math.floor(index / 2)
          const left = index % 2 === 0
          const pick = () => {
            resumeAudioConnection(output.id)
            onPicked()
          }
          const label = active ? `${output.name}: playing through it` : `${output.name}: tap to play through it`
          const pressed = active ? ' is-active' : ''
          return [
            <button
              key={`${output.id}-name`}
              type="button"
              className={`${BUTTON} soundkeeper-outputs-name${pressed}`}
              style={{ gridArea: `${row} / ${left ? 1 : 5} / span 1 / span 2` }}
              aria-pressed={active}
              aria-label={label}
              onClick={pick}
            >
              <span className="soundkeeper-outputs-name-text">{output.name}</span>
            </button>,
            <button
              key={`${output.id}-icon`}
              type="button"
              className={`${BUTTON}${pressed}`}
              style={{ gridArea: `${row} / ${left ? 3 : 4} / span 1 / span 1` }}
              aria-pressed={active}
              aria-label={label}
              onClick={pick}
            >
              <AudioOutputIcon kind={output.kind} />
            </button>,
          ]
        })}
      </div>
    </div>
  )
}
