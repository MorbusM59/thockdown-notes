// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { sanitizePoolTags } from '@thockdown/visualizer/shared/songTags';
import { sanitizeLibraryChoice } from '@thockdown/visualizer/shared/poolSources';
import { writeFileDurably } from './durableWrite';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  AppState,
  PersistedMenuState,
  PersistedSidebarViewState,
  PersistedViewportState,
  SidebarMode,
  WindowState,
} from '../src/shared/appState';
import { sanitizeGameSave } from '@thockdown/adventure/save';
import { VIEW_LETTER_SPACING_MAX_EM, VIEW_LETTER_SPACING_MIN_EM, roundViewLetterSpacingEm } from '../src/editor/EditorTypography';
import { sanitizeTimer } from '@thockdown/visualizer/schedule/timer';
import { slotsOf } from '@thockdown/visualizer/soundkeeper/playPresetSlots';
import { isPlaylistSlot, sanitizePoolFilter } from '@thockdown/visualizer/shared/audioPlayer';
import { sanitizePlayMode, sanitizePlayOrder } from '@thockdown/visualizer/shared/musicPool';
import { sanitizeEqCurve } from '@thockdown/visualizer/shared/musicEqCurve';
import { sanitizeSoundstagePreferences } from '@thockdown/visualizer/shared/soundstages';
import { sanitizeKeystrokeSoundPreferences } from '../src/shared/keystrokeSounds';
import { resetMenuWithPreservedPresets } from '../src/shared/appStateReset';
import { DEFAULT_TYPING_TRAIL_SETTINGS, sanitizeTypingTrailSettings } from '../src/shared/typingTrailSettings';
import { sanitizeVisualizerFont } from '@thockdown/visualizer/shared/visualizerFont';
import { sanitizeVisualizer, withGridBeatOff } from '@thockdown/look/visualizer';
import { sanitizeVisualizerPresetPreferences } from '@thockdown/visualizer/shared/visualizerPresets';
import { sanitizeSpeedReadingSettings } from '../src/speedReading/speedReadingSettings';
import { DEFAULT_BEAT_SETTINGS, sanitizeBeatSettings } from '@thockdown/visualizer/shared/beatSettings';
import { DEFAULT_TOOLTIP_SETTINGS, sanitizeTooltipSettings } from '../src/shared/tooltipSettings';
import { FLASH_MATCHING_DEFAULT, sanitizeFlashMatching, sanitizeFlashShapePreferences } from '@thockdown/visualizer/shared/flashing';
import { DEFAULT_FEATURE_TOGGLES, legacyGridBeatSwitch, legacyTypingTrailSwitch, sanitizeFeatureToggles } from '../src/shared/features';
import { sanitizeSpellCheckDictionaries } from '../src/shared/spellCheck';
import { DEFAULT_GLAZE_SETTINGS, sanitizeGlazeSettings } from '@thockdown/look/glaze';
import { DEFAULT_OPTIONS_SECTION, sanitizeOptionsSection } from '../src/shared/optionsSections';
import { DEFAULT_MUSIC_SET_LIST_GROUPING, sanitizeMusicSetListGrouping } from '@thockdown/visualizer/shared/musicSetList';
import { sanitizeSidebarSections } from '../src/shared/sidebarSections';
import { sanitizeBoxBevel } from '@thockdown/look/boxBevel';
import { DEFAULT_TEXTURE_MATERIALS, TEXTURE_SURFACES, type TextureColorHsva, type TextureMaterialSettings, type TextureMaterialsBySurface, type TextureSurfaceKey } from '@thockdown/look/textureTypes';
import { sanitizeSoundscapePreferences, soundscapePresets } from '@thockdown/soundscape/soundscape';
import { sanitizeSchedule } from '@thockdown/visualizer/schedule/schedule';
import { DEFAULT_UI_FONT_KEY, DEFAULT_UI_FONT_SCALE, UI_FONT_OPTIONS, UI_FONT_SCALE_MIN, UI_FONT_SCALE_MAX, roundUiFontScale, type UiFontKey } from '@thockdown/look/uiTypography';

const APP_STATE_FILE = 'app-state.json';
const WINDOW_STATE_FILE = 'window-state.json';

const DEFAULT_APP_STATE: AppState = {
  selectedNoteId: null,
  viewport: undefined,
  menu: {
    sidebarMode: 'date',
    selectedMonths: [],
    selectedYears: [],
    searchQuery: '',
    optionsSearchQuery: '',
    optionsSection: DEFAULT_OPTIONS_SECTION,
    musicSetListGrouping: DEFAULT_MUSIC_SET_LIST_GROUPING,
    isPreviewMode: false,
    viewStyle: 'modern',
    viewFontSize: 16,
    viewSpacing: 1.6,
    viewLetterSpacingEm: 0,
    editorStyle: 'syne',
    editorFontSize: 16,
    editorSpacing: 1.6,
    editorGlyphPaddingPx: 1,
    uiFontStyle: DEFAULT_UI_FONT_KEY,
    uiFontScale: DEFAULT_UI_FONT_SCALE,
    borderRadiusRegularPx: 6,
    highlightGridOutlineColor: '#00000022',
    textureEnabled: false,
    glaze: DEFAULT_GLAZE_SETTINGS,
    uiMode: 'light',
    textureActiveSurface: 'appGrid',
    textureMaterials: DEFAULT_TEXTURE_MATERIALS,
    scrollEaseMultiplier: 1.5,
    scrollDistanceTimeInfluence: 0.1,
    scrollBaseDistanceRows: 20,
    scrollMaxDurationMultiplier: 4,
    sidebarViewState: {
      date: { page: 1, scrollTop: 0 },
      category: { scrollTop: 0, unfoldedPrimary: [], unfoldedSecondary: [] },
      archive: { scrollTop: 0, unfoldedPrimary: [], unfoldedSecondary: [] },
      trash: { page: 1, scrollTop: 0 },
      external: { page: 1, scrollTop: 0 },
      find: { scrollTop: 0 },
    },
    features: DEFAULT_FEATURE_TOGGLES,
    typingTrail: DEFAULT_TYPING_TRAIL_SETTINGS,
    beat: DEFAULT_BEAT_SETTINGS,
    flashMatching: FLASH_MATCHING_DEFAULT,
    tooltips: DEFAULT_TOOLTIP_SETTINGS,
  },
};

