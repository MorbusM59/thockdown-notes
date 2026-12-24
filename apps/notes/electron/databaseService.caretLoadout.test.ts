// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService, normalizeUiLayoutLoadout } from './databaseService'
import { LIGHT_FACTORY_PRESETS, NEUTRAL_BASE } from '@thockdown/look/presets'
import type { UiLayoutLoadout } from '@thockdown/look/loadouts'

const activeLightId = (service: DatabaseService) => service.listUiLoadouts().entries.find((row) => row.id > 0 && row.isActive)!.id

/**
 * The caret's appearance (Options > Caret) is layout-scoped, so it rides the
 * UiLayoutLoadout payload. Two halves of that trip are hand-maintained and can
 * silently drop a field without anything failing loudly:
 *
 *  - `normalizeUiLoadout`'s clamping, which every read and write routes
 *    through -- a field missing there reverts to its default on reload;
 *  - `TDL_SCALAR_KEYS`, the ordered list the .tdl exporter diffs against
 *    NEUTRAL_BASE -- a field missing there exports as if it were never
 *    changed, and re-imports as the default.
 *
 * These cover both, on a real on-disk database read back through a SECOND
 * DatabaseService instance so nothing is being served out of the first one's
 * own cache -- the same "simulate a real restart" shape stateService.test.ts
 * uses for the menu-state side of the same class of bug.
 */
