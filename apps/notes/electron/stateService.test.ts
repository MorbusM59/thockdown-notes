// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { DEFAULT_VISUALIZER } from '@thockdown/look/visualizer'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { StateService } from './stateService'
import type { PersistedMenuState } from '../src/shared/appState'
import { UI_FONT_SCALE_MAX, UI_FONT_SCALE_MIN } from '@thockdown/look/uiTypography'
import { THOCKQUEST } from '@thockdown/adventure/content'
import { choose, enterEntryScreen, type DirectorDeps } from '@thockdown/adventure/core/director'
import { emptySave } from '@thockdown/adventure/model/gameState'
import { ROOT_STAGE_ID, STAGES } from '@thockdown/adventure/stages'
import { DEFAULT_SOUNDSCAPE_PREFERENCES, SOUNDSCAPE_FACTORY_PRESETS, cloneSettings } from '@thockdown/soundscape/soundscape'
import { DEFAULT_KEYSTROKE_SOUND_PREFERENCES, FACTORY_KEYSTROKE_SOUNDS } from '../src/shared/keystrokeSounds'
import { DEFAULT_SOUNDSTAGE_PREFERENCES, NEUTRAL_SOUNDSTAGE } from '@thockdown/visualizer/shared/soundstages'
import { DEFAULT_FLASH_SHAPE_PREFERENCES, FACTORY_FLASH_SHAPES, FLASH_MATCHING_DEFAULT } from '@thockdown/visualizer/shared/flashing'