const DEFAULT_WINDOW_STATE: WindowState = {
  width: 1200,
  height: 900,
  isMaximized: false,
};

function sanitizeViewport(input: Partial<PersistedViewportState> | undefined): PersistedViewportState | undefined {
  if (!input) return undefined;

  // Older saved states used a pixel-based shape (topBoundaryPx/
  // bottomBoundaryPx/scrollTopPx). That shape is intentionally not migrated
  // — treat it as absent so callers fall back to the 0/0/0 default, same as
  // a fresh install. Only persist/restore the new line-count shape.
  const { topBoundaryLines, bottomBoundaryLines, scrollTopLines } = input as Partial<PersistedViewportState>;
  if (
    typeof topBoundaryLines !== 'number'
    && typeof bottomBoundaryLines !== 'number'
    && typeof scrollTopLines !== 'number'
  ) {
    return undefined;
  }

  return {
    topBoundaryLines: typeof topBoundaryLines === 'number' ? Math.max(0, Math.round(topBoundaryLines)) : 0,
    bottomBoundaryLines: typeof bottomBoundaryLines === 'number' ? Math.max(0, Math.round(bottomBoundaryLines)) : 0,
    scrollTopLines: typeof scrollTopLines === 'number' ? Math.max(0, Math.round(scrollTopLines)) : 0,
  };
}

function sanitizeSidebarMode(input: unknown): SidebarMode {
  if (input === 'date' || input === 'category' || input === 'archive' || input === 'trash' || input === 'external' || input === 'dashboard' || input === 'schedules' || input === 'soundstages' || input === 'visualizer' || input === 'layouts' || input === 'keystrokeSounds' || input === 'songs' || input === 'soundscapes' || input === 'find') {
    return input;
  }
  return 'date';
}

const VALID_EDITOR_STYLES = [
  'syne',
  'redhat',
  'vt323',
  'victormono',
  'bytesized',
  'iosevkacharon',
  'kodemono',
  'xanhmono',
  'lekton',
  'novamono',
  'sharetech',
  'courierprime',
] as const;

function sanitizeEditorStyle(input: unknown): (typeof VALID_EDITOR_STYLES)[number] {
  if ((VALID_EDITOR_STYLES as readonly unknown[]).includes(input)) {
    return input as (typeof VALID_EDITOR_STYLES)[number];
  }
  return DEFAULT_APP_STATE.menu!.editorStyle ?? 'syne';
}

const VALID_UI_FONT_KEYS = [DEFAULT_UI_FONT_KEY, ...UI_FONT_OPTIONS.map((option) => option.key)] as const;

// The xkcd font was removed (its licence forbids commercial use) and
// Boogaloo took its place in both pickers; a setting saved under the old key
// keeps the same slot rather than falling back to the default.
function renamedFontKey(input: unknown): unknown {
  return input === 'xkcd' ? 'boogaloo' : input;
}

function sanitizeUiFontStyle(raw: unknown): UiFontKey {
  const input = renamedFontKey(raw);
  if ((VALID_UI_FONT_KEYS as readonly unknown[]).includes(input)) {
    return input as UiFontKey;
  }
  return DEFAULT_APP_STATE.menu!.uiFontStyle ?? DEFAULT_UI_FONT_KEY;
}

function sanitizeUiFontScale(input: unknown): number {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.max(UI_FONT_SCALE_MIN, Math.min(UI_FONT_SCALE_MAX, roundUiFontScale(input)));
  }
  return DEFAULT_APP_STATE.menu!.uiFontScale ?? DEFAULT_UI_FONT_SCALE;
}

function sanitizeUiMode(input: unknown): 'light' | 'dark' {
  if (input === 'light' || input === 'dark') {
    return input;
  }
  return DEFAULT_APP_STATE.menu!.uiMode ?? 'light';
}

const VALID_VIEW_STYLES = [
  'modern',
  'narrow',
  'cute',
  'boogaloo',
  'print',
  'calibrilight',
  'opensans',
  'notoserif',
  'neuton',
  'faunaone',
  'fredericka',
  'bubblerone',
] as const;

function sanitizeViewStyle(raw: unknown): (typeof VALID_VIEW_STYLES)[number] {
  const input = renamedFontKey(raw);
  if ((VALID_VIEW_STYLES as readonly unknown[]).includes(input)) {
    return input as (typeof VALID_VIEW_STYLES)[number];
  }
  return DEFAULT_APP_STATE.menu!.viewStyle ?? 'modern';
}