describe('DatabaseService caret loadout fields', () => {
  let dataRoot: string
  let db: DatabaseService

  // Deliberately every caret field, and every one different from NEUTRAL_BASE,
  // so a field dropped anywhere along the way shows up as a mismatch.
  const caretOverrides = {
    caretSizeDeviationPx: -3,
    caretOutlineWidthPx: 4,
    caretOutlineColor: 'rgba(12, 34, 56, 0.78)',
    caretHaloSpreadPx: 17,
    caretHaloBlurPx: 11,
    caretHaloColor: 'rgba(210, 120, 30, 0.4)',
  } as const satisfies Partial<UiLayoutLoadout>

  const pendingLightPayload = (): UiLayoutLoadout => ({ ...NEUTRAL_BASE, ...caretOverrides })

  const activeLightLoadout = (service: DatabaseService): UiLayoutLoadout => {
    const entry = service.listUiLoadouts().entries.find((row) => row.id > 0 && row.isActive)
    if (!entry) throw new Error('no active light loadout')
    return entry.payload
  }

  beforeEach(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-caret-loadout-test-'))
    db = new DatabaseService(dataRoot)
    await db.initialize()
  })

  afterEach(() => {
    db.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it.each([6, 7])('keeps the look of an older version\'s active row %i as a layout of the reader\'s own', (id) => {
    db.listUiLoadouts()
    const raw = (db as unknown as { requireDb(): import('better-sqlite3').Database }).requireDb()
    raw.prepare('UPDATE ui_loadout_entries SET isActive = 0 WHERE id > 0').run()
    raw.prepare("INSERT INTO ui_loadout_entries (id, isActive, signature, payloadJson, updatedAt) VALUES (?, 1, '', ?, 0)")
      .run(id, JSON.stringify(pendingLightPayload()))
    const light = db.listUiLoadouts().entries.filter((entry) => entry.id > 0)
    expect(light.filter((entry) => entry.isActive).map((entry) => [entry.id, entry.name])).toEqual([[8, 'Layout A']])
    expect(activeLightLoadout(db)).toMatchObject(caretOverrides)
    expect(light.some((entry) => entry.id === id)).toBe(false)
  })

  it('has one layout active in each mode when the database had none', () => {
    db.listUiLoadouts()
    ;(db as unknown as { requireDb(): import('better-sqlite3').Database }).requireDb().prepare('UPDATE ui_loadout_entries SET isActive = 0').run()
    expect(db.listUiLoadouts().entries.filter((entry) => entry.isActive).map((entry) => entry.id).sort()).toEqual([-1, 1])
  })

  it('keeps an edit in the layout it was made in when another is selected', () => {
    db.editUiLoadout(activeLightId(db), pendingLightPayload())
    db.setActiveUiLoadout(2)
    const edited = db.listUiLoadouts().entries.find((row) => row.id === 1)!
    expect(edited.isActive).toBe(false)
    expect(edited.edited).toBe(true)
    expect(edited.payload).toMatchObject(caretOverrides)
  })

  it('writes a late edit into the layout it names, not the one active by then', () => {
    db.setActiveUiLoadout(2)
    const before = activeLightLoadout(db)
    db.editUiLoadout(1, pendingLightPayload())
    expect(activeLightId(db)).toBe(2)
    expect(activeLightLoadout(db)).toEqual(before)
    expect(db.listUiLoadouts().entries.find((entry) => entry.id === 1)?.payload).toMatchObject(caretOverrides)
  })

  it('round-trips every caret field through a real restart', async () => {
    db.createUiLoadout('light')
    db.editUiLoadout(activeLightId(db), pendingLightPayload())
    db.close()

    const reopened = new DatabaseService(dataRoot)
    await reopened.initialize()
    try {
      expect(activeLightLoadout(reopened)).toMatchObject(caretOverrides)
    } finally {
      reopened.close()
      // afterEach closes `db`; closing twice is not this test's business.
      db = reopened
    }
  })

  it('clamps out-of-range caret values instead of storing them verbatim', async () => {
    db.createUiLoadout('light')
    db.editUiLoadout(activeLightId(db), {
      ...NEUTRAL_BASE,
      caretSizeDeviationPx: 99,
      caretOutlineWidthPx: -12,
      caretHaloSpreadPx: 5000,
      caretHaloBlurPx: -4,
    })

    const stored = activeLightLoadout(db)
    expect(stored.caretSizeDeviationPx).toBe(5)
    expect(stored.caretOutlineWidthPx).toBe(0)
    expect(stored.caretHaloSpreadPx).toBe(20)
    expect(stored.caretHaloBlurPx).toBe(0)
  })

  it('normalizes new floating-point cursor and caret settings before signing a preset', () => {
    const preset = LIGHT_FACTORY_PRESETS[2]
    const normalized = normalizeUiLayoutLoadout(preset)
    expect(normalized).not.toBeNull()
    expect(normalized!.cursorSpinHz).toBe(0.2)
    expect(normalized!.cursorPulseMagnitude).toBe(Number(normalized!.cursorPulseMagnitude.toFixed(4)))
    expect(normalized!.cursorClickRamp).toBe(Number(normalized!.cursorClickRamp.toFixed(4)))
    expect(normalized!.cursorClickBalance).toBe(Number(normalized!.cursorClickBalance.toFixed(4)))
  })

  it('carries every caret field through a .tdl export/import cycle', async () => {
    db.createUiLoadout('light')
    db.editUiLoadout(activeLightId(db), pendingLightPayload())

    const tdl = db.buildTdlContent()
    // Each caret field differs from NEUTRAL_BASE, so each must appear as a
    // diff line -- this is what catches a key missing from TDL_SCALAR_KEYS.
    for (const key of Object.keys(caretOverrides)) {
      expect(tdl).toContain(`${key}:`)
    }

    const freshRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-caret-tdl-test-'))
    const fresh = new DatabaseService(freshRoot)
    await fresh.initialize()
    try {
      fresh.importTdlLoadouts(tdl)
      const imported = fresh.listUiLoadouts().entries
        .filter((row) => row.id > 0)
        .map((row) => row.payload)
      expect(imported.some((payload) => {
        return Object.entries(caretOverrides)
          .every(([key, value]) => payload[key as keyof UiLayoutLoadout] === value)
      })).toBe(true)
    } finally {
      fresh.close()
      rmSync(freshRoot, { recursive: true, force: true })
    }
  })
})
