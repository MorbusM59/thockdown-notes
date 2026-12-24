import { useEffect, useRef, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from 'react'

import { ButtonGroup } from '@thockdown/interaction/ButtonGroup'
import { DockEntryRow } from '@thockdown/interaction/DockEntryRow'
import { armHold, HOLD_CONFIRM_MS, onPressLeave } from '@thockdown/interaction/holdTiming'
import { PresetMark } from '@thockdown/interaction/PresetMark'
import {
  activePreset,
  createPreset,
  defaultPresetIcon,
  deletePreset,
  editActivePreset,
  isEditedFactoryPreset,
  isFactoryPreset,
  newPresetId,
  presetsOf,
  renamePreset,
  restoreFactoryPreset,
  selectPreset,
  setPresetIcon,
  type PresetKind,
  type PresetList,
} from '@thockdown/interaction/presetList'

import { IconPicker } from '@thockdown/interaction/iconPicker/IconPicker'
import { closeIconPick, isPickingIconFor, readIconPick, subscribeIconPick, toggleIconPick } from '@thockdown/interaction/iconPicker/iconPick'

/** The icon picker target kinds whose entries are a PRESET LIST in Options. */
export type PresetPickKind = 'soundstage' | 'keystrokeSound' | 'flashing' | 'visualizer'

/**
 * One preset list's controls in Options (`packages/interaction/presetList.ts`),
 * the same for every list that uses the model: the GRID (every entry, the
 * active one marked, then the plus that copies the active one), the DOCK
 * (the active entry's mark and name, a reset, and a hold that trashes one of
 * the reader's own or restores a factory one as shipped) and the ICON PICKER
 * the dock's mark opens. A list hands over its kind and a few words; how
 * the list behaves is the model's, never a copy per list.
 */
interface PresetListHostProps<S> {
  kind: PresetKind<S>
  list: PresetList<S>
  /** Every change to the list; the owner plays the active entry when it changed. */
  onChange: (list: PresetList<S>) => void
}

export function PresetGrid<S>({ kind, list, onChange, idPrefix, label, plural, creates = true, scope = 'all', trailing, showsActive = true }: PresetListHostProps<S> & {
  /**
   * Which entries the grid holds: every one, or the list split in two -- the
   * factory entries in a view's section row, and the reader's own (with the
   * plus) in the view below it (`'factory'` never holds the plus).
   */
  scope?: 'all' | 'factory' | 'custom'
  /** A cell after the entries (the section row's own action), or nothing. */
  trailing?: ReactNode
  /** False while a choice outside the list stands in for it (Keystroke Sounds' mute): no entry is marked. */
  showsActive?: boolean
  /** Whether the grid ends in the plus that creates an entry; false where the grid only picks (the phone's dashboard). */
  creates?: boolean
  /** Prefix of a new entry's id. */
  idPrefix: string
  /** What the list is called, for its accessible name. */
  label: string
  /** "a soundstage", "a keystroke sound": what the plus creates. */
  plural: string
}) {
  const canCreate = list.custom.length < kind.maxCustom
  const entries = presetsOf(kind, list).filter((preset) => (
    scope === 'all' || (scope === 'factory') === isFactoryPreset(kind, preset.id)
  ))
  return (
    <PresetChipGrid
      label={label}
      entries={entries}
      activeId={showsActive ? list.activeId : null}
      onSelect={(id) => onChange(selectPreset(kind, list, id))}
      create={creates && scope !== 'factory' ? {
        label: `Create ${plural}`,
        tooltip: canCreate ? `New ${kind.noun.toLowerCase()}` : `No room for another ${kind.noun.toLowerCase()}`,
        disabled: !canCreate,
        onCreate: () => {
          const created = createPreset(kind, list, newPresetId(idPrefix))
          if (created) onChange(created)
        },
      } : null}
      trailing={trailing}
      grouped={scope === 'factory'}
    />
  )
}

/**
 * The chips of a preset grid, whatever stores the presets: one button per
 * entry (the active one marked) and optionally the plus. `PresetGrid` feeds
 * it from a preset list; the Layouts view (apps/notes LayoutPresetGrid) from
 * the database's layout rows. `entryProps` adds what only some entries have
 * (a custom layout's export hold).
 */
export function PresetChipGrid<Id extends string | number, E extends { id: Id } & Parameters<typeof PresetMark>[0]['preset']>({ label, entries, activeId, onSelect, create, entryProps, trailing, grouped = false }: {
  label: string
  entries: E[]
  activeId: Id | null
  onSelect: (id: Id) => void
  create: { label: string; tooltip: string; disabled: boolean; onCreate: () => void } | null
  entryProps?: (entry: E) => ButtonHTMLAttributes<HTMLButtonElement> & { 'data-secondary-press'?: 'action' | 'none' }
  /** A cell after the entries and the plus (a section row's own action, e.g. Keystroke Sounds' mute). */
  trailing?: ReactNode
  /** Whether the entries are drawn as one bundle (ButtonGroup), as a section row draws them beside its own action. */
  grouped?: boolean
}) {
  const chips = entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          className={`btn-icon options-chip options-loadout-btn${activeId === entry.id ? ' is-active' : ''}`}
          data-tooltip={entry.name}
          aria-label={entry.name}
          aria-pressed={activeId === entry.id}
          data-secondary-press="none"
          onClick={() => onSelect(entry.id)}
          {...entryProps?.(entry)}
        >
          <PresetMark preset={entry} />
        </button>
      ))
  return (
    <div className="options-loadout-grid" role="group" aria-label={label}>
      {grouped ? <ButtonGroup span={entries.length}>{chips}</ButtonGroup> : chips}
      {create ? <button
        type="button"
        className="btn-icon options-chip options-loadout-btn options-loadout-plus"
        aria-label={create.label}
        data-tooltip={create.tooltip}
        disabled={create.disabled}
        onClick={create.onCreate}
      >
        <span className="options-loadout-plus-glyph fa-solid fa-plus" aria-hidden="true" />
      </button> : null}
      {trailing}
    </div>
  )
}

