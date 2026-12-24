import type { MouseEvent, PointerEvent, ReactNode } from 'react'

import { onPressLeave } from '@thockdown/interaction/holdTiming'
import { PresetChipGrid } from '@thockdown/interaction/PresetListControls'
import { idKind, LOADOUT_MAX_CUSTOM_SLOTS, type UiLoadoutEntry } from '@thockdown/look/loadouts'

/**
 * The Layouts view's preset grid: the shared `PresetChipGrid`, fed from the
 * database's layout rows, and split as `PresetGrid` splits a preset list
 * (`packages/interaction/PresetListControls.tsx`): the factory layouts of the
 * current mode and the light/dark switch sit in the view's section row
 * (App.tsx's `sectionRow`), the reader's own layouts and the plus in the
 * view below it (SidebarOptionsPanel).
 * Layouts are not on the preset-list model (they live in the database,
 * `packages/look/loadouts.ts`), so this is only the adapter onto the shared
 * chips: which entries, which plus, and a custom layout's export hold.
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
  trailing,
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
  /** A cell after the entries (the section row's light/dark switch). */
  trailing?: ReactNode
}) {
  const canCreate = customCount < LOADOUT_MAX_CUSTOM_SLOTS
  return (
    <PresetChipGrid
      label={scope === 'factory' ? 'Layout presets' : 'Custom layouts'}
      entries={entries}
      activeId={activeId}
      onSelect={onSelect}
      create={scope === 'custom' ? {
        label: 'Create a layout',
        tooltip: canCreate ? 'New layout' : 'No room for another layout',
        disabled: !canCreate,
        onCreate,
      } : null}
      entryProps={(entry) => (idKind(entry.id) === 'custom' ? {
        onPointerDown: (event: PointerEvent<HTMLButtonElement>) => onCustomPointerDown(event, entry.id),
        onPointerUp: onCustomHoldCancel,
        onPointerCancel: onCustomHoldCancel,
        onPointerLeave: onPressLeave(onCustomHoldCancel),
        'data-secondary-press': 'action',
        onContextMenu: onCustomContextMenu,
      } : { onContextMenu: onCustomContextMenu })}
      trailing={trailing}
      grouped={scope === 'factory'}
    />
  )
}