const EDITOR_FONT_SIZE_MIN_PX = 6;
const EDITOR_FONT_SIZE_MAX_PX = 24;
const EDITOR_LINE_HEIGHT_MULTIPLIER_MIN = 0.8;
const EDITOR_LINE_HEIGHT_MULTIPLIER_MAX = 3;

// The safeguard against a damaged or hand-edited settings file: only a finite
// number is accepted, rounded to the slider's half-pixel step and kept inside
// its range; anything else -- a string, a NaN, null -- is the default. The old
// discrete size keys ('s', 'm', ...) are no longer migrated.
function sanitizeFontSizePx(input: unknown): number {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.max(EDITOR_FONT_SIZE_MIN_PX, Math.min(EDITOR_FONT_SIZE_MAX_PX, Math.round(input * 2) / 2));
  }
  return DEFAULT_APP_STATE.menu!.editorFontSize ?? 16;
}

// For fields whose default only the renderer knows (double size mode's own
// font sizes, App.tsx's DEFAULT_FONT_SIZES_BY_MODE): a missing or damaged
// value stays MISSING rather than becoming the regular mode's default, so the
// renderer applies the double size default.
function sanitizeOptionalFontSizePx(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isFinite(input) ? sanitizeFontSizePx(input) : undefined;
}

function sanitizeOptionalUiFontScale(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isFinite(input) ? sanitizeUiFontScale(input) : undefined;
}

// Same safeguard as sanitizeFontSizePx: a finite number, rounded to the
// slider's step and kept inside its range, or the default. The old discrete
// spacing keys ('tight', 'cozy', ...) are no longer migrated.
function sanitizeLineHeightMultiplier(input: unknown): number {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.max(EDITOR_LINE_HEIGHT_MULTIPLIER_MIN, Math.min(EDITOR_LINE_HEIGHT_MULTIPLIER_MAX, Math.round(input * 20) / 20));
  }
  return DEFAULT_APP_STATE.menu!.editorSpacing ?? 1.6;
}

function sanitizeViewLetterSpacingEm(input: unknown): number {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.max(VIEW_LETTER_SPACING_MIN_EM, Math.min(VIEW_LETTER_SPACING_MAX_EM, roundViewLetterSpacingEm(input)));
  }
  return DEFAULT_APP_STATE.menu!.viewLetterSpacingEm ?? 0;
}

function sanitizeRatio(input: unknown, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) {
    return fallback;
  }

  return Math.max(0, Math.min(1, input));
}

function sanitizePositive(input: unknown, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input <= 0) {
    return fallback;
  }
  return input;
}

function sanitizeIntegerInRange(input: unknown, min: number, max: number, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) {
    return fallback;
  }

  const rounded = Math.round(input);
  return Math.max(min, Math.min(max, rounded));
}

// Editor glyph padding steps in 0.5px increments (0.5 widens the box by 1px
// total -- 0.5px added to each side of the glyph).
function sanitizeHalfStepInRange(input: unknown, min: number, max: number, fallback: number): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) {
    return fallback;
  }

  const clamped = Math.max(min, Math.min(max, input));
  return Math.round(clamped * 2) / 2;
}

function sanitizeTextureSurface(input: unknown): TextureSurfaceKey {
  if (input === 'appGrid' || input === 'sidebarContent' || input === 'editorEditText' || input === 'editorRenderText') {
    return input;
  }
  if (input === 'editorStage') {
    return 'editorEditText';
  }
  return DEFAULT_APP_STATE.menu!.textureActiveSurface ?? 'appGrid';
}

function sanitizeTextureColor(input: unknown, fallback: TextureColorHsva): TextureColorHsva {
  const source = (input && typeof input === 'object') ? input as Partial<TextureColorHsva> : {};
  return {
    h: sanitizeIntegerInRange(source.h, 0, 360, fallback.h),
    s: sanitizeRatio(source.s, fallback.s),
    v: sanitizeRatio(source.v, fallback.v),
    a: sanitizeRatio(source.a, fallback.a),
  };
}

function sanitizeTextureMaterial(input: unknown, fallback: TextureMaterialSettings): TextureMaterialSettings {
  const source = (input && typeof input === 'object') ? input as Partial<TextureMaterialSettings> : {};
  return {
    seed: sanitizeIntegerInRange(source.seed, 0, 0x7fffffff, fallback.seed),
    textureStrength: sanitizeRatio(source.textureStrength, fallback.textureStrength),
    granularity: sanitizeIntegerInRange(source.granularity, 1, 20, fallback.granularity),
    vSteps: sanitizeIntegerInRange(source.vSteps, 1, 20, fallback.vSteps),
    color: sanitizeTextureColor(source.color, fallback.color),
  };
}

function sanitizeTextureMaterials(input: unknown): TextureMaterialsBySurface {
  const source = (input && typeof input === 'object') ? input as Partial<TextureMaterialsBySurface> : {};
  const legacySource = (input && typeof input === 'object') ? input as Record<string, unknown> : {};
  const legacyEditorStage = legacySource.editorStage;
  const next = { ...DEFAULT_TEXTURE_MATERIALS } as TextureMaterialsBySurface;
  for (const surface of TEXTURE_SURFACES) {
    if ((surface === 'editorEditText' || surface === 'editorRenderText') && source[surface] === undefined && legacyEditorStage !== undefined) {
      next[surface] = sanitizeTextureMaterial(legacyEditorStage, DEFAULT_TEXTURE_MATERIALS[surface]);
      continue;
    }

    next[surface] = sanitizeTextureMaterial(source[surface], DEFAULT_TEXTURE_MATERIALS[surface]);
  }
  return next;
}