// Regression coverage for the exact bug class this file is prone to:
// sanitizeMenu (private, routed through by both saveAppState and
// loadAppState) is a hand-maintained allowlist of PersistedMenuState's
// fields -- a field can exist on the type, be written correctly by the
// renderer, and still never actually persist in the real app if
// sanitizeMenu simply never learned about it. isDoubleSizeMode shipped this
// way for a full release: the renderer-side fix (App.tsx's
// persistedMenuStateRef) was real and necessary but insufficient on its
// own, and went undetected because it was only verified against the
// browser-mode mock (installBrowserMockBridges.ts), which clones state
// verbatim and never exercises sanitizeMenu at all. Only a test against the
// real StateService (actual file I/O, actual sanitization) can catch this.
describe('StateService app-state field round-trip', () => {
  let dataRoot: string

  beforeEach(() => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-state-test-'))
  })

  afterEach(() => {
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('persists isDoubleSizeMode across a save -> fresh-instance load, simulating an app restart', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '', isDoubleSizeMode: true },
    })

    // A fresh instance (no in-memory cache carried over) reading from disk
    // is what a real app restart does -- not reusing the same StateService
    // object, which could trivially pass from memory.
    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.menu?.isDoubleSizeMode).toBe(true)
  })

  it('persists the visualizer font across a restart, and leaves it absent in a save without one', async () => {
    const menu = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu })
    expect((await new StateService(dataRoot).loadAppState()).menu?.visualizerFont).toBeUndefined()

    await new StateService(dataRoot).saveAppState({
      selectedNoteId: null,
      menu: { ...menu, visualizerFont: { style: 'vt323', sizePx: 20.5, boxSize: 1.4 } },
    })
    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.visualizerFont).toEqual({ style: 'vt323', sizePx: 20.5, boxSize: 1.4 })
  })

  it('persists the tags narrowing the music pool across a restart, cleaned, reading a bare name as a Thockdown Tag', async () => {
    const menu = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    const stored = ['Calm', ' calm', { kind: 'genre', name: 'Calm' }, { kind: 'mood', name: 'Night ' }, { kind: 'bogus', name: 'X' }]
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...menu, musicPoolTags: stored as never } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.musicPoolTags).toEqual([
      { kind: 'soundkeeper', name: 'Calm' }, { kind: 'genre', name: 'Calm' }, { kind: 'mood', name: 'Night' },
    ])
  })

  it('persists the library choice narrowing the music pool across a restart, and drops a malformed one', async () => {
    const menu = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...menu, musicLibraryChoice: ['artist', 'Ann', 'First'] } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.musicLibraryChoice).toEqual(['artist', 'Ann', 'First'])
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...menu, musicLibraryChoice: ['folder'] as never } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.musicLibraryChoice).toBeNull()
  })

  it('persists the picked audio output across a restart', async () => {
    const menu = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...menu, audioOutputDeviceId: 'abc123' } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.audioOutputDeviceId).toBe('abc123')
  })

  it('persists the spell checker\'s active dictionaries and spell-check colour across a restart', async () => {
    const menu = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu })
    expect((await new StateService(dataRoot).loadAppState()).menu?.spellCheckDictionaries).toBeUndefined()

    await new StateService(dataRoot).saveAppState({
      selectedNoteId: null,
      menu: { ...menu, spellCheckDictionaries: ['de', 'it_IT', 'de'], highlightSpellCheckColor: 'rgba(1, 2, 3, 1)' },
    })
    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.spellCheckDictionaries).toEqual(['de', 'it_IT'])
    expect(loaded.menu?.highlightSpellCheckColor).toBe('rgba(1, 2, 3, 1)')
  })

  it('round-trips soundscape layer settings and named custom presets through real sanitization', async () => {
    // A factory soundscape with at least one field of every kind moved, the
    // space and the weather moved, and a channel soloed.
    const settings = cloneSettings(SOUNDSCAPE_FACTORY_PRESETS[5].settings)
    settings.channels = settings.channels.map((channel) => {
      switch (channel.kind) {
        case 'noise': return { ...channel, colour: 0.83, sweep: -0.4, solo: channel.id === 'noise-2' }
        case 'rain': return { ...channel, intensity: 0.31, surface: 0.27 }
        case 'thunder': return { ...channel, share: 0.25, contrast: -0.3 }
        case 'water': return { ...channel, enabled: true, bubbles: 0.77, turbulence: 0.12, sizeSpread: 0.2, rush: 0.3 }
        case 'fire': return { ...channel, pops: 0.66, sizzle: 0.3 }
        case 'chimes': return { ...channel, tubes: 7, pitchHz: 440 * (2 ** (-5 / 12)) }
        default: return channel
      }
    })
    settings.space = { size: 0.12, foliage: 0.93, brilliance: 0.44, amount: 0.21 }
    settings.weather = { gustiness: 0.71, paceSec: 33 }
    const soundscape = {
      enabled: true,
      masterVolume: 0.37,
      settings,
      factoryEdits: [],
      activePresetId: 'night-rain',
      presetOrder: ['night-rain'],
      customPresets: [{
        id: 'night-rain',
        name: 'Night rain',
        icon: 'fa-moon',
        settings: { ...settings, channels: settings.channels.map((channel) => ({ ...channel, solo: false })) },
      }],
    }
    await new StateService(dataRoot).saveAppState({
      selectedNoteId: null,
      menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '', soundscapes: soundscape },
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.soundscapes).toEqual(soundscape)
  })

  it('persists isDoubleSizeMode: false explicitly (not just "field present")', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '', isDoubleSizeMode: false },
    })

    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.menu?.isDoubleSizeMode).toBe(false)
  })

  it('reads a font setting saved under the removed xkcd key as Boogaloo, in both pickers', async () => {
    await new StateService(dataRoot).saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '',
        viewStyle: 'xkcd', uiFontStyle: 'xkcd',
      } as never,
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.viewStyle).toBe('boogaloo')
    expect(loaded.menu?.uiFontStyle).toBe('boogaloo')
  })

  it('persists double size mode\'s own font sizes across a save -> fresh-instance load', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '',
        editorFontSize: 18, viewFontSize: 17, uiFontScale: UI_FONT_SCALE_MAX,
        doubleSizeEditorFontSize: 11, doubleSizeViewFontSize: 12.5, doubleSizeUiFontScale: UI_FONT_SCALE_MIN,
      },
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.editorFontSize).toBe(18)
    expect(loaded.menu?.viewFontSize).toBe(17)
    expect(loaded.menu?.uiFontScale).toBe(UI_FONT_SCALE_MAX)
    expect(loaded.menu?.doubleSizeEditorFontSize).toBe(11)
    expect(loaded.menu?.doubleSizeViewFontSize).toBe(12.5)
    expect(loaded.menu?.doubleSizeUiFontScale).toBe(UI_FONT_SCALE_MIN)
  })

  it('keeps double size mode\'s font sizes absent for a save that never had them, so the app can seed them from the regular ones', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '', editorFontSize: 18 },
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.editorFontSize).toBe(18)
    expect(loaded.menu?.doubleSizeEditorFontSize).toBeUndefined()
    expect(loaded.menu?.doubleSizeViewFontSize).toBeUndefined()
    expect(loaded.menu?.doubleSizeUiFontScale).toBeUndefined()
  })

  it('guards the font sizes against damaged values: out of range is clamped, anything not a number falls back', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '',
        editorFontSize: 400,
        // An old discrete size key: no longer migrated, so it falls back like any bad value.
        viewFontSize: 'm' as unknown as number,
        doubleSizeEditorFontSize: 'l' as unknown as number,
        doubleSizeViewFontSize: -3,
      },
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.editorFontSize).toBe(24)
    expect(loaded.menu?.viewFontSize).toBe(16)
    // A damaged double-size value stays missing, so the app seeds it from the regular one.
    expect(loaded.menu?.doubleSizeEditorFontSize).toBeUndefined()
    expect(loaded.menu?.doubleSizeViewFontSize).toBe(6)
  })

  it('persists the wheel-spin and wheel-step sliders, including the 0 that means "off"', async () => {
    // sanitizeMenu is an allowlist, and a numeric field it never learned
    // about is dropped silently -- so a slider can be wired perfectly on the
    // renderer side and still come back at its default on every restart.
    // Zero is tested explicitly because it is a meaningful VALUE here (the
    // feature switched off), not an absent field, and the two are easy to
    // conflate in a sanitizer.
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        wheelSpinThresholdMs: 0,
        wheelSpinDampenDivisor: 0,
        wheelSpinCutoffMs: 350,
        wheelStepRows: 4,
        wheelStepLines: 2.7,
      },
    })

    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.menu?.wheelSpinThresholdMs).toBe(0)
    expect(loaded.menu?.wheelSpinDampenDivisor).toBe(0)
    expect(loaded.menu?.wheelSpinCutoffMs).toBe(350)
    // The two step sliders travel the same allowlist, and the render view's
    // is fractional -- a sanitizer that rounded or truncated would look
    // correct on the edit view's and quietly move the other one.
    expect(loaded.menu?.wheelStepRows).toBe(4)
    expect(loaded.menu?.wheelStepLines).toBe(2.7)
  })

  it('round-trips every other boolean menu toggle touched by the same persistMenuStateNow consolidation (App.tsx/CLAUDE.md)', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        isSidebarVisible: false,
        reviewGutterVisibleBySection: { sectionA: true },
        reviewFlagsVisibleBySection: { sectionA: false },
      },
    })

    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.menu?.isSidebarVisible).toBe(false)
    expect(loaded.menu?.reviewGutterVisibleBySection).toEqual({ sectionA: true })
    expect(loaded.menu?.reviewFlagsVisibleBySection).toEqual({ sectionA: false })
  })

  it('persists the slot overlay across a save -> fresh-instance load, and drops a malformed one', async () => {
    const writer = new StateService(dataRoot)
    const overlay = { kind: 'undocked' as const, sectionId: 'section-1', previousNoteId: 'note-2', noteId: 'note-3' }
    await writer.saveAppState({
      selectedNoteId: null,
      menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '', slotOverlay: overlay },
    })

    const reader = new StateService(dataRoot)
    expect((await reader.loadAppState()).menu?.slotOverlay).toEqual(overlay)

    // An undocked overlay without its note is not an undocked overlay --
    // keeping it would leave the renderer holding a return with nothing to
    // return from.
    const badWriter = new StateService(dataRoot)
    await badWriter.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        slotOverlay: { kind: 'undocked', sectionId: 'section-1', previousNoteId: null } as never,
      },
    })
    const badReader = new StateService(dataRoot)
    expect((await badReader.loadAppState()).menu?.slotOverlay).toBeUndefined()
  })

  it('persists a saved adventure across a save -> fresh-instance load, and drops a corrupt one', async () => {
    // Same allowlist hazard as every test above, with one extra edge: this
    // field is an object, so "present but structurally wrong" is a real
    // possibility a boolean never had. A corrupt save must come back as
    // absent -- the renderer already handles "no saved adventure" and would
    // otherwise be handed half a game to play.
    //
    // The save under test is a game PART WAY THROUGH, not a fresh one: the
    // director's stack is what makes "leave at any moment and come back to
    // the same screen" true, so a round trip that kept the numbers and lost
    // the stack would pass a weaker test while breaking the actual promise.
    const deps: DirectorDeps = {
      stages: STAGES,
      content: THOCKQUEST,
      rootStageId: ROOT_STAGE_ID,
    }
    const nowMs = 1_700_000_000_000
    const started = choose(enterEntryScreen(emptySave(4242), deps, nowMs), 'welcome:start', deps, nowMs).save
    const save = choose(started, 'origin:warrior', deps, nowMs).save
    expect(save.director.stack.length).toBeGreaterThan(0)

    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '', adventure: save },
    })

    const reader = new StateService(dataRoot)
    expect((await reader.loadAppState()).menu?.adventure).toEqual(save)

    const corruptWriter = new StateService(dataRoot)
    await corruptWriter.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        adventure: { ...save, version: 'not-a-version' } as unknown as typeof save,
      },
    })

    const corruptReader = new StateService(dataRoot)
    expect((await corruptReader.loadAppState()).menu?.adventure).toBeNull()

    // The overlay is a separate field from the save and is dropped just as
    // silently if sanitizeMenu never learns about it -- which would restart
    // the app with the game intact but nowhere on screen.
    const viewWriter = new StateService(dataRoot)
    await viewWriter.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        adventure: save,
        slotOverlay: { kind: 'adventure', sectionId: 'default', previousNoteId: 'note-1' },
      },
    })
    const viewReader = new StateService(dataRoot)
    expect((await viewReader.loadAppState()).menu?.slotOverlay)
      .toEqual({ kind: 'adventure', sectionId: 'default', previousNoteId: 'note-1' })
  })

  it('persists allowRemoteImages across a save -> fresh-instance load, and reads anything but true as off', async () => {
    const menu = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    const writer = new StateService(dataRoot)
    await writer.saveAppState({ selectedNoteId: null, menu: { ...menu, allowRemoteImages: true } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.allowRemoteImages).toBe(true)

    // The app is local-only unless the reader turned this on: absence, and
    // a damaged value, must both read back as off.
    await writer.saveAppState({ selectedNoteId: null, menu })
    expect((await new StateService(dataRoot).loadAppState()).menu?.allowRemoteImages).toBe(false)
    await writer.saveAppState({ selectedNoteId: null, menu: { ...menu, allowRemoteImages: 'yes' as unknown as boolean } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.allowRemoteImages).toBe(false)
  })

  it('persists the feature toggles across a save -> fresh-instance load', async () => {
    const base = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    const features = { spellCheck: true, customCursor: false, keySounds: false, colorGrading: false, visualizerGlaze: false }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, features } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.features).toEqual(features)
  })

  it('persists the keystroke sound presets and the flashing presets across a save -> fresh-instance load', async () => {
    const base = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    const channel = (on: boolean, volume: number, jitter: number, pitch = 0) => ({ on, volume, jitter, pitch })
    const channels = { pops: channel(false, 0.5, 0), pins: channel(true, 0.4, 0.1), creamy: channel(false, 0.5, 0), forge: channel(true, 0.8, 0.02, -35), bass: channel(true, 0.3, 0.05), treble: channel(false, 0.2, 0) }
    const keystrokeSound = { channels, volume: 0.7, variance: 0.1, pitch: -20, reverb: 0.3, room: 0.6, spatial: 40 }
    const keystrokeSoundPresets = {
      activeId: 'k1',
      custom: [{ id: 'k1', name: 'Mine', icon: 'fa-keyboard', settings: keystrokeSound }],
      factoryEdits: [{ id: FACTORY_KEYSTROKE_SOUNDS[2].id, name: 'Renamed', icon: null, settings: { ...keystrokeSound, channels: { ...channels, pops: channel(true, 0.9, 0.3) } } }],
    }
    const flashingPresets = { activeId: 'blink', custom: [], factoryEdits: [{ ...FACTORY_FLASH_SHAPES[5], settings: { ...FACTORY_FLASH_SHAPES[5].settings, cycleMs: 2500 } }] }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, keystrokeSoundPresets, flashingPresets, flashMatching: 5 } })
    const menu = (await new StateService(dataRoot).loadAppState()).menu
    expect(menu?.keystrokeSoundPresets).toEqual(keystrokeSoundPresets)
    expect(menu?.flashingPresets).toEqual(flashingPresets)
    expect(menu?.flashMatching).toBe(5)
  })

  it('persists the options panel\'s selected section, and reads anything else as Fonts', async () => {
    const base = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, optionsSection: 'tools' } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.optionsSection).toBe('tools')
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, optionsSection: 'nowhere' as unknown as 'tools' } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.optionsSection).toBe('fonts')
  })

  it('persists the Songs view, the Music Library set and each list view\'s section across a restart', async () => {
    const base = { selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({
      selectedNoteId: null,
      menu: { ...base, sidebarMode: 'songs', musicLibrarySlot: 3, sidebarSections: { notes: 'category', images: 'archive' } },
    })
    const menu = (await new StateService(dataRoot).loadAppState()).menu
    expect(menu?.sidebarMode).toBe('songs')
    expect(menu?.musicLibrarySlot).toBe(3)
    expect(menu?.sidebarSections).toEqual({ notes: 'category', images: 'archive' })
    await new StateService(dataRoot).saveAppState({
      selectedNoteId: null,
      menu: { ...base, sidebarMode: 'date', sidebarSections: { notes: 'songs', images: 7 } as unknown as { notes: 'date'; images: 'date' } },
    })
    expect((await new StateService(dataRoot).loadAppState()).menu?.sidebarSections).toEqual({ notes: 'date', images: 'date' })
  })

  it('persists how the set list groups songs, and reads anything else as by folder', async () => {
    const base = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, musicSetListGrouping: 'artist' } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.musicSetListGrouping).toBe('artist')
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, musicSetListGrouping: 'genre' as unknown as 'artist' } })
    expect((await new StateService(dataRoot).loadAppState()).menu?.musicSetListGrouping).toBe('folder')
  })

  it('reads an older save\'s separate flags into the feature toggles', async () => {
    const legacy = {
      sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '',
      spellCheckEnabled: true, customCursorEnabled: false, beat: { enabled: true }, flow: { enabled: true },
    }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: legacy as unknown as PersistedMenuState })
    expect((await new StateService(dataRoot).loadAppState()).menu?.features).toEqual({
      spellCheck: true, customCursor: false, keySounds: true, colorGrading: true, visualizerGlaze: true,
    })
    // The trail's old switch, on, becomes its Effect at full strength.
    expect((await new StateService(dataRoot).loadAppState()).menu?.typingTrail?.effectPercent).toBe(100)
  })

  it('carries Grid Beat\'s old switch, off, into its three effects at zero, keeping the rest', async () => {
    const base = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    const visualizer = DEFAULT_VISUALIZER
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, features: { visualizer: false }, visualizer } as unknown as PersistedMenuState })
    const off = (await new StateService(dataRoot).loadAppState()).menu?.visualizer
    for (const mode of ['light', 'dark'] as const) {
      expect([off?.grid[mode].edge.effect, off?.grid[mode].editorPane.effect, off?.grid[mode].readerPane.effect]).toEqual([0, 0, 0])
      expect(off?.grid[mode].edge.fallSec).toBe(visualizer.grid[mode].edge.fallSec)
    }
    expect(off?.edge).toEqual(visualizer.edge)
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: { ...base, features: { visualizer: true }, visualizer } as unknown as PersistedMenuState })
    expect((await new StateService(dataRoot).loadAppState()).menu?.visualizer?.grid).toEqual(visualizer.grid)
  })

  it('carries the typing trail\'s old switch into its Effect only while the record has none', async () => {
    const base = { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' }
    const off = { ...base, features: { typingTrail: false } } as unknown as PersistedMenuState
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: off })
    expect((await new StateService(dataRoot).loadAppState()).menu?.typingTrail?.effectPercent).toBe(0)
    const set = { ...base, features: { typingTrail: false }, typingTrail: { fadeMaxTime: 3, fadeShape: 0, gainPercent: 8, effectPercent: 40 } } as unknown as PersistedMenuState
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: set })
    expect((await new StateService(dataRoot).loadAppState()).menu?.typingTrail?.effectPercent).toBe(40)
  })

  it('reads a save from before the typing trail: the switch from `flow` (as the Effect), the fade kept, the rest of the flow record dropped', async () => {
    const legacy = {
      sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '',
      features: { spellCheck: false, customCursor: true, keySounds: true, visualizer: false, glaze: true, flow: true, caretBlink: true },
      flow: { fadeMaxTime: 5, fadeShape: -2, look: 0.3, reverb: 0.7, trail: 0.4, amp: 1, gainPercent: 5 },
    }
    await new StateService(dataRoot).saveAppState({ selectedNoteId: null, menu: legacy as unknown as PersistedMenuState })
    const menu = (await new StateService(dataRoot).loadAppState()).menu as unknown as Record<string, unknown>
    expect('typingTrail' in (menu.features as object)).toBe(false)
    expect('flow' in (menu.features as object)).toBe(false)
    expect(menu.typingTrail).toEqual({ fadeMaxTime: 5, fadeShape: -2, gainPercent: 8, effectPercent: 100 })
    expect('flow' in menu).toBe(false)
  })

  // The music player's sound-options row replaced the sidebar's volume/reverb
  // sliders, and its mute/bypass switches are FLAGS over retained levels
  // rather than zeroed levels -- which only works if the flags themselves
  // survive a restart. A flag missing from sanitizeMenu would be dropped
  // silently and the app would come back audible with the level intact,
  // exactly the failure mode this file exists for.
  it('persists the music sound-option flags across a save -> fresh-instance load', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        musicVolume: 0.42,
        musicReverbAmount: 0.6,
        musicReverbRoom: 0.75,
        musicReverbFoliage: 0.4,
        musicStereoWidth: 1.3,
        musicEqCurve: [{ hz: 20, db: 1, handle: 0 }, { hz: 300, db: -2, handle: 0.5 }, { hz: 20000, db: 0, handle: 0.2 }],
        musicSoundstages: { activeId: 's1', factory: 'wide', lastCustom: 's1', lastShaped: 's1', factoryEdits: [{ id: 'wide', name: 'Wider', icon: 'fa-wind', settings: { eq: [{ hz: 20, db: 0, handle: 0 }, { hz: 20000, db: 2, handle: 0 }], width: 1.1, reverb: 0.2, size: 0.4, room: 0.3 } }], custom: [{ id: 's1', name: 'Mine', icon: null, settings: { eq: [{ hz: 20, db: 0, handle: 0 }, { hz: 20000, db: 0, handle: 0 }], width: 0.9, reverb: 0.5, size: 0.6, room: 0.7 } }] },
        musicMuted: true,
        musicReverbBypassed: true,
        soundscapeChannel: false,
        soundkeeperTimer: { seconds: 3725, enabled: true, presets: [3725, 60] },
      },
    })

    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.menu?.musicMuted).toBe(true)
    expect(loaded.menu?.musicReverbBypassed).toBe(true)
    expect(loaded.menu?.soundscapeChannel).toBe(false)
    expect(loaded.menu?.soundkeeperTimer).toEqual({ seconds: 3725, enabled: true, presets: [60, 3725] })
    // The levels are retained, not destroyed, by the flags being on.
    expect(loaded.menu?.musicVolume).toBe(0.42)
    expect(loaded.menu?.musicReverbAmount).toBe(0.6)
    expect(loaded.menu?.musicReverbRoom).toBe(0.75)
    expect(loaded.menu?.musicReverbFoliage).toBe(0.4)
    expect(loaded.menu?.musicStereoWidth).toBe(1.3)
    expect(loaded.menu?.musicEqCurve).toEqual([{ hz: 20, db: 1, handle: 0 }, { hz: 300, db: -2, handle: 0.5 }, { hz: 20000, db: 0, handle: 0.2 }])
    expect(loaded.menu?.musicSoundstages?.factory).toBe('wide')
    expect(loaded.menu?.musicSoundstages?.activeId).toBe('s1')
    expect(loaded.menu?.musicSoundstages?.lastCustom).toBe('s1')
    expect(loaded.menu?.musicSoundstages?.factoryEdits[0]?.name).toBe('Wider')
    expect(loaded.menu?.musicSoundstages?.custom[0]?.settings.room).toBe(0.7)
  })

  it('persists active ids for user-created music sets', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        musicActiveSlots: [1, 6, 7, 0],
      },
    })

    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.menu?.musicActiveSlots).toEqual([1, 6, 7])
  })

  it('persists the play preset slots, empty slots and their numbers included', async () => {
    const settings = { activeSetIds: [1], filter: { query: '', enabled: false }, playMode: 'mix', stage: 'neutral', scene: 'sea', music: 70, ambience: 40, musicOn: true, sceneOn: false }
    const writer = new StateService(dataRoot)
    await writer.saveAppState({
      selectedNoteId: null,
      menu: {
        sidebarMode: 'date',
        selectedMonths: [],
        selectedYears: [],
        searchQuery: '',
        // Anything a preset does not hold is dropped on the way.
        soundkeeperPlayPresets: [null, { id: 'p2', settings: { ...settings, junk: 'x'.repeat(100) } }, null, { id: 'p4', settings }] as never,
      },
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.soundkeeperPlayPresets).toEqual([null, { id: 'p2', settings }, null, { id: 'p4', settings }, null, null])
  })

  it('clearAppState restores factory preferences while preserving user-created presets', async () => {
    const writer = new StateService(dataRoot)
    const savedSoundscape = {
      id: 'my-soundscape',
      name: 'My soundscape',
      icon: null,
      settings: cloneSettings(SOUNDSCAPE_FACTORY_PRESETS[0].settings),
    }
    await writer.saveAppState({
      selectedNoteId: 'note-123',
      menu: {
        sidebarMode: 'find',
        selectedMonths: [3],
        selectedYears: [2024],
        searchQuery: 'stale query',
        slotOverlay: { kind: 'guide', sectionId: 'section-1', previousNoteId: 'note-2' },
        editorStyle: 'vt323',
        viewStyle: 'narrow',
        editorFontSize: 24,
        viewFontSize: 25,
        uiFontStyle: 'vt323',
        uiFontScale: 1.4,
        renderScrollTotalTimeSec: 3,
        keystrokeSoundPresets: {
          ...DEFAULT_KEYSTROKE_SOUND_PREFERENCES,
          activeId: 'my-keystrokes',
          custom: [{ id: 'my-keystrokes', name: 'Mine', icon: null, settings: FACTORY_KEYSTROKE_SOUNDS[0].settings }],
        },
        musicSoundstages: {
          ...DEFAULT_SOUNDSTAGE_PREFERENCES,
          factory: 'wide',
          activeId: 'wide',
          factoryEdits: [{ id: 'wide', name: 'Wider', icon: null, settings: NEUTRAL_SOUNDSTAGE }],
          custom: [{ id: 'my-stage', name: 'Mine', icon: null, settings: NEUTRAL_SOUNDSTAGE }],
        },
        soundscapes: {
          ...DEFAULT_SOUNDSCAPE_PREFERENCES,
          enabled: true,
          customPresets: [savedSoundscape],
        },
        flashMatching: 0,
        flashingPresets: {
          ...DEFAULT_FLASH_SHAPE_PREFERENCES,
          custom: [{ id: 'my-flash', name: 'Mine', icon: null, settings: FACTORY_FLASH_SHAPES[0].settings }],
        },
      },
    })

    await writer.clearAppState()

    const reader = new StateService(dataRoot)
    const loaded = await reader.loadAppState()
    expect(loaded.selectedNoteId).toBeNull()
    expect(loaded.menu?.sidebarMode).toBe('date')
    expect(loaded.menu?.searchQuery).toBe('')
    expect(loaded.menu?.slotOverlay).toBeUndefined()
    expect(loaded.menu?.editorStyle).toBe('syne')
    expect(loaded.menu?.viewStyle).toBe('modern')
    expect(loaded.menu?.editorFontSize).toBe(16)
    expect(loaded.menu?.viewFontSize).toBe(16)
    expect(loaded.menu?.uiFontStyle).not.toBe('vt323')
    expect(loaded.menu?.renderScrollTotalTimeSec).toBeUndefined()
    expect(loaded.menu?.soundscapes?.enabled).toBe(false)
    expect(loaded.menu?.soundscapes?.customPresets.map((preset) => preset.id)).toEqual(['my-soundscape'])
    expect(loaded.menu?.musicSoundstages?.factory).toBe('neutral')
    expect(loaded.menu?.musicSoundstages?.custom.map((stage) => stage.id)).toEqual(['my-stage'])
    expect(loaded.menu?.musicSoundstages?.activeId).toBe('neutral')
    expect(loaded.menu?.musicSoundstages?.factoryEdits).toEqual([])
    expect(loaded.menu?.keystrokeSoundPresets?.custom.map((preset) => preset.id)).toEqual(['my-keystrokes'])
    expect(loaded.menu?.keystrokeSoundPresets?.activeId).toBe(DEFAULT_KEYSTROKE_SOUND_PREFERENCES.activeId)
    expect(loaded.menu?.flashMatching).toBe(FLASH_MATCHING_DEFAULT)
    expect(loaded.menu?.flashingPresets?.custom.map((preset) => preset.id)).toEqual(['my-flash'])
  })

  it('clearAppState preserves saved presets from the live menu snapshot', async () => {
    const writer = new StateService(dataRoot)
    await writer.clearAppState({
      sidebarMode: 'date',
      selectedMonths: [],
      selectedYears: [],
      searchQuery: '',
      soundscapes: {
        ...DEFAULT_SOUNDSCAPE_PREFERENCES,
        customPresets: [{
          id: 'unsaved-to-disk',
          name: 'Current session preset',
          icon: null,
          settings: cloneSettings(SOUNDSCAPE_FACTORY_PRESETS[0].settings),
        }],
      },
      soundkeeperPlayPresets: [null, { id: 'kept', settings: { activeSetIds: [1], filter: { query: '', enabled: false }, playMode: 'mix', stage: 'neutral', scene: 'sea', music: 70, ambience: 40, musicOn: true, sceneOn: true } }],
    })

    const loaded = await new StateService(dataRoot).loadAppState()
    expect(loaded.menu?.soundscapes?.enabled).toBe(false)
    expect(loaded.menu?.soundscapes?.customPresets.map((preset) => preset.id)).toEqual(['unsaved-to-disk'])
    expect(loaded.menu?.soundkeeperPlayPresets?.map((slot) => slot?.id ?? null)).toEqual([null, 'kept', null, null, null, null])
  })
})

