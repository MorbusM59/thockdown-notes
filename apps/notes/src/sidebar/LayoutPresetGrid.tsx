import type { MouseEvent, PointerEvent } from 'react'

import { PresetMark } from '@thockdown/interaction/PresetMark'
import { idKind, LOADOUT_MAX_CUSTOM_SLOTS, type UiLoadoutEntry } from '@thockdown/look/loadouts'

/**
 * The Layouts view's preset grid, split as `PresetGrid` splits a preset list
 * (`packages/interaction/PresetListControls.tsx`): the factory layouts of the
 * current mode and the plus sit in the view's section row (App.tsx's
 * `sectionRow`), the reader's own layouts in the view below it
 * (SidebarOptionsPanel), which shows that block only when there are any.
 * Layouts keep their own grid because they live in the database rather than
 * on the preset-list model (`packages/look/loadouts.ts`).
 */
export function LayoutPresetGrid({
  scope,
  entries,
  activeId,
  onSelect,
  customCount,
  onCreate,
  onCustomPointerDown,
  onCustomHoldCancel,
  onCustomContextMenu,
}: {
  scope: 'factory' | 'custom'
  /** The entries of `scope`, in order. */
  entries: UiLoadoutEntry[]
  activeId: number | null
  onSelect: (id: number) => void
  /** How many layouts of the reader's own exist, deciding whether the plus has room. */
  customCount: number
  onCreate: () => void
  /** A custom layout's right-press hold (export); unused for factory layouts. */
  onCustomPointerDown: (event: PointerEvent<HTMLButtonElement>, id: number) => void
  onCustomHoldCancel: () => void
  onCustomContextMenu: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  const canCreate = customCount < LOADOUT_MAX_CUSTOM_SLOTS
  return (
    <div className="options-loadout-grid" role="group" aria-label={scope === 'factory' ? 'Layout presets' : 'Custom layouts'}>
      {entries.map((entry) => {
        const isCustom = idKind(entry.id) === 'custom'
        return (
          <button
            key={entry.id}
            type="button"
            className={`btn-icon options-chip options-loadout-btn${activeId === entry.id ? ' is-active' : ''}`}
            data-tooltip={entry.name}
            aria-label={entry.name}
            aria-pressed={activeId === entry.id}
            onClick={() => onSelect(entry.id)}
            {...(isCustom ? {
              onPointerDown: (event: PointerEvent<HTMLButtonElement>) => onCustomPointerDown(event, entry.id),
              onPointerUp: onCustomHoldCancel,
              onPointerCancel: onCustomHoldCancel,
              onPointerLeave: onCustomHoldCancel,
            } : {})}
            data-secondary-press={isCustom ? 'action' : 'none'}
            onContextMenu={onCustomContextMenu}
          >
            <PresetMark preset={entry} />
          </button>
        )
      })}
      {scope === 'factory' ? (
        <button
          type="button"
          className="btn-icon options-chip options-loadout-btn options-loadout-plus"
          aria-label="Create a layout"
          data-tooltip={canCreate ? 'New layout' : 'No room for another layout'}
          disabled={!canCreate}
          onClick={onCreate}
        >
          <span className="options-loadout-plus-glyph fa-solid fa-plus" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
