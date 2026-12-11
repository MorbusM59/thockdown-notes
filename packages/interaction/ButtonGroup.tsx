import type { ReactNode } from 'react'

/**
 * A BUTTON GROUP: buttons that belong together, drawn as one bundle inside a
 * button grid (`.options-loadout-grid`). It takes `span` of the grid's
 * columns and lays its buttons out across them at the small gap, the corners
 * where two buttons meet squared, so the bundle reads as one control and a
 * button outside it (a section row's mute) stands apart at the grid's own gap.
 */
export function ButtonGroup({ span, children }: { span: number; children: ReactNode }) {
  return (
    <div className="button-group" style={{ gridColumn: `span ${span}` }}>
      {children}
    </div>
  )
}