function sanitizeUnfoldedList(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return Array.from(
    new Set(input.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)),
  );
}

function sanitizeSidebarViewStateEntry(input: PersistedSidebarViewState | undefined): PersistedSidebarViewState {
  return {
    scrollTop: typeof input?.scrollTop === 'number' && Number.isFinite(input.scrollTop)
      ? Math.max(0, Math.round(input.scrollTop))
      : 0,
    page: typeof input?.page === 'number' && Number.isFinite(input.page)
      ? Math.max(1, Math.round(input.page))
      : 1,
    unfoldedPrimary: sanitizeUnfoldedList(input?.unfoldedPrimary),
    unfoldedSecondary: sanitizeUnfoldedList(input?.unfoldedSecondary),
  };
}

function sanitizeSidebarViewState(
  input: Partial<Record<SidebarMode, PersistedSidebarViewState>> | undefined,
): Partial<Record<SidebarMode, PersistedSidebarViewState>> {
  return {
    date: sanitizeSidebarViewStateEntry(input?.date),
    category: sanitizeSidebarViewStateEntry(input?.category),
    archive: sanitizeSidebarViewStateEntry(input?.archive),
    trash: sanitizeSidebarViewStateEntry(input?.trash),
    external: sanitizeSidebarViewStateEntry(input?.external),
    songs: sanitizeSidebarViewStateEntry(input?.songs),
    soundscapes: sanitizeSidebarViewStateEntry(input?.soundscapes),
    find: sanitizeSidebarViewStateEntry(input?.find),
  };
}

// Type-preserving passthrough for optional numeric/string fields whose
// range clamping already happens where they're consumed in the renderer
// (see the `?? default` / clamp() calls around each appState.menu.* read in
// App.tsx) -- sanitizeMenu's job here is just making sure corrupt/foreign
// data in the JSON file can't leak through as the wrong type, not
// re-deriving each field's valid range.
function sanitizeOptionalNumber(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isFinite(input) ? input : undefined;
}

function sanitizeOptionalString(input: unknown): string | undefined {
  return typeof input === 'string' ? input : undefined;
}

function sanitizeOptionalBoolean(input: unknown): boolean | undefined {
  return typeof input === 'boolean' ? input : undefined;
}

const VALID_DARK_MODE_KEYS = ['none', 'mono', 'red', 'dusk', 'neon', 'matrix'] as const;

function sanitizeDarkMode(input: unknown): (typeof VALID_DARK_MODE_KEYS)[number] | undefined {
  return (VALID_DARK_MODE_KEYS as readonly unknown[]).includes(input) ? input as (typeof VALID_DARK_MODE_KEYS)[number] : undefined;
}

function sanitizeChapterBarMode(input: unknown): 'tags' | 'tabs' | undefined {
  return input === 'tags' || input === 'tabs' ? input : undefined;
}

function sanitizeMusicActiveSlots(input: unknown): number[] | undefined {
  // Set ids are positive integers and may be user-created; App filters this
  // list against the five sets currently above the quick-access divider.
  return Array.isArray(input)
    ? input.filter((value): value is number => isPlaylistSlot(value))
    : undefined;
}

function sanitizeReviewGutterVisibleBySection(input: unknown): Record<string, boolean> {
  if (!input || typeof input !== 'object') return {};
  const result: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key.length > 0) result[key] = Boolean(value);
  }
  return result;
}

/** Per-slot empty-scene steps: whole numbers only, anything else dropped. */
function sanitizeEmptySceneStepBySection(input: unknown): Record<string, number> {
  if (!input || typeof input !== 'object') return {};
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key.length > 0 && Number.isSafeInteger(value)) result[key] = value as number;
  }
  return result;
}

/**
 * The one slot-overlay record (src/shared/slotOverlay.ts). Structural only:
 * whether the section it names still exists, or still shows what the record
 * claims, is not this side's business -- the renderer derives what is on
 * screen from the slot itself, so a record that survives here and turns out
 * to be stale is inert rather than wrong.
 */
function sanitizeSlotOverlay(input: unknown): PersistedMenuState['slotOverlay'] {
  if (!input || typeof input !== 'object') return undefined;
  const candidate = input as Partial<{ kind: unknown; sectionId: unknown; previousNoteId: unknown; noteId: unknown; imageId: unknown }>;
  if (candidate.kind !== 'guide' && candidate.kind !== 'adventure' && candidate.kind !== 'undocked' && candidate.kind !== 'image') return undefined;
  if (typeof candidate.sectionId !== 'string' || candidate.sectionId.length === 0) return undefined;
  // An undocked overlay without its note is not an undocked overlay.
  if (candidate.kind === 'undocked' && (typeof candidate.noteId !== 'string' || candidate.noteId.length === 0)) {
    return undefined;
  }
  // Nor an image overlay without its image.
  if (candidate.kind === 'image' && (typeof candidate.imageId !== 'string' || candidate.imageId.length === 0)) return undefined;
  return {
    kind: candidate.kind,
    sectionId: candidate.sectionId,
    previousNoteId: typeof candidate.previousNoteId === 'string' ? candidate.previousNoteId : null,
    ...(typeof candidate.noteId === 'string' ? { noteId: candidate.noteId } : {}),
    ...(typeof candidate.imageId === 'string' ? { imageId: candidate.imageId } : {}),
  };
}