/** The icon picker for the active entry of a preset list (iconPicker/iconPick.ts). */
export function PresetIconPicker<S>({ kind, list, onChange, pickKind, query }: PresetListHostProps<S> & { pickKind: PresetPickKind; query: string }) {
  const pick = useSyncExternalStore(subscribeIconPick, readIconPick)
  const id = pick?.target.kind === pickKind ? pick.target.id : null
  const preset = presetsOf(kind, list).find((candidate) => candidate.id === id)
  if (!preset) return null
  return (
    <IconPicker
      label={preset.name}
      current={preset.icon}
      query={query}
      onPick={(icon) => {
        closeIconPick()
        onChange(setPresetIcon(kind, list, preset.id, icon))
      }}
    />
  )
}

/**
 * The active entry's dock. `resetTo` is what the reset writes into it (as an
 * edit like any other).
 */
export function PresetDock<S>({ kind, list, onChange, pickKind, resetTo, trailing }: PresetListHostProps<S> & {
  pickKind: PresetPickKind
  resetTo: S
  /** A cell after the dock's own actions (the phone's help button), or nothing. */
  trailing?: ReactNode
}) {
  const pick = useSyncExternalStore(subscribeIconPick, readIconPick)
  const preset = activePreset(kind, list)
  const factory = isFactoryPreset(kind, preset.id)
  const unchanged = factory && !isEditedFactoryPreset(list, preset.id)
  const cancelHoldRef = useRef<(() => void) | null>(null)
  const cancelHold = () => {
    cancelHoldRef.current?.()
    cancelHoldRef.current = null
  }
  useEffect(() => cancelHold, [])
  const target = { kind: pickKind, id: preset.id }
  return (
    <div className="options-curve-rows options-dock-rows">
      <DockEntryRow
        className="preset-dock-row"
        entryId={preset.id}
        name={preset.name}
        takenNames={presetsOf(kind, list).filter((other) => other.id !== preset.id).map((other) => other.name)}
        onRename={(name) => onChange(renamePreset(kind, list, preset.id, name))}
        mark={{
          node: <PresetMark preset={preset} />,
          picking: isPickingIconFor(pick, target),
          onTogglePicker: () => toggleIconPick(target),
          onResetMark: () => onChange(setPresetIcon(kind, list, preset.id, defaultPresetIcon(kind, preset.id))),
        }}
      >
        <button
          type="button"
          className="options-curve-cell options-curve-button"
          data-tooltip={`Reset ${preset.name}`}
          aria-label={`Reset ${preset.name}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onChange(editActivePreset(kind, list, resetTo))}
        >
          <span className="fa-solid fa-circle-notch" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="options-curve-cell options-curve-button"
          data-tooltip={factory ? `Restore ${preset.name}` : `Trash ${preset.name}`}
          aria-label={factory ? `Restore ${preset.name} as shipped` : `Trash ${preset.name}`}
          data-secondary-press="none"
          disabled={unchanged}
          onPointerDown={(event) => {
            event.stopPropagation()
            if (event.button !== 0) return
            cancelHold()
            cancelHoldRef.current = armHold(() => {
              cancelHoldRef.current = null
              onChange(factory ? restoreFactoryPreset(list, preset.id) : deletePreset(kind, list, preset.id))
            }, HOLD_CONFIRM_MS)
          }}
          onPointerUp={cancelHold}
          onPointerCancel={cancelHold}
          onPointerLeave={onPressLeave(cancelHold)}
          onContextMenu={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          <span className={`fa-solid ${factory ? 'fa-rotate-left' : 'fa-trash-can'}`} aria-hidden="true" />
        </button>
        {trailing}
      </DockEntryRow>
    </div>
  )
}