describe('StateService concurrent writes', () => {
  let dataRoot: string

  beforeEach(() => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-state-race-'))
  })

  afterEach(() => {
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('leaves the last of many overlapping saves on disk, readable by a fresh instance', async () => {
    const writer = new StateService(dataRoot)
    // Payloads of very different lengths: an interleaved write would leave a
    // long one's tail behind a short one and the file would not parse.
    const saves = Array.from({ length: 40 }, (_, i) =>
      writer.saveAppState({
        selectedNoteId: i % 2 === 0 ? 'x'.repeat(5000 + i) : `note-${i}`,
        menu: { sidebarMode: 'date', selectedMonths: [], selectedYears: [], searchQuery: '' },
      }),
    )
    await Promise.all(saves)

    const restored = await new StateService(dataRoot).loadAppState()
    expect(restored.selectedNoteId).toBe('note-39')
    // Each write lands through a temp file renamed over the target.
    expect(readdirSync(dataRoot).filter((name) => name.includes('tmp'))).toEqual([])
  })

  const file = () => path.join(dataRoot, 'app-state.json')
  const stateOf = (selectedNoteId: string) => ({ selectedNoteId, menu: { sidebarMode: 'date' as const, selectedMonths: [], selectedYears: [], searchQuery: '' } })

  it('writes the file only for a state other than the one it holds', async () => {
    const writer = new StateService(dataRoot)
    await writer.saveAppState(stateOf('a'))
    // A write puts a new file in the old one's place.
    const written = statSync(file()).ino
    await writer.saveAppState(stateOf('a'))
    expect(statSync(file()).ino).toBe(written)

    // Another launch knows what the file holds from having read it.
    const next = new StateService(dataRoot)
    await next.saveAppState(await next.loadAppState())
    expect(statSync(file()).ino).toBe(written)

    await Promise.all([next.saveAppState(stateOf('b')), next.saveAppState(stateOf('a')), next.saveAppState(stateOf('a'))])
    expect((await new StateService(dataRoot).loadAppState()).selectedNoteId).toBe('a')
  })

  it('writes a state again whose write failed', async () => {
    const root = path.join(dataRoot, 'root')
    writeFileSync(root, 'a file where the folder is to be')
    const writer = new StateService(root)
    await expect(writer.saveAppState(stateOf('a'))).rejects.toThrow()
    rmSync(root)
    await writer.saveAppState(stateOf('a'))
    expect((await new StateService(root).loadAppState()).selectedNoteId).toBe('a')
  })
})