function sanitizeMenu(input: Partial<PersistedMenuState> | undefined): PersistedMenuState {
  const selectedMonths = Array.isArray(input?.selectedMonths)
    ? input.selectedMonths.filter((value): value is number => Number.isInteger(value) && value >= 1 && value <= 12)
    : [];

  const selectedYears = Array.isArray(input?.selectedYears)
    ? input.selectedYears.filter((value): value is number | 'older' => value === 'older' || Number.isInteger(value))
    : [];

  return {
    sidebarMode: sanitizeSidebarMode(input?.sidebarMode),
    selectedMonths,
    selectedYears,
    searchQuery: typeof input?.searchQuery === 'string' ? input.searchQuery : '',
    optionsSearchQuery: typeof input?.optionsSearchQuery === 'string' ? input.optionsSearchQuery : '',
    optionsSection: sanitizeOptionsSection(input?.optionsSection),
    musicSetListGrouping: sanitizeMusicSetListGrouping(input?.musicSetListGrouping),
    musicLibrarySlot: sanitizeOptionalNumber(input?.musicLibrarySlot),
    sidebarSections: sanitizeSidebarSections(input?.sidebarSections),
    documentFindCaseSensitive: Boolean(input?.documentFindCaseSensitive),
    documentFindWholeWord: Boolean(input?.documentFindWholeWord),
    isPreviewMode: Boolean(input?.isPreviewMode),
    viewStyle: sanitizeViewStyle(input?.viewStyle),
    viewFontSize: sanitizeFontSizePx(input?.viewFontSize),
    viewSpacing: sanitizeLineHeightMultiplier(input?.viewSpacing),
    viewLetterSpacingEm: sanitizeViewLetterSpacingEm(input?.viewLetterSpacingEm),
    editorStyle: sanitizeEditorStyle(input?.editorStyle),
    editorFontSize: sanitizeFontSizePx(input?.editorFontSize),
    editorSpacing: sanitizeLineHeightMultiplier(input?.editorSpacing),
    editorGlyphPaddingPx: sanitizeHalfStepInRange(
      input?.editorGlyphPaddingPx,
      0,
      4,
      DEFAULT_APP_STATE.menu!.editorGlyphPaddingPx ?? 1,
    ),
    uiFontStyle: sanitizeUiFontStyle(input?.uiFontStyle),
    uiFontScale: sanitizeUiFontScale(input?.uiFontScale),
    // Double size mode's own font sizes -- missing or damaged stays missing,
    // see sanitizeOptionalFontSizePx.
    doubleSizeEditorFontSize: sanitizeOptionalFontSizePx(input?.doubleSizeEditorFontSize),
    doubleSizeViewFontSize: sanitizeOptionalFontSizePx(input?.doubleSizeViewFontSize),
    doubleSizeUiFontScale: sanitizeOptionalUiFontScale(input?.doubleSizeUiFontScale),
    borderRadiusRegularPx: sanitizeIntegerInRange(
      input?.borderRadiusRegularPx,
      0,
      20,
      DEFAULT_APP_STATE.menu!.borderRadiusRegularPx ?? 6,
    ),
    spacingRegularPx: sanitizeOptionalNumber(input?.spacingRegularPx),
    borderAlphaPercent: sanitizeOptionalNumber(input?.borderAlphaPercent),
    boxShadowAlphaPercent: sanitizeOptionalNumber(input?.boxShadowAlphaPercent),
    darkMode: sanitizeDarkMode(input?.darkMode),
    filterInvert: sanitizeOptionalNumber(input?.filterInvert),
    filterSepia: sanitizeOptionalNumber(input?.filterSepia),
    filterHueRotate: sanitizeOptionalNumber(input?.filterHueRotate),
    filterBrightness: sanitizeOptionalNumber(input?.filterBrightness),
    filterContrast: sanitizeOptionalNumber(input?.filterContrast),
    filterSaturate: sanitizeOptionalNumber(input?.filterSaturate),
    filterColorize: sanitizeOptionalNumber(input?.filterColorize),
    filterColorizeHue: sanitizeOptionalNumber(input?.filterColorizeHue),
    renderScrollDynamic: sanitizeOptionalNumber(input?.renderScrollDynamic),
    renderScrollResponsiveness: sanitizeOptionalNumber(input?.renderScrollResponsiveness),
    renderScrollTotalTimeSec: sanitizeOptionalNumber(input?.renderScrollTotalTimeSec),
    renderScrollMaxSpeedPxPerSec: sanitizeOptionalNumber(input?.renderScrollMaxSpeedPxPerSec),
    renderScrollSkew: sanitizeOptionalNumber(input?.renderScrollSkew),
    wheelSpinThresholdMs: sanitizeOptionalNumber(input?.wheelSpinThresholdMs),
    wheelSpinDampenDivisor: sanitizeOptionalNumber(input?.wheelSpinDampenDivisor),
    wheelSpinCutoffMs: sanitizeOptionalNumber(input?.wheelSpinCutoffMs),
    wheelStepRows: sanitizeOptionalNumber(input?.wheelStepRows),
    wheelStepLines: sanitizeOptionalNumber(input?.wheelStepLines),
    // Legacy pre-curve-model keys -- kept as passthrough (not written by any
    // current save, but still read as a migration fallback for saves from
    // before renderScrollDynamic/Responsiveness existed; see App.tsx).
    renderScrollEaseMultiplier: sanitizeOptionalNumber(input?.renderScrollEaseMultiplier),
    renderScrollDistanceTimeInfluence: sanitizeOptionalNumber(input?.renderScrollDistanceTimeInfluence),
    highlightCaretColor: sanitizeOptionalString(input?.highlightCaretColor),
    highlightSearchColor: sanitizeOptionalString(input?.highlightSearchColor),
    highlightSelectionColor: sanitizeOptionalString(input?.highlightSelectionColor),
    highlightSelectionEditColor: sanitizeOptionalString(input?.highlightSelectionEditColor),
    highlightSelectionRenderColor: sanitizeOptionalString(input?.highlightSelectionRenderColor),
    highlightTextBaseColor: sanitizeOptionalString(input?.highlightTextBaseColor),
    highlightTextEmbossColor: sanitizeOptionalString(input?.highlightTextEmbossColor),
    highlightTextEmbossEditColor: sanitizeOptionalString(input?.highlightTextEmbossEditColor),
    highlightTextEmbossRenderColor: sanitizeOptionalString(input?.highlightTextEmbossRenderColor),
    highlightTextEmbossUiColor: sanitizeOptionalString(input?.highlightTextEmbossUiColor),
    highlightBackgroundColor: sanitizeOptionalString(input?.highlightBackgroundColor),
    editorEditTextColor: sanitizeOptionalString(input?.editorEditTextColor),
    editorRenderTextColor: sanitizeOptionalString(input?.editorRenderTextColor),
    exportFolder: sanitizeOptionalString(input?.exportFolder),
    highlightTopBackgroundColor: sanitizeOptionalString(input?.highlightTopBackgroundColor),
    highlightBottomBackgroundColor: sanitizeOptionalString(input?.highlightBottomBackgroundColor),
    highlightGridOutlineColor:
      typeof input?.highlightGridOutlineColor === 'string'
        ? input.highlightGridOutlineColor
        : (DEFAULT_APP_STATE.menu!.highlightGridOutlineColor ?? '#00000022'),
    highlightGridColor: sanitizeOptionalString(input?.highlightGridColor),
    highlightGutterBackgroundColor: sanitizeOptionalString(input?.highlightGutterBackgroundColor),
    highlightImmersiveScrollThumbColor: sanitizeOptionalString(input?.highlightImmersiveScrollThumbColor),
    highlightFlowTrailColor: sanitizeOptionalString(input?.highlightFlowTrailColor),
    highlightSpellCheckColor: sanitizeOptionalString(input?.highlightSpellCheckColor),
    highlightReviewColor: sanitizeOptionalString(input?.highlightReviewColor),
    highlightWarningColor: sanitizeOptionalString(input?.highlightWarningColor),
    highlightLineNumberColor: sanitizeOptionalString(input?.highlightLineNumberColor),
    highlightBaseColor: sanitizeOptionalString(input?.highlightBaseColor),
    highlightInputFieldsColor: sanitizeOptionalString(input?.highlightInputFieldsColor),
    highlightAppButtonsColor: sanitizeOptionalString(input?.highlightAppButtonsColor),
    highlightMarkdownHeadlineColor: typeof input?.highlightMarkdownHeadlineColor === 'string'
      ? input.highlightMarkdownHeadlineColor
      : undefined,
    highlightMarkdownListColor: typeof input?.highlightMarkdownListColor === 'string'
      ? input.highlightMarkdownListColor
      : undefined,
    highlightMarkdownBlockquoteColor: typeof input?.highlightMarkdownBlockquoteColor === 'string'
      ? input.highlightMarkdownBlockquoteColor
      : undefined,
    highlightMarkdownCodeColor: typeof input?.highlightMarkdownCodeColor === 'string'
      ? input.highlightMarkdownCodeColor
      : undefined,
    highlightMarkdownCheckedColor: typeof input?.highlightMarkdownCheckedColor === 'string'
      ? input.highlightMarkdownCheckedColor
      : undefined,
    highlightMarkdownUncheckedColor: typeof input?.highlightMarkdownUncheckedColor === 'string'
      ? input.highlightMarkdownUncheckedColor
      : undefined,
    textureEnabled: Boolean(input?.textureEnabled),
    glaze: sanitizeGlazeSettings(input?.glaze, DEFAULT_APP_STATE.menu!.glaze ?? DEFAULT_GLAZE_SETTINGS),
    boxBevel: sanitizeBoxBevel(input?.boxBevel),
    uiMode: sanitizeUiMode(input?.uiMode),
    textureActiveSurface: sanitizeTextureSurface(input?.textureActiveSurface),
    textureMaterials: sanitizeTextureMaterials(input?.textureMaterials),
    // Strictly true: anything else, absence included, keeps the app local.
    allowRemoteImages: input?.allowRemoteImages === true,
    sidebarShowsImages: input?.sidebarShowsImages === true,
    importRenamesExisting: input?.importRenamesExisting === true,
    keystrokeSoundPresets: input?.keystrokeSoundPresets === undefined ? undefined : sanitizeKeystrokeSoundPreferences(input.keystrokeSoundPresets),
    musicVolume: sanitizeOptionalNumber(input?.musicVolume),
    musicReverbAmount: sanitizeOptionalNumber(input?.musicReverbAmount),
    musicReverbRoom: sanitizeOptionalNumber(input?.musicReverbRoom),
    musicReverbFoliage: sanitizeOptionalNumber(input?.musicReverbFoliage),
    musicStereoWidth: sanitizeOptionalNumber(input?.musicStereoWidth),
    musicMuted: sanitizeOptionalBoolean(input?.musicMuted),
    musicReverbBypassed: sanitizeOptionalBoolean(input?.musicReverbBypassed),
    soundscapeChannel: sanitizeOptionalBoolean(input?.soundscapeChannel),
    soundkeeperTimer: input?.soundkeeperTimer === undefined ? undefined : sanitizeTimer(input.soundkeeperTimer),
    soundkeeperSchedule: input?.soundkeeperSchedule === undefined ? undefined : sanitizeSchedule(input.soundkeeperSchedule, soundscapePresets(sanitizeSoundscapePreferences(input?.soundscapes))),
    musicActiveSlots: sanitizeMusicActiveSlots(input?.musicActiveSlots),
    musicPoolFilter: input?.musicPoolFilter === undefined ? undefined : sanitizePoolFilter(input.musicPoolFilter),
    musicPoolTags: input?.musicPoolTags === undefined ? undefined : sanitizePoolTags(input.musicPoolTags),
    musicLibraryChoice: input?.musicLibraryChoice === undefined ? undefined : sanitizeLibraryChoice(input.musicLibraryChoice),
    soundkeeperPlayPresets: input?.soundkeeperPlayPresets === undefined ? undefined : slotsOf(input.soundkeeperPlayPresets),
    audioOutputDeviceId: typeof input?.audioOutputDeviceId === 'string' ? input.audioOutputDeviceId.slice(0, 512) : undefined,
    musicPlayMode: input?.musicPlayMode === undefined ? undefined : sanitizePlayMode(input.musicPlayMode),
    musicPlayOrder: input?.musicPlayOrder === undefined ? undefined : sanitizePlayOrder(input.musicPlayOrder),
    musicChannel: sanitizeOptionalBoolean(input?.musicChannel),
    musicSoundstages: input?.musicSoundstages === undefined ? undefined : sanitizeSoundstagePreferences(input.musicSoundstages),
    musicEqCurve: input?.musicEqCurve === undefined ? undefined : sanitizeEqCurve(input.musicEqCurve),
    musicLastSongId: sanitizeOptionalNumber(input?.musicLastSongId),
    musicLastPositionSec: sanitizeOptionalNumber(input?.musicLastPositionSec),
    musicWasPlaying: sanitizeOptionalBoolean(input?.musicWasPlaying),
    soundscapes: sanitizeSoundscapePreferences(input?.soundscapes),
    scrollEaseMultiplier: sanitizePositive(input?.scrollEaseMultiplier, DEFAULT_APP_STATE.menu!.scrollEaseMultiplier ?? 1),
    scrollDistanceTimeInfluence: sanitizeRatio(input?.scrollDistanceTimeInfluence, DEFAULT_APP_STATE.menu!.scrollDistanceTimeInfluence ?? 0),
    scrollBaseDistanceRows: sanitizePositive(input?.scrollBaseDistanceRows, DEFAULT_APP_STATE.menu!.scrollBaseDistanceRows ?? 1),
    scrollMaxDurationMultiplier: sanitizePositive(input?.scrollMaxDurationMultiplier, DEFAULT_APP_STATE.menu!.scrollMaxDurationMultiplier ?? 1),
    sidebarViewState: sanitizeSidebarViewState(input?.sidebarViewState),
    // Reads the record, or for an older save the separate fields it replaced.
    features: sanitizeFeatureToggles(input),
    spellCheckDictionaries: sanitizeSpellCheckDictionaries(input?.spellCheckDictionaries),
    // A save from before the typing trail had its own record keeps its fade
    // in `flow`. Only the fade is taken: the flow's `gainPercent` meant
    // something else and must not become the trail's.
    typingTrail: sanitizeTypingTrailSettings(input?.typingTrail ?? legacyTrailFade((input as { flow?: unknown } | undefined)?.flow), legacyTypingTrailSwitch(input)),
    visualizerFont: sanitizeVisualizerFont(input?.visualizerFont),
    // Absent stays absent: that is how the one-time migration from the active layout knows to run.
    // Grid Beat's old switch, off, reads as its three effects at zero (they are its switch now).
    visualizer: input?.visualizer === undefined ? undefined
      : legacyGridBeatSwitch(input) === false ? withGridBeatOff(sanitizeVisualizer(input.visualizer))
      : sanitizeVisualizer(input.visualizer),
    visualizerPresets: input?.visualizerPresets === undefined ? undefined : sanitizeVisualizerPresetPreferences(input.visualizerPresets),
    speedReading: sanitizeSpeedReadingSettings(input?.speedReading),
    beat: sanitizeBeatSettings(input?.beat),
    flashMatching: sanitizeFlashMatching(input?.flashMatching),
    tooltips: sanitizeTooltipSettings(input?.tooltips),
    flashingPresets: sanitizeFlashShapePreferences(input?.flashingPresets),
    chapterBarMode: sanitizeChapterBarMode(input?.chapterBarMode),
    isSidebarVisible: typeof input?.isSidebarVisible === 'boolean' ? input.isSidebarVisible : true,
    // Content-blind on purpose: this side of the bridge can only check that
    // a saved game is structurally a game. Whether the items and regions it
    // names still EXIST is decided in the renderer, where content lives --
    // see packages/adventure/save.ts's module comment.
    adventure: sanitizeGameSave(input?.adventure),
    slotOverlay: sanitizeSlotOverlay(input?.slotOverlay),
    // Was missing entirely until this line -- sanitizeMenu (routed through
    // by both loadAppState and saveAppState) silently dropped this field on
    // every real read/write, so it could never actually round-trip no
    // matter how correctly the renderer sent it. This was the true root
    // cause of double-size mode not surviving a real app restart -- the
    // renderer-side persistedMenuStateRef fix (App.tsx) was real and
    // necessary but insufficient on its own, since it was verified only
    // against the browser-mode mock (installBrowserMockBridges.ts), which
    // clones state verbatim and never exercises sanitizeMenu at all. Any
    // future field added to PersistedMenuState (shared/appState.ts) needs a
    // matching line here, or it silently never persists in the real app
    // regardless of how correct the renderer-side code is.
    isDoubleSizeMode: Boolean(input?.isDoubleSizeMode),
    reviewGutterVisibleBySection: sanitizeReviewGutterVisibleBySection(input?.reviewGutterVisibleBySection),
    reviewFlagsVisibleBySection: sanitizeReviewGutterVisibleBySection(input?.reviewFlagsVisibleBySection),
    emptySceneStepBySection: sanitizeEmptySceneStepBySection(input?.emptySceneStepBySection),
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** The typing flow's fade and shape, the only parts of its record the typing trail inherits. */
function legacyTrailFade(flow: unknown): unknown {
  if (!flow || typeof flow !== 'object') return undefined
  const { fadeMaxTime, fadeShape } = flow as { fadeMaxTime?: unknown; fadeShape?: unknown }
  return { fadeMaxTime, fadeShape }
}

export class StateService {
  private readonly appStatePath: string;
  private readonly windowStatePath: string;
  // Every write to a state file goes through `writeJson`, which runs them one
  // at a time in the order they were asked for. `fs.writeFile` is not atomic:
  // two overlapping writes to one path (a debounced save and an immediate one
  // both reach `saveAppState`) can interleave and leave
  // invalid JSON, which `loadAppState` then reads as "no state" and every
  // setting reverts. Serialised, the last write asked for is the last one
  // written, and each starts from an empty file.
  private readonly writeQueues = new Map<string, Promise<void>>();

  constructor(dataRoot: string) {
    this.appStatePath = path.join(dataRoot, APP_STATE_FILE);
    this.windowStatePath = path.join(dataRoot, WINDOW_STATE_FILE);
  }

  private writeJson(filePath: string, payload: unknown): Promise<void> {
    const text = JSON.stringify(payload, null, 2);
    const previous = this.writeQueues.get(filePath) ?? Promise.resolve();
    // Enqueued synchronously, before any await, so the queue's order is the
    // order of the calls; the directory is made inside the queued step.
    const write = previous.then(async () => {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await writeFileDurably(filePath, text);
    });
    // A failed write is reported to its own caller and must not fail the next.
    this.writeQueues.set(filePath, write.catch(() => undefined));
    return write;
  }

  private async ensureDataRoot(): Promise<void> {
    await fs.mkdir(path.dirname(this.appStatePath), { recursive: true });
  }

  async loadAppState(): Promise<AppState> {
    await this.ensureDataRoot();
    if (!(await fileExists(this.appStatePath))) {
      return DEFAULT_APP_STATE;
    }

    try {
      const raw = await fs.readFile(this.appStatePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppState>;
      return {
        selectedNoteId: typeof parsed.selectedNoteId === 'string' ? parsed.selectedNoteId : null,
        viewport: sanitizeViewport(parsed.viewport),
        menu: sanitizeMenu(parsed.menu),
      };
    } catch {
      return DEFAULT_APP_STATE;
    }
  }

  async saveAppState(state: AppState): Promise<void> {
    const payload: AppState = {
      selectedNoteId: typeof state.selectedNoteId === 'string' ? state.selectedNoteId : null,
      viewport: sanitizeViewport(state.viewport),
      menu: sanitizeMenu(state.menu),
    };
    await this.writeJson(this.appStatePath, payload);
  }

  async clearAppState(currentMenu?: PersistedMenuState): Promise<void> {
    const previousMenu = currentMenu ?? (await this.loadAppState()).menu;
    const defaultMenu = sanitizeMenu(DEFAULT_APP_STATE.menu);
    const payload: AppState = {
      selectedNoteId: null,
      viewport: undefined,
      menu: resetMenuWithPreservedPresets(defaultMenu, previousMenu),
    };
    await this.writeJson(this.appStatePath, payload);
  }

  async loadWindowState(): Promise<WindowState> {
    await this.ensureDataRoot();
    if (!(await fileExists(this.windowStatePath))) {
      return DEFAULT_WINDOW_STATE;
    }

    try {
      const raw = await fs.readFile(this.windowStatePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<WindowState>;
      return {
        x: typeof parsed.x === 'number' ? parsed.x : undefined,
        y: typeof parsed.y === 'number' ? parsed.y : undefined,
        width: typeof parsed.width === 'number' ? parsed.width : DEFAULT_WINDOW_STATE.width,
        height: typeof parsed.height === 'number' ? parsed.height : DEFAULT_WINDOW_STATE.height,
        isMaximized: Boolean(parsed.isMaximized),
      };
    } catch {
      return DEFAULT_WINDOW_STATE;
    }
  }

  async saveWindowState(state: WindowState): Promise<void> {
    const payload: WindowState = {
      x: typeof state.x === 'number' ? state.x : undefined,
      y: typeof state.y === 'number' ? state.y : undefined,
      width: Math.max(100, Math.round(state.width)),
      height: Math.max(100, Math.round(state.height)),
      isMaximized: Boolean(state.isMaximized),
    };
    await this.writeJson(this.windowStatePath, payload);
  }
}
