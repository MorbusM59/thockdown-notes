import { volumeGain } from '@thockdown/audio/volumeLaw'
import { playOrderOf, sanitizePlayMode, sanitizePlayOrder, type PlayMode, type PlayOrder } from '@thockdown/visualizer/shared/musicPool'
import { useSoundscapeEditor } from '@thockdown/soundscape/soundscapePreview'
import { useSongPreview } from '@thockdown/visualizer/library/useSongPreview'
import { installMixSoundscape } from '@thockdown/visualizer/sound/mixTransport'
import { encodeTooltip } from '@thockdown/interaction/tooltipContent'
import { DEFAULT_VISUALIZER_STATE, NEUTRAL_VISUALIZER_PRESET, VISUALIZER_PRESET_KIND, editVisualizerState, sanitizeVisualizerPresetPreferences, shownVisualizer, type VisualizerPresetPreferences, type VisualizerState } from '@thockdown/visualizer/shared/visualizerPresets'
import { DEFAULT_VISUALIZER_FONT, sanitizeVisualizerFont, visualizerFontForMode, type VisualizerFont } from '@thockdown/visualizer/shared/visualizerFont'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { CanonicalScrollRail } from './components/CanonicalScrollRail'
import { scrollerIdentity } from './shared/scrollerIdentity'
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { IS_LINUX_DESKTOP } from './shared/platform'
import { useTypographyWheel } from './editorSection/typographyWheel'
import { installScrollTrackTokens, scrollTrackSizeFor } from '@thockdown/interaction/scrollTrackGeometry'
import { flushSync } from 'react-dom'
import { renderToStaticMarkup } from 'react-dom/server'
import type { CSSProperties, DragEvent, KeyboardEvent, MouseEvent, PointerEvent, SetStateAction } from 'react'
import ReactMarkdown from 'react-markdown'
import { ColorPickerRow } from './colorPicker/ColorPickerRow'
import { SidebarOptionsPanel } from './sidebar/SidebarOptionsPanel'
import { AudioControls } from './components/AudioControls'
import { soundscapeEngine } from '@thockdown/soundscape/SoundscapeEngine'
import { RESTORE_FADE_IN_SEC } from '@thockdown/soundscape/audioOutputBus'
import {
  EMPTY_POOL_FILTER,
  FACTORY_MUSIC_SETS,
  samePoolFilter,
  sanitizePoolFilter,
  type MusicPoolFilter,
  type MusicSet,
} from '@thockdown/visualizer/shared/audioPlayer'
import { readPanelsShown, setPanelsShown } from '@thockdown/visualizer/visualizer/panelsShown'
import { sanitizePoolTags, type PoolTag } from '@thockdown/visualizer/shared/songTags'
import { sameLibraryChoice, sanitizeLibraryChoice, type LibraryChoice } from '@thockdown/visualizer/shared/poolSources'

/** No Thockdown Tag narrows the pool; one array, so a render without tags hands AudioControls the same value. */
const NO_POOL_TAGS: PoolTag[] = []
import { applyPoolFilterDraft, clearPoolFilter, endPoolFilterEdit, readPoolFilterFields, readShownPoolFilter, setPoolFilterQuery, subscribePoolFilterDraft } from '@thockdown/visualizer/visualizer/poolFilterDraft'
import { FLAT_EQ_CURVE, sanitizeEqCurve, type EqPoint } from '@thockdown/visualizer/shared/musicEqCurve'
import { DEFAULT_KEYSTROKE_SOUND_PREFERENCES, KEYSTROKE_CHANNEL_IDS, KEYSTROKE_SOUND_KIND, NEUTRAL_KEYSTROKE_SOUND, sanitizeKeystrokeSoundPreferences, type KeystrokeSoundPreferences, type KeystrokeSoundSettings } from './shared/keystrokeSounds'
import { activeSoundstage, DEFAULT_SOUNDSTAGE_PREFERENCES, isFactorySoundstageId, NEUTRAL_SOUNDSTAGE, sameSoundstage, sanitizeSoundstagePreferences, SOUNDSTAGE_KIND, withActiveSoundstage, type SoundstagePreferences, type SoundstageSettings } from '@thockdown/visualizer/shared/soundstages'
import { activePreset, editActivePreset, newPresetId, presetsOf, selectPreset, type PresetList } from '@thockdown/interaction/presetList'
import { PresetMark } from '@thockdown/interaction/PresetMark'
import { SoundstagesDock } from '@thockdown/visualizer/soundstage/SoundstagesTab'
import { ScheduleDock } from '@thockdown/visualizer/schedule/ScheduleRows'
import { CountdownDock, DashboardDock, DashboardSets, DashboardSoundscapes, type PlayPresetRow } from '@thockdown/visualizer/soundkeeper/Dashboard'
import type { DockChoice } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { slotsOf, snapshotOf, type PlayPresetSettings, type PlayPresetSlot } from '@thockdown/visualizer/soundkeeper/playPresetSlots'
import { desktopPlayPresets } from './sound/desktopPlayPresets'
import { readDashboardPage, showDashboardPage, subscribeDashboardPage } from '@thockdown/visualizer/soundkeeper/dashboardPage'
import { FADE_INSTANT_SEC, FADE_LONG_SEC, FADE_SHORT_SEC, timerEndFadeSec } from '@thockdown/audio/fades'
import { publishSoundstageControls, soundstageControlsFor } from '@thockdown/visualizer/sound/soundstageControls'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { activeTimerSeconds, DEFAULT_TIMER, sanitizeTimer, type TimerSettings } from '@thockdown/visualizer/schedule/timer'
import { TimerPicker } from '@thockdown/visualizer/schedule/TimerPicker'
import { OutputPicker } from '@thockdown/visualizer/soundkeeper/OutputPicker'
import { installDesktopAudioConnection, setRememberedOutput } from './sound/desktopAudioConnection'
import { ScheduleRows } from '@thockdown/visualizer/schedule/ScheduleRows'
import { musicScheduleEvents, sanitizeSchedule, scheduleEvents, type Schedule, type ScheduleEntry } from '@thockdown/visualizer/schedule/schedule'
import { eventBegins, runAt, SECONDS_PER_WEEK } from '@thockdown/visualizer/schedule/scheduleClock'
import { setOutputMaster } from '@thockdown/soundscape/audioOutputBus'
import { useSchedulePreview } from './sound/useSchedulePreview'
import { advance, INITIAL_SESSION, nextDeadline, pause as pauseSession, play as playSession, setScheduleEnabled, soundscapeChanged, sourceOf } from './sound/soundkeeperSession'
import { isTextEntryElement, keepFocusOnPress, mayHoldKeyboard } from '@thockdown/interaction/focusOwnership'
import { focusEscapeHoldRing } from './editorSection/escapeHoldRingFocus'
import {
  BTN_SQUARE_LARGE_SIZE_PX,
  computeWindowControlsCollapsedWidthPx,
  computeWindowControlsWidthPx,
  DEFAULT_SPACING_REGULAR_PX,
} from './shared/windowChromeMetrics'
import MouseCursorOverlay from './components/MouseCursorOverlay'
import { setCaretBlinkCycle } from '@thockdown/visualizer/shared/caretBlink'
import { installFocusDiagnostics } from './dev/focusDiagnostics'
import { TooltipLayer } from './components/TooltipLayer'
import { DragLayer } from '@thockdown/interaction/DragLayer'
import { DEFAULT_TOOLTIP_SETTINGS, sanitizeTooltipSettings, type TooltipSettings } from './shared/tooltipSettings'
import { useWindowDragRegion } from './window/useWindowDragRegion'
import './App.css'
import { buildExportCss, type ExportViewStyle } from './exportStyles'
import { exportPageScript } from './exportTableFit'
import {
  typingSoundManager,
} from './sound/TypingSoundManager'
import type { PersistedMenuState, PersistedSidebarViewState, SidebarMode } from './shared/appState'
import {
  DEFAULT_SIDEBAR_SECTIONS, isPagedNoteSection, isSidebarListSection, isSoundkeeperSection, rememberSidebarSection, sanitizeSidebarSections, sidebarListViewOf,
  type SidebarListSection, type SidebarListView, type SidebarSections,
  isSidebarPanelMode,
} from './shared/sidebarSections'
import { OptionsSectionBar } from './sidebar/OptionsSectionBar'
import { SECTION_SELECTOR_GAP, SectionSelector, type SectionSelectorEntry, SectionRowGap } from './sidebar/SectionSelector'
import { SoundscapeDock, SoundscapeIconPicker, SoundscapesView } from './sidebar/SoundscapesView'
import { PresetDock, PresetGrid, PresetIconPicker } from '@thockdown/interaction/PresetListControls'
import { LayoutPresetGrid } from './sidebar/LayoutPresetGrid'
import { LayoutDock, LayoutIconPicker } from './sidebar/LayoutDock'
import { applySoundscapePreset, DEFAULT_SOUNDSCAPE_PREFERENCES, sanitizeSoundscapePreferences, soundscapePresets, type SoundscapePreferences, type SoundscapePreset } from '@thockdown/soundscape/soundscape'
import {
  DEFAULT_GLAZE_SETTINGS,
  sanitizeGlazeSettings,
  type GlazeSettings,
} from '@thockdown/look/glaze'
import { DEFAULT_BOX_BEVEL, sanitizeBoxBevel, type BoxBevelSettings } from '@thockdown/look/boxBevel'
import { usePublishLayoutScene } from '@thockdown/visualizer/shared/publishLayoutScene'
import type { UiLayoutLoadout, UiLoadoutApi, UiLoadoutEntry, UiLoadoutListResult, UiLoadoutMode } from '@thockdown/look/loadouts'
import {
  idKind,
  modeSign,
} from '@thockdown/look/loadouts'
import { NEUTRAL_LOADOUT } from '@thockdown/look/presets'
import type { NoteSummary } from './shared/noteLifecycle'
import { isArchivedNote, isChapterOnlyNote, isDeletedNote, isExternalNote, isSameNoteSummary } from './shared/noteLifecycle'
import { noteById, notesByIdOf } from './shared/noteById'
import { adoptNoteSummaries, keepIfUnchanged, withSavedNote } from './shared/noteContentStore'
import { applyNonOverlappingChanges, createNoteDocumentStore } from './editorSection/noteDocumentStore'
import { DEFAULT_MUSIC_PLAYER_CONFIG, musicPlayerService, toMusicUrl } from '@thockdown/visualizer/sound/MusicPlayerService'
import { sanitizeStereoWidth } from '@thockdown/audio/stereoWidth'
import { registerQuitParticipant, settleForQuit } from './shared/quitParticipants'
import { createTransitionLock } from './shared/transitionLock'
import { CLOCK_CHECK_MS, setWallClockTimeout } from './shared/wallClockTimeout'
import { installExternalFileSync } from './editorSection/externalFileSync'
import { getNoteListMetaKind } from './shared/noteListMeta'
import { DEFAULT_CONTINUOUS_DOCUMENT_MAX_BLOCKS } from './editor/documentPosition'
import { resolveIdentityLabel } from './shared/tabLabels'
import { formatIdWithSigil } from './shared/assignedIds'
import { NOTE_DRAG_MIME_TYPE, serializeNoteDragPayload } from './shared/noteDrag'
import type { HighlightColorKey, HighlightColors } from './shared/highlightColors'
import {
  type CustomCursorSettings,
  DEFAULT_CUSTOM_CURSOR_SETTINGS,
  CURSOR_DOT_COUNT_MIN,
  CURSOR_DOT_COUNT_MAX,
  CURSOR_RADIUS_MIN_PX,
  CURSOR_RADIUS_MAX_PX,
  CURSOR_SPIN_HZ_MIN,
  CURSOR_SPIN_HZ_MAX,
  CURSOR_TRAIL_THICKNESS_MIN_PX,
  CURSOR_TRAIL_THICKNESS_MAX_PX,
  CURSOR_TRAIL_FADE_MIN_MS,
  CURSOR_TRAIL_FADE_MAX_MS,
  CURSOR_DOT_SIZE_MIN_PX,
  CURSOR_DOT_SIZE_MAX_PX,
  CURSOR_CENTER_SIZE_MIN_PX,
  CURSOR_CENTER_SIZE_MAX_PX,
  CURSOR_HALO_RADIUS_MIN_PX,
  CURSOR_HALO_RADIUS_MAX_PX,
  CURSOR_HALO_FALLOFF_MIN,
  CURSOR_HALO_FALLOFF_MAX,
  CURSOR_PULSE_MAGNITUDE_MIN,
  CURSOR_PULSE_MAGNITUDE_MAX,
  CURSOR_PULSE_HZ_MIN,
  CURSOR_PULSE_HZ_MAX,
  CURSOR_CLICK_RAMP_MIN,
  CURSOR_CLICK_RAMP_MAX,
  CURSOR_CLICK_SKEW_MIN,
  CURSOR_CLICK_SKEW_MAX,
  CURSOR_CLICK_SPEED_X_MIN,
  CURSOR_CLICK_SPEED_X_MAX,
  CURSOR_CLICK_MAX_SPEED_MIN,
  CURSOR_CLICK_MAX_SPEED_MAX,
  CURSOR_CLICK_MIN_HOLD_MIN_MS,
  CURSOR_CLICK_MIN_HOLD_MAX_MS,
  CURSOR_CLICK_BALANCE_MIN,
  CURSOR_CLICK_BALANCE_MAX,
} from '@thockdown/look/cursorSettings'
import {
  DEFAULT_CARET_SETTINGS,
  CARET_SIZE_DEVIATION_MIN_PX, CARET_SIZE_DEVIATION_MAX_PX,
  CARET_OUTLINE_WIDTH_MIN_PX, CARET_OUTLINE_WIDTH_MAX_PX,
  CARET_HALO_SPREAD_MIN_PX, CARET_HALO_SPREAD_MAX_PX,
  CARET_HALO_BLUR_MIN_PX, CARET_HALO_BLUR_MAX_PX,
} from '@thockdown/look/caretSettings'
import {
  DEFAULT_FLASH_SHAPE_PREFERENCES,
  FLASH_MATCHINGS,
  FLASH_MATCHING_DEFAULT,
  FLASH_SHAPE_KIND,
  NEUTRAL_FLASH_SHAPE,
  flashLevels,
  sanitizeFlashMatching,
  sanitizeFlashShapePreferences,
  type FlashShape,
  type FlashShapePreferences,
  type FlashingSettings,
} from '@thockdown/visualizer/shared/flashing'
import {
  BORDER_RADIUS_REGULAR_MIN_PX,
  BORDER_RADIUS_REGULAR_MAX_PX,
  SPACING_REGULAR_MIN_PX,
  SPACING_REGULAR_MAX_PX,
  BORDER_ALPHA_PERCENT_MIN,
  BORDER_ALPHA_PERCENT_MAX,
  BOX_SHADOW_ALPHA_PERCENT_MIN,
  BOX_SHADOW_ALPHA_PERCENT_MAX,
} from './shared/uiBounds'
import { applyDocumentTheme, FALLBACK_SPELL_CHECK_COLOR, themeFrame } from '@thockdown/look/loadoutTheme'
import { DEFAULT_SPELL_CHECK_DICTIONARIES } from './shared/spellCheck'
import { spellCheckClient } from './spellCheck/spellCheckClient'
import { ImageCorrectionFilter, ThemeColorizeOverlay, ThemeGlazeLayers, ThemeInvertOverlay } from '@thockdown/look/ThemeLayers'
import { VisualizerGlaze } from '@thockdown/visualizer/visualizer/VisualizerGlaze'
import { DEFAULT_TYPING_TRAIL_SETTINGS, sanitizeTypingTrailSettings, type TypingTrailSettings } from './shared/typingTrailSettings'
import { typingTrail } from './typingTrail/typingTrail'
import { DEFAULT_SPEED_READING_SETTINGS, sanitizeSpeedReadingSettings, type SpeedReadingSettings } from './speedReading/speedReadingSettings'
import { onSpeedReadingSettingsCommit, setSpeedReadingSettings as applySpeedReadingSettings } from './speedReading/speedReadingStore'
import { useBeatFeedback } from '@thockdown/visualizer/beat/useBeatFeedback'
import { DEFAULT_BEAT_SETTINGS, sanitizeBeatSettings, type BeatSettings } from '@thockdown/visualizer/shared/beatSettings'
import { DEFAULT_FEATURE_TOGGLES, sanitizeFeatureToggles, type FeatureId, type FeatureToggles } from './shared/features'
import { DEFAULT_OPTIONS_SECTION, isOptionsPanelView, sanitizeOptionsSection, type OptionsSectionId, type PresetSubsectionId } from './shared/optionsSections'
import { DEFAULT_MUSIC_SET_LIST_GROUPING, sanitizeMusicSetListGrouping, type MusicSetListGrouping } from '@thockdown/visualizer/shared/musicSetList'
import { addDroppedFilesToMusicLibrary, readMusicLibrarySlot, registerMusicLibraryPresenter, selectMusicLibrarySet, subscribeMusicLibrarySlot } from '@thockdown/visualizer/library/musicLibraryView'
import { MusicLibraryDock, MusicLibraryPanel, MusicSetIconPicker } from '@thockdown/visualizer/library/MusicLibraryPanel'
import { PoolSongList } from '@thockdown/visualizer/library/PoolSongList'
import { PoolTagPicker, SongTagEditor } from '@thockdown/visualizer/library/SongTagsPage'
import { closeSongTags, readSongTagsEdit, subscribeSongTagsEdit } from '@thockdown/visualizer/library/songTagsEdit'
import { SOUNDKEEPER_SECTION_ENTRIES } from './sidebar/soundkeeperSections'
import { DictionaryDock, DictionaryIconPicker, DictionaryPanel } from './sidebar/DictionaryPanel'
import { closeDictionary, readOpenDictionary, registerDictionaryPresenter, subscribeOpenDictionary } from './sidebar/dictionaryView'
import { readDictionaries, subscribeDictionaries } from './spellCheck/dictionaryStore'
import { closeIconPick, ICON_PICK_VIEW, readIconPick, setIconPickQuery, subscribeIconPick } from '@thockdown/interaction/iconPicker/iconPick'
import { FieldActionButton } from '@thockdown/interaction/FieldActionButton'
import { Pager } from './components/Pager'
import { pagerFigure } from './shared/pagerFigure'
import { useFieldDraft } from './shared/useFieldDraft'
import { MAX_FIND_HITS } from './editor/FindReplaceEngine'
import { DEFAULT_VISUALIZER, defaultVisualizerColors, sanitizeVisualizerColors, type VisualizerColors, type VisualizerSettings } from '@thockdown/look/visualizer'
import { EditorSection } from './editorSection/EditorSection'
import type { EscapeMenuContribution } from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { EditorToolbar } from './toolbar/EditorToolbar'
import { DEFAULT_EDITOR_SECTION_ID, type EditorSectionEntry } from './shared/sections'
import { computeSlotWidthsForCloseFlexAware, computeSlotWidthsForNewSlotFlexAware, computeSlotWidthsPx, type SlotWidthPx } from './shared/slotWidths'
import type { TextureCacheRequest } from './shared/textures'
import {
  DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX,
  DEFAULT_EDITOR_FONT_SIZE_PX,
  DEFAULT_DOUBLE_SIZE_EDITOR_FONT_SIZE_PX,
  DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER,
  DEFAULT_EDITOR_STYLE,
  EDITOR_GLYPH_PADDING_MIN_PX,
  EDITOR_GLYPH_PADDING_MAX_PX,
  EDITOR_FONT_SIZE_MIN_PX,
  EDITOR_FONT_SIZE_MAX_PX,
  EDITOR_LINE_HEIGHT_MULTIPLIER_MIN,
  EDITOR_LINE_HEIGHT_MULTIPLIER_MAX,
  VIEW_LETTER_SPACING_MIN_EM,
  VIEW_LETTER_SPACING_MAX_EM,
  DEFAULT_VIEW_LETTER_SPACING_EM,
  roundEditorGlyphPaddingPx,
  roundEditorFontSizePx,
  roundLineHeightMultiplier,
  roundViewLetterSpacingEm,
  resolveEditorFontFamily,
  resolveEditorRuntimeMetrics,
} from './editor/EditorTypography'
import type { MonoFontKey } from '@thockdown/visualizer/visualizer/visualizerFonts'
import {
  DEFAULT_UI_FONT_KEY,
  DEFAULT_UI_FONT_SCALE,
  DEFAULT_DOUBLE_SIZE_UI_FONT_SCALE,
  uiScaleFactor,
  UI_FONT_SCALE_MIN,
  UI_FONT_SCALE_MAX,
  roundUiFontScale,
  resolveUiFontFamily,
  type UiFontKey,
} from '@thockdown/look/uiTypography'
import { getActiveSectionHandle, sectionViewOf, type SectionHandle, type SectionView } from './editorSection/sectionRegistry'
import type { TextDecorationFormat } from './editor/ToolbarTransforms'
import {
  createPreviewMarkdownComponents,
  PREVIEW_MARKDOWN_REMARK_PLUGINS,
  PREVIEW_MARKDOWN_NOOP_NAVIGATE,
  previewUrlTransform,
} from './editor/PreviewMarkdown'
import { setRemoteImagesAllowed, useRemoteImagesAllowed } from './shared/remoteImages'
import { isImageFile, type NoteImageUse } from './shared/images'
import { storeImageSources } from './shared/storedImages'
import { dismissActionFailure, readActionFailure, reportActionFailure, subscribeActionFailure } from '@thockdown/interaction/actionFailures'
import { imageSourcesToStore, rewriteToStored } from './editor/ImageStorageRewrite'
import { parseImageMarkdown } from './editor/MarkdownImageTransforms'
import { resolveSourceLineForOffset } from './editorSection/PreviewFindHitLocator'
import { normalizeInternalText } from './editor/TextPolicy'
import { readPageZoomFactor } from './window/pageZoom'
import { splitChapterFamily } from './shared/chapters'
import { chapterLists } from './chapters/chapterLists'
import { trimBlankLines } from './chapters/chapterExtraction'
import type { ExportScope } from './editorSection/EscapeHoldPanel'
import { sanitizeDocumentText, truncateTitle } from '@thockdown/visualizer/shared/textSanitization'
import { deriveNoteTitleFromText } from './shared/noteTitle'
import { isNoteSearchQueryActive, matchesNoteSearchQuery } from './shared/noteSearch'
import { useAdventureEscapeMenu } from '@thockdown/adventure/useAdventureEscapeMenu'
import { sanitizeGameSave } from '@thockdown/adventure/save'
import { emptySave, trueModeCostsProgress, withTrueMode, withTuning, type GameSave } from '@thockdown/adventure/model/gameState'
import { createSeed } from '@thockdown/adventure/core/rng'
import { DEFAULT_SETTINGS } from '@thockdown/adventure/model/gameState'
import { ESCAPE_HOLD_MS } from './shared/escapeHold'
import { matchShortcut, type ShortcutId } from './shared/keyboardShortcuts'
import { useHelpKey } from './shared/useHelpKey'
import { ShortcutReference } from './components/ShortcutReference'
import {
  liveOccupancy,
  planOverlayClose,
  planOverlayOpen,
  sameOccupancy,
  sectionShowingOverlay,
  type SlotOccupancy,
  type SlotOverlay,
  type SlotOverlayKind,
} from './shared/slotOverlay'
import { HELP_GUIDE_NOTE_IDS, HELP_GUIDE_ROOT_ID } from './shared/helpGuide'
import {
  deriveRenderScrollDynamicFromResponsiveness,
  deriveRenderScrollResponsivenessFromDynamic,
  getRenderScrollDynamic,
  getRenderScrollResponsiveness,
  getRenderScrollTotalTimeSec,
  getRenderScrollMaxSpeedPxPerSec,
  getRenderScrollSkew,
  setRenderScrollDynamic as applyRenderScrollDynamic,
  setRenderScrollTotalTimeSec as applyRenderScrollTotalTimeSec,
  setRenderScrollMaxSpeedPxPerSec as applyRenderScrollMaxSpeedPxPerSec,
  setRenderScrollSkew as applyRenderScrollSkew,
} from '@thockdown/interaction/NonQuantizedSmoothScroll'
import {
  getWheelStepLines,
  getWheelStepRows,
  setWheelStepLines as applyWheelStepLines,
  setWheelStepRows as applyWheelStepRows,
  WHEEL_STEP_LINES_MAX,
  WHEEL_STEP_LINES_MIN,
  WHEEL_STEP_ROWS_MAX,
  WHEEL_STEP_ROWS_MIN,
} from '@thockdown/visualizer/scroll/wheelStep'
import {
  getWheelSpinCutoffMs,
  getWheelSpinDampenDivisor,
  getWheelSpinThresholdMs,
  setWheelSpinCutoffMs as applyWheelSpinCutoffMs,
  setWheelSpinDampenDivisor as applyWheelSpinDampenDivisor,
  setWheelSpinThresholdMs as applyWheelSpinThresholdMs,
  WHEEL_SPIN_CUTOFF_MAX_MS,
  WHEEL_SPIN_CUTOFF_MIN_MS,
  WHEEL_SPIN_DAMPEN_DIVISOR_MAX,
  WHEEL_SPIN_DAMPEN_ENDLESS,
  WHEEL_SPIN_THRESHOLD_MAX_MS,
  WHEEL_SPIN_THRESHOLD_OFF,
} from '@thockdown/visualizer/scroll/wheelSpin'
import {
  FILTER_MONTHS,
  FILTER_YEARS,
  handleMultiSelect,
} from './shared/filterConstants'
import {
  DEFAULT_TEXTURE_MATERIALS,
  type TextureMaterialSettings,
  type TextureMaterialsBySurface,
  type TextureSurfaceKey,
  TEXTURE_GRANULARITY_MIN,
  TEXTURE_GRANULARITY_MAX,
  TEXTURE_VSTEPS_MIN,
  TEXTURE_VSTEPS_MAX,
} from '@thockdown/look/textureTypes'
import { prepareLookTextures, TEXTURE_ALGORITHM_VERSION, TEXTURE_REPEAT_TILE_SIZE } from '@thockdown/look/textures/textureStore'
import { lookTextureRequests, useLookTextures } from '@thockdown/look/textures/useLookTextures'
import { armHold, HOLD_COMMIT_MS, onPressLeave } from '@thockdown/interaction/holdTiming'
import { HoverActions, type HoverAction } from '@thockdown/interaction/HoverActions'
import { WorkIndicatorGlyph } from './components/WorkIndicatorGlyph'
import { NoteImageLibraryList, type FollowedNote } from './imageLibrary/NoteImageLibraryList'
import { CategoryTree, type CategoryTreeFolds } from './components/CategoryTree'
import { areStringArraysEqual } from './shared/stringArrays'
import { buildTagHierarchy, type TagPrimaryGroup } from './shared/tagHierarchy'
import { applyBackupRenames, importDroppedImageFiles, openNoteEditors, registerImageLibraryHost } from './imageLibrary/imageLibraryStore'
import type { ImageLibraryView } from './imageLibrary/imageLibraryViews'
import { armPointerDrag, armTouchPickup } from '@thockdown/interaction/pointerDrag'
import { clamp } from '@thockdown/interaction/clamp'
import { stableStringify } from './shared/stableStringify'

const NEW_NOTE_TEMPLATE = '# '
const FALLBACK_NEW_NOTE_TITLE = 'Untitled'
const GRID_DIVIDER_PX = 8
/** How long the app state waits after its last change before it is written. */
const APP_STATE_SAVE_DEBOUNCE_MS = 500
// Sidebar width is derived (see sidebarWidthPx below), not a flat constant --
// it has to fit the options panel's always-visible top section (font
// settings + preset buttons), which is a 6-column grid of
// --btn-square-regular-size buttons whose gaps scale with the user's spacing
// setting. These mirror the CSS tokens of the same shape
// (--btn-square-regular-size, --canonical-scroll-thickness feeding
// --sidebar-scrollbar-slot-width, and .sidebar-content's own border) so the
// two stay in sync. The scrollbar's thickness follows the UI font scale and
// comes from scrollTrackSizeFor, the same function that writes the CSS token.
const BTN_SQUARE_REGULAR_SIZE_PX = 32
const SIDEBAR_CONTENT_BORDER_PX = 1
// .toolbar-container / .display-modes each carry a 1px border on both sides
// (toolbar.css) -- part of the toolbar column's content floor below.
const TOOLBAR_CONTAINER_BORDER_PX = 2
const DISPLAY_MODES_BORDER_PX = 2
// Mirrors --note-list-row-content-height and --btn-square-mini-size
// (tokens.css), plus how many Date-view cards the window's minimum height is
// meant to leave room for -- see appShellMinHeightPx. The mini control height
// covers both the date-filter chips and the pagination bar's buttons.
// The row's content follows the UI font scale (its title and meta lines are
// set in it), and never falls below a square button, which its hover
// actions are.
function noteListRowContentHeightPx(uiFontScale: number): number {
  return Math.max(BTN_SQUARE_REGULAR_SIZE_PX, Math.round(BTN_SQUARE_REGULAR_SIZE_PX * uiFontScale))
}
const SIDEBAR_MINI_CONTROL_HEIGHT_PX = 20
const SIDEBAR_MIN_VISIBLE_NOTE_CARDS = 4
// Chrome lays out in 1/64px units and rounds to them, so a requirement derived
// to the exact pixel can still land a hair under what the layout wants. Every
// minimum built from measurements gets nudged past one such step before it's
// rounded up. The extra pixel is invisible; being one short isn't.
const SUB_PIXEL_QUANTUM_PX = 1 / 64
// Soft minimum, enforced only at section-creation time -- the "+" button
// disappearing when there isn't room for one more is the enforcement (see
// the handover doc's split-view design). Matches the same 300px figure the
// main-process window-minimum-size IPC (Phase 1) uses per extra section.
const SLOT_MIN_WIDTH_PX = 300
const DEFAULT_BORDER_RADIUS_REGULAR_PX = 6
const DEFAULT_BORDER_ALPHA_PERCENT = 100
const DEFAULT_BOX_SHADOW_ALPHA_PERCENT = 100
const TEXTURE_FALLBACK_SURFACE: TextureSurfaceKey = 'appGrid'

/** The font sizes that are remembered per size mode (see fontSizesByMode in App). */
interface FontSizeSet {
  editorFontSize: number
  viewFontSize: number
  uiFontScale: number
}
interface FontSizesByMode {
  regular: FontSizeSet
  double: FontSizeSet
}
/** Each size mode's own defaults: double size halves nothing, the page is doubled, so its text defaults are set smaller. */
const DEFAULT_FONT_SIZES_BY_MODE: FontSizesByMode = {
  regular: {
    editorFontSize: DEFAULT_EDITOR_FONT_SIZE_PX,
    viewFontSize: DEFAULT_EDITOR_FONT_SIZE_PX,
    uiFontScale: DEFAULT_UI_FONT_SCALE,
  },
  double: {
    editorFontSize: DEFAULT_DOUBLE_SIZE_EDITOR_FONT_SIZE_PX,
    viewFontSize: DEFAULT_DOUBLE_SIZE_EDITOR_FONT_SIZE_PX,
    uiFontScale: DEFAULT_DOUBLE_SIZE_UI_FONT_SCALE,
  },
}

/**
 * Both size modes' font sizes from a saved menu, each through the bad-value
 * safeguard (resolvePersistedFontSizePx / resolvePersistedUiFontScale). A
 * missing or damaged value takes its own mode's default.
 */
function resolvePersistedFontSizesByMode(menu: PersistedMenuState): FontSizesByMode {
  const { regular: regularDefaults, double: doubleDefaults } = DEFAULT_FONT_SIZES_BY_MODE
  return {
    regular: {
      editorFontSize: resolvePersistedFontSizePx(menu.editorFontSize, regularDefaults.editorFontSize),
      viewFontSize: resolvePersistedFontSizePx(menu.viewFontSize, regularDefaults.viewFontSize),
      uiFontScale: resolvePersistedUiFontScale(menu.uiFontScale, regularDefaults.uiFontScale),
    },
    double: {
      editorFontSize: resolvePersistedFontSizePx(menu.doubleSizeEditorFontSize, doubleDefaults.editorFontSize),
      viewFontSize: resolvePersistedFontSizePx(menu.doubleSizeViewFontSize, doubleDefaults.viewFontSize),
      uiFontScale: resolvePersistedUiFontScale(menu.doubleSizeUiFontScale, doubleDefaults.uiFontScale),
    },
  }
}
/** The layout rows and the mode, which together say which layout is active. */
interface LayoutTarget {
  entries: UiLoadoutEntry[]
  mode: UiLoadoutMode
}
/** A mode's layouts in the order the options panel lists them: the factory presets, then the reader's own. */
const layoutsOfMode = ({ entries, mode }: LayoutTarget): UiLoadoutEntry[] => entries
  .filter((entry) => entry.id * modeSign(mode) > 0)
  .sort((a, b) => Math.abs(a.id) - Math.abs(b.id))
const activeLayoutOf = (target: LayoutTarget): UiLoadoutEntry | null => layoutsOfMode(target).find((entry) => entry.isActive) ?? null
/** How long the live layout rests before an edit is written into the active layout. */
const LAYOUT_EDIT_DEBOUNCE_MS = 400
const DEFAULT_HIGHLIGHT_COLORS: HighlightColors = {
  caret: 'rgba(120, 115, 112, 0.8)',
  search: 'rgba(255, 221, 105, 0.55)',
  selectionEdit: 'rgba(199, 94, 0, 0.49)',
  selectionRender: 'rgba(199, 94, 0, 0.49)',
  textBase: '#000000DD',
  textEmbossEdit: '#ffffff',
  textEmbossRender: '#ffffff',
  textEmbossUi: '#ffffff',
  background: '#e9e6e3',
  topBackground: 'rgba(196, 187, 182, 0.49)',
  bottomBackground: 'rgba(196, 187, 182, 0.49)',
  gridOutline: '#00000022',
  grid: '#f9f6f3',
  gutterBackground: 'rgba(196, 187, 182, 0.49)',
  immersiveScrollThumb: 'rgba(0, 0, 0, 0.333)',
  flowTrail: 'rgba(255, 170, 60, 0.9)',
  spellCheck: FALLBACK_SPELL_CHECK_COLOR,
  reviewLine: 'rgba(255, 230, 0, 0.6)',
  warningLine: 'rgba(255, 50, 0, 0.2)',
  lineNumber: 'rgba(0, 0, 0, 0.6)',
  base: '#f9f6f4',
  inputFields: '#ffffff',
  appButtons: '#FFFFFFBB',
  markdownHeadline: 'rgba(255, 0, 255, 1)',
  markdownList: 'rgba(0, 255, 255, 1)',
  markdownBlockquote: 'rgba(255, 255, 0, 1)',
  markdownCode: 'rgba(255, 0, 127, 1)',
  markdownChecked: 'rgba(0, 255, 0, 1)',
  markdownUnchecked: 'rgba(255, 0, 0, 1)',
}


const DEFAULT_EDITOR_TEXT_COLORS: Record<EditorTextColorTargetKey, string> = {
  editorEditText: '#000000DD',
  editorRenderText: '#000000DD',
}

type ViewStyleKey =
  | 'modern'
  | 'narrow'
  | 'cute'
  | 'boogaloo'
  | 'print'
  | 'calibrilight'
  | 'opensans'
  | 'notoserif'
  | 'neuton'
  | 'faunaone'
  | 'fredericka'
  | 'bubblerone'
type EditorTextColorTargetKey = 'editorEditText' | 'editorRenderText'


// Fallbacks for chrome reading through the section registry before any
// section has registered -- never actually hit in practice (registration
// happens earlier in the same render this is read in), but keeps the read
// side honest about what "no active section yet" looks like.
const EMPTY_DECORATION_FORMATS = new Set<TextDecorationFormat>()

type DarkModeKey = 'none' | 'mono' | 'red' | 'dusk' | 'neon' | 'matrix'

type DarkModePresetValues = {
  filterInvert: number
  filterSepia: number
  filterHueRotate: number
  filterBrightness: number
  filterContrast: number
  filterSaturate: number
  filterColorize: number
  filterColorizeHue: number
}


const DARK_MODE_PRESET_VALUES: Record<DarkModeKey, DarkModePresetValues> = {
  none:   { filterInvert: 0, filterSepia: 0, filterHueRotate: 0,   filterBrightness: 1,    filterContrast: 1,    filterSaturate: 0.5000, filterColorize: 0, filterColorizeHue: 0 },
  mono:   { filterInvert: 1, filterSepia: 1, filterHueRotate: 0,   filterBrightness: 0.6,  filterContrast: 0.96, filterSaturate: 0.0000, filterColorize: 0, filterColorizeHue: 0 },
  red:    { filterInvert: 1, filterSepia: 0, filterHueRotate: 0,   filterBrightness: 0.3,  filterContrast: 0.95, filterSaturate: 0.45,    filterColorize: 1, filterColorizeHue: 180 },
  dusk:   { filterInvert: 1, filterSepia: 1, filterHueRotate: 150, filterBrightness: 0.55, filterContrast: 0.95, filterSaturate: 0.4690, filterColorize: 0, filterColorizeHue: 0 },
  neon:   { filterInvert: 1, filterSepia: 1, filterHueRotate: 280, filterBrightness: 0.5,  filterContrast: 1.05, filterSaturate: 0.9126, filterColorize: 0, filterColorizeHue: 0 },
  matrix: { filterInvert: 1, filterSepia: 1, filterHueRotate: 70,  filterBrightness: 0.4,  filterContrast: 1.1,  filterSaturate: 0.8633, filterColorize: 0, filterColorizeHue: 0 },
}


type SidebarViewState = {
  scrollTop: number
  page: number
  unfoldedPrimary: string[]
  unfoldedSecondary: string[]
}

type SidebarViewStateByMode = Record<SidebarMode, SidebarViewState>

/** The sidebar's pool list is never asked to show a song (the phone's dashboard asks after a pick). */
/** The desktop's soundscape volume needs no resting-value hold (the phone's renderer does). */
const noVolumeDragging = () => {}
/** Seconds since Monday 00:00 of this week, local time: the schedule's clock (schedule.ts's week minutes). */
function secondOfWeekNow(): number {
  const now = new Date()
  return ((((now.getDay() + 6) % 7) * 24 + now.getHours()) * 60 + now.getMinutes()) * 60 + now.getSeconds()
}

/** The sections of the Notes view and of the Images view, in the section selector's order (`SECTIONS_OF_VIEW`, shared/sidebarSections.ts). */
/** The section row of a view that has no sections: six cells, all hidden. */
const HIDDEN_SECTION_ROW = Array.from({ length: 6 }, () => SECTION_SELECTOR_GAP)

const LIST_SECTION_ENTRIES: Record<SidebarListView, ReadonlyArray<SectionSelectorEntry<SidebarListSection> | typeof SECTION_SELECTOR_GAP>> = {
  // The fourth cell is left empty, so External and Trash sit at the row's end.
  notes: [
    { id: 'date', label: 'By date', icon: 'fa-solid fa-clock' },
    { id: 'category', label: 'By category', icon: 'fa-solid fa-tags' },
    { id: 'external', label: 'External Files', icon: 'fa-solid fa-file-import' },
    SECTION_SELECTOR_GAP,
    { id: 'archive', label: 'Note Archive', icon: 'fa-solid fa-box-archive' },
    { id: 'trash', label: 'Trash', icon: 'fa-solid fa-trash-can' },
  ],
  images: [
    { id: 'date', label: 'In note by order', icon: 'fa-solid fa-list-ol' },
    { id: 'category', label: 'In note by section', icon: 'fa-solid fa-bars-staggered' },
    SECTION_SELECTOR_GAP,
    SECTION_SELECTOR_GAP,
    { id: 'archive', label: 'Image Vault', icon: 'fa-solid fa-box-archive' },
    { id: 'trash', label: 'Trash', icon: 'fa-solid fa-trash-can' },
  ],
}

/**
 * How many notes one page of the Date, Trash and External sections holds: page 1 is
 * notes 1 to 50, page 2 is 51 to 100, and so on. A page scrolls, so the
 * number does not depend on how many cards fit the window.
 */
const NOTES_PER_PAGE = 50
// Find hits shown at once: past this the hit list is paged, so a search that
// matches everywhere (a space, in a novel) never builds thousands of cards.
const FIND_HITS_PER_PAGE = 100

function sanitizeUnfoldedList(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return Array.from(new Set(input.filter((value): value is string => typeof value === 'string' && value.trim().length > 0)))
}


function sanitizeSidebarViewState(value: PersistedSidebarViewState | undefined): SidebarViewState {
  return {
    scrollTop:
      typeof value?.scrollTop === 'number' && Number.isFinite(value.scrollTop)
        ? Math.max(0, Math.round(value.scrollTop))
        : 0,
    page:
      typeof value?.page === 'number' && Number.isFinite(value.page)
        ? Math.max(1, Math.round(value.page))
        : 1,
    unfoldedPrimary: sanitizeUnfoldedList(value?.unfoldedPrimary),
    unfoldedSecondary: sanitizeUnfoldedList(value?.unfoldedSecondary),
  }
}

function createDefaultSidebarViewStateByMode(): SidebarViewStateByMode {
  return {
    date: sanitizeSidebarViewState(undefined),
    category: sanitizeSidebarViewState(undefined),
    archive: sanitizeSidebarViewState(undefined),
    trash: sanitizeSidebarViewState(undefined),
    external: sanitizeSidebarViewState(undefined),
    dashboard: sanitizeSidebarViewState(undefined),
    schedules: sanitizeSidebarViewState(undefined),
    soundstages: sanitizeSidebarViewState(undefined),
    layouts: sanitizeSidebarViewState(undefined),
    keystrokeSounds: sanitizeSidebarViewState(undefined),
    visualizer: sanitizeSidebarViewState(undefined),
    songs: sanitizeSidebarViewState(undefined),
    soundscapes: sanitizeSidebarViewState(undefined),
    find: sanitizeSidebarViewState(undefined),
    options: sanitizeSidebarViewState(undefined),
  }
}

type PrimaryGroup = TagPrimaryGroup<NoteSummary>

function buildHierarchyGroups(notes: NoteSummary[]): PrimaryGroup[] {
  const byTitle = [...notes].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
  return buildTagHierarchy(byTitle, (note) => note.tags)
}

function sanitizeClipboardTitle(raw: string): string {
  const normalized = normalizeInternalText(raw)
  const firstLine = normalized.split('\n').map((line) => line.trim()).find((line) => line.length > 0)
  if (!firstLine) return FALLBACK_NEW_NOTE_TITLE

  const withoutHeadingPrefix = firstLine.replace(/^#+\s*/, '').trim()
  return truncateTitle(withoutHeadingPrefix) || FALLBACK_NEW_NOTE_TITLE
}



function titleFromFileBasename(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^./\\]+$/, '').trim()
  if (!withoutExtension) return FALLBACK_NEW_NOTE_TITLE

  const normalized = withoutExtension.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return normalized || FALLBACK_NEW_NOTE_TITLE
}

function mergeNoteSummaries(previous: NoteSummary[], next: NoteSummary[]): NoteSummary[] {
  const previousById = new Map(previous.map((note) => [note.id, note]))
  const merged: NoteSummary[] = []
  let changed = previous.length !== next.length

  for (let index = 0; index < next.length; index += 1) {
    const nextNote = next[index]
    const existing = previousById.get(nextNote.id)
    const nextCandidate = (existing && existing.hasUnsavedChanges && !nextNote.hasUnsavedChanges && isExternalNote(existing))
      ? { ...nextNote, hasUnsavedChanges: existing.hasUnsavedChanges }
      : nextNote

    if (existing && isSameNoteSummary(existing, nextCandidate)) {
      merged.push(existing)
      if (previous[index] !== existing) {
        changed = true
      }
      continue
    }

    merged.push(nextCandidate)
    changed = true
  }

  return changed ? merged : previous
}


/**
 * A saved font size, or `fallback` for anything that is not one. Only a finite
 * number is accepted, rounded to the slider's step and kept inside its range:
 * the safeguard against a damaged or hand-edited settings file -- a string, a
 * NaN, a size of 400 -- and nothing more. The old discrete size keys ('s',
 * 'm', ...) are no longer migrated; one now falls back like any other bad value.
 */
function resolvePersistedFontSizePx(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(roundEditorFontSizePx(value), EDITOR_FONT_SIZE_MIN_PX, EDITOR_FONT_SIZE_MAX_PX)
  }
  return fallback
}

/** A saved interface scale, with the same safeguard as resolvePersistedFontSizePx. */
function resolvePersistedUiFontScale(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(roundUiFontScale(value), UI_FONT_SCALE_MIN, UI_FONT_SCALE_MAX)
  }
  return fallback
}

/**
 * A saved line-height multiplier, with the same safeguard as
 * resolvePersistedFontSizePx: a finite number, rounded to the slider's step and
 * kept inside its range, or `fallback`. The old discrete spacing keys
 * ('tight', 'cozy', ...) are no longer migrated.
 */
function resolvePersistedLineHeightMultiplier(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(roundLineHeightMultiplier(value), EDITOR_LINE_HEIGHT_MULTIPLIER_MIN, EDITOR_LINE_HEIGHT_MULTIPLIER_MAX)
  }
  return fallback
}

function resolvePersistedViewLetterSpacingEm(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return clamp(roundViewLetterSpacingEm(value), VIEW_LETTER_SPACING_MIN_EM, VIEW_LETTER_SPACING_MAX_EM)
  }
  return fallback
}



// Converts a pixel scroll position (e.g. from the legacy per-note SQLite
// scrollTop column) to an integer line count for storage in
// PersistedViewportState/EditRestoreSnapshot.viewport.
function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function toRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object') {
    return value as Record<string, unknown>
  }
  return {}
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeTextureMaterial(source: unknown, fallback: TextureMaterialSettings): TextureMaterialSettings {
  const record = toRecord(source)
  const color = toRecord(record.color)

  return {
    seed: Math.max(0, Math.round(toFiniteNumber(record.seed, fallback.seed))),
    textureStrength: clamp(toFiniteNumber(record.textureStrength, fallback.textureStrength), 0, 1),
    granularity: clamp(
      Math.round(toFiniteNumber(record.granularity, fallback.granularity)),
      TEXTURE_GRANULARITY_MIN,
      TEXTURE_GRANULARITY_MAX,
    ),
    vSteps: clamp(
      Math.round(toFiniteNumber(record.vSteps, fallback.vSteps)),
      TEXTURE_VSTEPS_MIN,
      TEXTURE_VSTEPS_MAX,
    ),
    color: {
      // Not rounded: a colour target writes the hue its RGB converts to, and a
      // rounded hue comes back as a different RGB, which the link reads as a
      // change from outside and ends (ColorTargetButton).
      h: clamp(toFiniteNumber(color.h, fallback.color.h), 0, 360),
      s: clamp(toFiniteNumber(color.s, fallback.color.s), 0, 1),
      v: clamp(toFiniteNumber(color.v, fallback.color.v), 0, 1),
      a: clamp(toFiniteNumber(color.a, fallback.color.a), 0, 1),
    },
  }
}

function cloneTextureMaterials(source: Partial<TextureMaterialsBySurface> | null | undefined): TextureMaterialsBySurface {
  const record = toRecord(source)
  return {
    appGrid: normalizeTextureMaterial(record.appGrid, DEFAULT_TEXTURE_MATERIALS.appGrid),
    sidebarContent: normalizeTextureMaterial(record.sidebarContent, DEFAULT_TEXTURE_MATERIALS.sidebarContent),
    editorEditText: normalizeTextureMaterial(record.editorEditText, DEFAULT_TEXTURE_MATERIALS.editorEditText),
    editorRenderText: normalizeTextureMaterial(record.editorRenderText, DEFAULT_TEXTURE_MATERIALS.editorRenderText),
  }
}

function cloneTextureMaterial(source: unknown, fallback: TextureMaterialSettings = DEFAULT_TEXTURE_MATERIALS[TEXTURE_FALLBACK_SURFACE]): TextureMaterialSettings {
  return normalizeTextureMaterial(source, fallback)
}

function normalizeLoadoutHighlightColors(source: unknown): HighlightColors {
  const record = toRecord(source)
  const legacySelection = typeof record.selection === 'string' ? record.selection : null
  const legacyTextEmboss = typeof record.textEmboss === 'string' ? record.textEmboss : null

  return {
    caret: typeof record.caret === 'string' ? record.caret : DEFAULT_HIGHLIGHT_COLORS.caret,
    search: typeof record.search === 'string' ? record.search : DEFAULT_HIGHLIGHT_COLORS.search,
    selectionEdit: typeof record.selectionEdit === 'string'
      ? record.selectionEdit
      : (legacySelection ?? DEFAULT_HIGHLIGHT_COLORS.selectionEdit),
    selectionRender: typeof record.selectionRender === 'string'
      ? record.selectionRender
      : (legacySelection ?? DEFAULT_HIGHLIGHT_COLORS.selectionRender),
    textBase: typeof record.textBase === 'string' ? record.textBase : DEFAULT_HIGHLIGHT_COLORS.textBase,
    textEmbossEdit: typeof record.textEmbossEdit === 'string'
      ? record.textEmbossEdit
      : (legacyTextEmboss ?? DEFAULT_HIGHLIGHT_COLORS.textEmbossEdit),
    textEmbossRender: typeof record.textEmbossRender === 'string'
      ? record.textEmbossRender
      : (legacyTextEmboss ?? DEFAULT_HIGHLIGHT_COLORS.textEmbossRender),
    textEmbossUi: typeof record.textEmbossUi === 'string'
      ? record.textEmbossUi
      : (legacyTextEmboss ?? DEFAULT_HIGHLIGHT_COLORS.textEmbossUi),
    background: typeof record.background === 'string' ? record.background : DEFAULT_HIGHLIGHT_COLORS.background,
    topBackground: typeof record.topBackground === 'string' ? record.topBackground : DEFAULT_HIGHLIGHT_COLORS.topBackground,
    bottomBackground: typeof record.bottomBackground === 'string' ? record.bottomBackground : DEFAULT_HIGHLIGHT_COLORS.bottomBackground,
    gridOutline: typeof record.gridOutline === 'string' ? record.gridOutline : DEFAULT_HIGHLIGHT_COLORS.gridOutline,
    grid: typeof record.grid === 'string' ? record.grid : DEFAULT_HIGHLIGHT_COLORS.grid,
    gutterBackground: typeof record.gutterBackground === 'string' ? record.gutterBackground : DEFAULT_HIGHLIGHT_COLORS.gutterBackground,
    immersiveScrollThumb: typeof record.immersiveScrollThumb === 'string' ? record.immersiveScrollThumb : DEFAULT_HIGHLIGHT_COLORS.immersiveScrollThumb,
    flowTrail: typeof record.flowTrail === 'string' ? record.flowTrail : DEFAULT_HIGHLIGHT_COLORS.flowTrail,
    spellCheck: typeof record.spellCheck === 'string' ? record.spellCheck : DEFAULT_HIGHLIGHT_COLORS.spellCheck,
    reviewLine: typeof record.reviewLine === 'string' ? record.reviewLine : DEFAULT_HIGHLIGHT_COLORS.reviewLine,
    warningLine: typeof record.warningLine === 'string' ? record.warningLine : DEFAULT_HIGHLIGHT_COLORS.warningLine,
    lineNumber: typeof record.lineNumber === 'string' ? record.lineNumber : DEFAULT_HIGHLIGHT_COLORS.lineNumber,
    base: typeof record.base === 'string' ? record.base : DEFAULT_HIGHLIGHT_COLORS.base,
    inputFields: typeof record.inputFields === 'string' ? record.inputFields : DEFAULT_HIGHLIGHT_COLORS.inputFields,
    appButtons: typeof record.appButtons === 'string' ? record.appButtons : DEFAULT_HIGHLIGHT_COLORS.appButtons,
    markdownHeadline: typeof record.markdownHeadline === 'string' ? record.markdownHeadline : DEFAULT_HIGHLIGHT_COLORS.markdownHeadline,
    markdownList: typeof record.markdownList === 'string' ? record.markdownList : DEFAULT_HIGHLIGHT_COLORS.markdownList,
    markdownBlockquote: typeof record.markdownBlockquote === 'string' ? record.markdownBlockquote : DEFAULT_HIGHLIGHT_COLORS.markdownBlockquote,
    markdownCode: typeof record.markdownCode === 'string' ? record.markdownCode : DEFAULT_HIGHLIGHT_COLORS.markdownCode,
    markdownChecked: typeof record.markdownChecked === 'string' ? record.markdownChecked : DEFAULT_HIGHLIGHT_COLORS.markdownChecked,
    markdownUnchecked: typeof record.markdownUnchecked === 'string' ? record.markdownUnchecked : DEFAULT_HIGHLIGHT_COLORS.markdownUnchecked,
  }
}

function roundForSignature(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function normalizeTextureMaterialForLoadoutSignature(source: TextureMaterialSettings): TextureMaterialSettings {
  return {
    seed: Math.max(0, Math.round(source.seed)),
    textureStrength: roundForSignature(clamp(source.textureStrength, 0, 1)),
    granularity: clamp(Math.round(source.granularity), TEXTURE_GRANULARITY_MIN, TEXTURE_GRANULARITY_MAX),
    vSteps: clamp(Math.round(source.vSteps), TEXTURE_VSTEPS_MIN, TEXTURE_VSTEPS_MAX),
    color: {
      h: clamp(Math.round(source.color.h), 0, 360),
      s: roundForSignature(clamp(source.color.s, 0, 1)),
      v: roundForSignature(clamp(source.color.v, 0, 1)),
      a: roundForSignature(clamp(source.color.a, 0, 1)),
    },
  }
}

function normalizeUiLoadoutForSignature(loadout: unknown): UiLayoutLoadout {
  const source = toRecord(loadout)
  const normalizedTextureMaterials = cloneTextureMaterials(source.textureMaterials as Partial<TextureMaterialsBySurface> | null | undefined)
  const normalizedHighlightColors = normalizeLoadoutHighlightColors(source.highlightColors)

  const darkMode = source.darkMode === 'none' || source.darkMode === 'mono' || source.darkMode === 'red' || source.darkMode === 'dusk' || source.darkMode === 'neon' || source.darkMode === 'matrix'
    ? source.darkMode
    : 'none'

  return {
    borderRadiusRegularPx: clamp(
      Math.round(toFiniteNumber(source.borderRadiusRegularPx, DEFAULT_BORDER_RADIUS_REGULAR_PX)),
      BORDER_RADIUS_REGULAR_MIN_PX,
      BORDER_RADIUS_REGULAR_MAX_PX,
    ),
    spacingRegularPx: clamp(
      Math.round(toFiniteNumber(source.spacingRegularPx, DEFAULT_SPACING_REGULAR_PX)),
      SPACING_REGULAR_MIN_PX,
      SPACING_REGULAR_MAX_PX,
    ),
    borderAlphaPercent: clamp(
      Math.round(toFiniteNumber(source.borderAlphaPercent, DEFAULT_BORDER_ALPHA_PERCENT)),
      BORDER_ALPHA_PERCENT_MIN,
      BORDER_ALPHA_PERCENT_MAX,
    ),
    boxShadowAlphaPercent: clamp(
      Math.round(toFiniteNumber(source.boxShadowAlphaPercent, DEFAULT_BOX_SHADOW_ALPHA_PERCENT)),
      BOX_SHADOW_ALPHA_PERCENT_MIN,
      BOX_SHADOW_ALPHA_PERCENT_MAX,
    ),
    glaze: sanitizeGlazeSettings(source.glaze, DEFAULT_GLAZE_SETTINGS),
    boxBevel: sanitizeBoxBevel(source.boxBevel),
    darkMode,
    filterInvert: clamp(toFiniteNumber(source.filterInvert, 0), 0, 1),
    filterSepia: clamp(toFiniteNumber(source.filterSepia, 0), 0, 1),
    filterHueRotate: clamp(toFiniteNumber(source.filterHueRotate, 0), 0, 360),
    filterBrightness: clamp(toFiniteNumber(source.filterBrightness, 1), 0, 2),
    filterContrast: clamp(toFiniteNumber(source.filterContrast, 1), 0, 2),
    filterSaturate: clamp(toFiniteNumber(source.filterSaturate, 0.5), 0, 1),
    filterColorize: clamp(toFiniteNumber(source.filterColorize, 0), 0, 1),
    filterColorizeHue: typeof source.filterColorizeHue === 'number' && Number.isFinite(source.filterColorizeHue)
      ? clamp(source.filterColorizeHue, 0, 360)
      : 0,
    highlightColors: normalizedHighlightColors,
    editorTextColors: {
      editorEditText: typeof source.editorTextColors === 'object' && source.editorTextColors !== null && typeof (source.editorTextColors as Record<string, unknown>).editorEditText === 'string'
        ? String((source.editorTextColors as Record<string, unknown>).editorEditText)
        : DEFAULT_EDITOR_TEXT_COLORS.editorEditText,
      editorRenderText: typeof source.editorTextColors === 'object' && source.editorTextColors !== null && typeof (source.editorTextColors as Record<string, unknown>).editorRenderText === 'string'
        ? String((source.editorTextColors as Record<string, unknown>).editorRenderText)
        : DEFAULT_EDITOR_TEXT_COLORS.editorRenderText,
    },
    textureMaterials: {
      appGrid: normalizeTextureMaterialForLoadoutSignature(normalizedTextureMaterials.appGrid),
      sidebarContent: normalizeTextureMaterialForLoadoutSignature(normalizedTextureMaterials.sidebarContent),
      editorEditText: normalizeTextureMaterialForLoadoutSignature(normalizedTextureMaterials.editorEditText),
      editorRenderText: normalizeTextureMaterialForLoadoutSignature(normalizedTextureMaterials.editorRenderText),
    },
    cursorDotColor: typeof source.cursorDotColor === 'string' ? source.cursorDotColor : DEFAULT_CUSTOM_CURSOR_SETTINGS.dotColor,
    cursorCenterColor: typeof source.cursorCenterColor === 'string' ? source.cursorCenterColor : DEFAULT_CUSTOM_CURSOR_SETTINGS.centerColor,
    cursorTrailColor: typeof source.cursorTrailColor === 'string' ? source.cursorTrailColor : DEFAULT_CUSTOM_CURSOR_SETTINGS.trailColor,
    cursorDotCount: clamp(toFiniteNumber(source.cursorDotCount, DEFAULT_CUSTOM_CURSOR_SETTINGS.dotCount), CURSOR_DOT_COUNT_MIN, CURSOR_DOT_COUNT_MAX),
    cursorRadiusPx: clamp(toFiniteNumber(source.cursorRadiusPx, DEFAULT_CUSTOM_CURSOR_SETTINGS.radiusPx), CURSOR_RADIUS_MIN_PX, CURSOR_RADIUS_MAX_PX),
    cursorSpinHz: roundForSignature(clamp(toFiniteNumber(source.cursorSpinHz, DEFAULT_CUSTOM_CURSOR_SETTINGS.spinHz), CURSOR_SPIN_HZ_MIN, CURSOR_SPIN_HZ_MAX)),
    cursorTrailThicknessPx: clamp(toFiniteNumber(source.cursorTrailThicknessPx, DEFAULT_CUSTOM_CURSOR_SETTINGS.trailThicknessPx), CURSOR_TRAIL_THICKNESS_MIN_PX, CURSOR_TRAIL_THICKNESS_MAX_PX),
    cursorTrailFadeMs: clamp(toFiniteNumber(source.cursorTrailFadeMs, DEFAULT_CUSTOM_CURSOR_SETTINGS.trailFadeMs), CURSOR_TRAIL_FADE_MIN_MS, CURSOR_TRAIL_FADE_MAX_MS),
    cursorDotSizePx: clamp(toFiniteNumber(source.cursorDotSizePx, DEFAULT_CUSTOM_CURSOR_SETTINGS.dotSizePx), CURSOR_DOT_SIZE_MIN_PX, CURSOR_DOT_SIZE_MAX_PX),
    cursorCenterSizePx: clamp(toFiniteNumber(source.cursorCenterSizePx, DEFAULT_CUSTOM_CURSOR_SETTINGS.centerSizePx), CURSOR_CENTER_SIZE_MIN_PX, CURSOR_CENTER_SIZE_MAX_PX),
    cursorHaloColor: typeof source.cursorHaloColor === 'string' ? source.cursorHaloColor : DEFAULT_CUSTOM_CURSOR_SETTINGS.haloColor,
    cursorHaloRadiusPx: clamp(toFiniteNumber(source.cursorHaloRadiusPx, DEFAULT_CUSTOM_CURSOR_SETTINGS.haloRadiusPx), CURSOR_HALO_RADIUS_MIN_PX, CURSOR_HALO_RADIUS_MAX_PX),
    cursorHaloFalloff: clamp(toFiniteNumber(source.cursorHaloFalloff, DEFAULT_CUSTOM_CURSOR_SETTINGS.haloFalloff), CURSOR_HALO_FALLOFF_MIN, CURSOR_HALO_FALLOFF_MAX),
    cursorPulseMagnitude: roundForSignature(clamp(toFiniteNumber(source.cursorPulseMagnitude, DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseMagnitude), CURSOR_PULSE_MAGNITUDE_MIN, CURSOR_PULSE_MAGNITUDE_MAX)),
    cursorPulseHz: roundForSignature(clamp(toFiniteNumber(source.cursorPulseHz, DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseHz), CURSOR_PULSE_HZ_MIN, CURSOR_PULSE_HZ_MAX)),
    cursorClickRamp: roundForSignature(clamp(toFiniteNumber(source.cursorClickRamp, DEFAULT_CUSTOM_CURSOR_SETTINGS.clickRamp), CURSOR_CLICK_RAMP_MIN, CURSOR_CLICK_RAMP_MAX)),
    cursorClickSkew: roundForSignature(clamp(toFiniteNumber(source.cursorClickSkew, DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSkew), CURSOR_CLICK_SKEW_MIN, CURSOR_CLICK_SKEW_MAX)),
    cursorClickSpeedX: roundForSignature(clamp(toFiniteNumber(source.cursorClickSpeedX, DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSpeedX), CURSOR_CLICK_SPEED_X_MIN, CURSOR_CLICK_SPEED_X_MAX)),
    cursorClickMaxSpeed: roundForSignature(clamp(toFiniteNumber(source.cursorClickMaxSpeed, DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMaxSpeed), CURSOR_CLICK_MAX_SPEED_MIN, CURSOR_CLICK_MAX_SPEED_MAX)),
    cursorClickMinHoldMs: roundForSignature(clamp(toFiniteNumber(source.cursorClickMinHoldMs, DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMinHoldMs), CURSOR_CLICK_MIN_HOLD_MIN_MS, CURSOR_CLICK_MIN_HOLD_MAX_MS)),
    cursorClickBalance: roundForSignature(clamp(toFiniteNumber(source.cursorClickBalance, DEFAULT_CUSTOM_CURSOR_SETTINGS.clickBalance), CURSOR_CLICK_BALANCE_MIN, CURSOR_CLICK_BALANCE_MAX)),
    caretSizeDeviationPx: clamp(Math.round(toFiniteNumber(source.caretSizeDeviationPx, DEFAULT_CARET_SETTINGS.sizeDeviationPx)), CARET_SIZE_DEVIATION_MIN_PX, CARET_SIZE_DEVIATION_MAX_PX),
    caretOutlineWidthPx: clamp(Math.round(toFiniteNumber(source.caretOutlineWidthPx, DEFAULT_CARET_SETTINGS.outlineWidthPx)), CARET_OUTLINE_WIDTH_MIN_PX, CARET_OUTLINE_WIDTH_MAX_PX),
    caretOutlineColor: typeof source.caretOutlineColor === 'string' ? source.caretOutlineColor : DEFAULT_CARET_SETTINGS.outlineColor,
    caretHaloSpreadPx: clamp(Math.round(toFiniteNumber(source.caretHaloSpreadPx, DEFAULT_CARET_SETTINGS.haloSpreadPx)), CARET_HALO_SPREAD_MIN_PX, CARET_HALO_SPREAD_MAX_PX),
    caretHaloBlurPx: clamp(Math.round(toFiniteNumber(source.caretHaloBlurPx, DEFAULT_CARET_SETTINGS.haloBlurPx)), CARET_HALO_BLUR_MIN_PX, CARET_HALO_BLUR_MAX_PX),
    caretHaloColor: typeof source.caretHaloColor === 'string' ? source.caretHaloColor : DEFAULT_CARET_SETTINGS.haloColor,
    visualizerColors: sanitizeVisualizerColors(source.visualizerColors, toFiniteNumber(source.filterInvert, 0) > 0.5, source.visualizer),
  }
}

function buildUiLoadoutSignature(loadout: UiLayoutLoadout): string {
  return stableStringify(normalizeUiLoadoutForSignature(loadout))
}


function formatCreatedDate(timestampMs: number): string {
  const date = new Date(timestampMs)
  const day = pad2(date.getDate())
  const month = date.toLocaleString(undefined, { month: 'long' })
  const year2 = String(date.getFullYear()).slice(-2)
  return `${day} ${month} ${year2}`
}

function monthsBetween(from: Date, to: Date): number {
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth())
  if (to.getDate() < from.getDate()) {
    months -= 1
  }
  return Math.max(0, months)
}

type ModifiedDateInfo =
  | { kind: 'time'; text: string }
  | { kind: 'relative'; text: string }
  | { kind: 'year'; text: string }

function getModifiedDateInfo(timestampMs: number, nowMs: number = Date.now()): ModifiedDateInfo {
  const date = new Date(timestampMs)
  const now = new Date(nowMs)

  const isSameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()

  if (isSameDay) {
    const hours = pad2(date.getHours())
    const minutes = pad2(date.getMinutes())
    return { kind: 'time', text: `${hours}:${minutes}` }
  }

  const diffMs = now.getTime() - date.getTime()
  const hoursPassed = diffMs / (60 * 60 * 1000)
  if (hoursPassed <= 48) {
    return { kind: 'relative', text: `${Math.floor(hoursPassed)}h` }
  }

  const daysPassed = diffMs / (24 * 60 * 60 * 1000)
  if (daysPassed <= 45) {
    return { kind: 'relative', text: `${Math.floor(daysPassed)}d` }
  }

  const monthsPassed = monthsBetween(date, now)
  const isSameYear = date.getFullYear() === now.getFullYear()
  if (monthsPassed > 6 && !isSameYear) {
    return { kind: 'year', text: `${date.getFullYear()}` }
  }

  return { kind: 'relative', text: `${monthsPassed}m` }
}

function ModifiedDateLabel({ timestampMs }: { timestampMs: number }) {
  const info = getModifiedDateInfo(timestampMs)
  return (
    <span className="note-list-modified">
      <span className="fa-solid fa-pen-to-square note-list-modified-icon" aria-hidden="true" />
      {info.kind === 'year' ? <span className="note-list-modified-suffix">in</span> : null}
      <span className="note-list-modified-value">{info.text}</span>
      {info.kind === 'relative' ? <span className="note-list-modified-suffix">ago</span> : null}
    </span>
  )
}

/**
 * What a note row can do, the same five callbacks for every row of every
 * section: stable for the app's life (they reach the active slot when
 * called), so a memoized row never redraws for them.
 */
type NoteRowActions = {
  save: (noteId: string) => void
  close: (noteId: string) => void
  archive: (noteId: string) => void
  trash: (noteId: string) => void
  restore: (noteId: string) => void
}

/**
 * A note row's hover actions (packages/interaction/HoverActions.tsx), by the note's
 * state. A note from a file is saved or closed; a trashed note is restored,
 * archived or deleted for good; an archived one restored or trashed; any
 * other archived or trashed. Chapters are archived and trashed from the
 * chapter bar, so a chapter shown in a list (search) has nothing here; one
 * already detached into the Trash or the Archive can be brought back, and
 * from the Trash also archived (unless its parent is gone or trashed: it
 * would have no row to be archived under) or deleted for good.
 */
function noteRowActionList(note: NoteSummary, actions: NoteRowActions, isModified: boolean, isFileConflict: boolean, isChapterParentUnavailable: boolean): HoverAction[] {
  const id = note.id
  const isChapter = Boolean(note.chapterOnly)
  if (isExternalNote(note)) {
    return [
      ...(isModified ? [{
        icon: 'fa-floppy-disk',
        label: isFileConflict ? 'Save, overwriting the file that changed on disk (its version is on the Timeline)' : 'Save to the file',
        onHold: () => actions.save(id),
      }] : []),
      { icon: 'fa-xmark', label: 'Close without saving', onHold: () => actions.close(id) },
    ]
  }
  const restore: HoverAction = { icon: 'fa-rotate-left', label: 'Restore', onHold: () => actions.restore(id) }
  const archive: HoverAction = { icon: 'fa-box-archive', label: 'Archive', onHold: () => actions.archive(id) }
  if (isDeletedNote(note)) {
    return [
      restore,
      ...(isChapter && isChapterParentUnavailable ? [] : [archive]),
      { icon: 'fa-trash-can', label: 'Delete for good', onHold: () => actions.trash(id) },
    ]
  }
  const trash: HoverAction = { icon: 'fa-trash-can', label: 'Put in the trash', onHold: () => actions.trash(id) }
  if (isArchivedNote(note)) return isChapter ? [restore] : [restore, trash]
  return isChapter ? [] : [archive, trash]
}

type NoteListItemProps = {
  note: NoteSummary
  isActive: boolean
  isModified?: boolean
  /** The note's file changed on disk while it held edits of its own (src/shared/externalFileReconcile.ts's `conflict`): a save overwrites that version, which is on the Timeline. */
  isFileConflict?: boolean
  onSelect: (noteId: string) => void
  actions: NoteRowActions
  variant?: 'default' | 'tree'
  /** Set for a chapter (surfaced via search, or -- now that a chapter can carry its own 'archived'/'deleted' protected tag -- via trash/archive): the parent's own title, shown in the meta-left slot as "$ <parent title>" in place of the created-date/assignedId a regular note shows there, since a bare date is far less useful than knowing which note this chapter belongs to. */
  chapterParentTitle?: string
  /** Archive tree only: an archived chapter row nested under its non-self-archived parent's fold-out (see CategoryTreeView) -- indented an extra 2*var(--spacing-large) so it visibly reads as a child of the row above it. */
  isArchiveFoldOutChapter?: boolean
  /** Set only for a chapter row: true when this chapter's parent is itself gone or in Trash, so archiving the chapter would file it under a parent the Archive tree can't show. */
  isChapterParentUnavailable?: boolean
}

/**
 * A note in a list. The flat cards (Date, External, Trash, Find) show the
 * title over the created date or id and the modified time; the tree cards
 * (Category, Archive) the title with the modified time at the row's right
 * end. Either way the modified time gives way to the note's actions while
 * the card is hovered (`noteRowActionList`).
 */
const NoteListItem = memo(function NoteListItem({
  note,
  isActive,
  isModified = false,
  isFileConflict = false,
  onSelect,
  actions,
  variant = 'default',
  chapterParentTitle,
  isArchiveFoldOutChapter = false,
  isChapterParentUnavailable = false,
}: NoteListItemProps) {
  const isTreeVariant = variant === 'tree'
  const createdDate = isTreeVariant ? '' : formatCreatedDate(note.createdAtMs)

  const handleSelect = useCallback(() => onSelect(note.id), [note.id, onSelect])

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    // Plain Enter/Space only: a modified combo is an app-wide shortcut (Ctrl+Space
    // toggles the sidebar), and claiming it here would open this note instead --
    // this handler runs before App's window-level one, which skips handled keys.
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(note.id)
    }
  }, [note.id, onSelect])

  const isExternal = isExternalNote(note)
  const isChapter = note.chapterOnly
  // A chapter's own title is never useful on its own out of its parent's
  // context, so it's always prefixed to read as "a chapter, not a note" --
  // resolveIdentityLabel is the same rule the chapter bar's own pill uses
  // (assigned chapterId, or a live-derived snippet from its own content),
  // so a chapter reads identically here and there. note.title itself is
  // useless for this: titleFromText (noteLifecycleService.ts) only ever
  // recognizes a level-1 `# ` heading, while chapters use `## `, so a
  // chapter's own note.title is always literally "Missing title".
  const displayTitle = isExternal
    ? note.fileName
    : isChapter
      ? formatIdWithSigil(resolveIdentityLabel(note.chapterId, note.leadLine, 'chapter').text, '§')
      : note.title
  const noteListMetaKind = getNoteListMetaKind(note)
  // The meta-left slot shows which note this chapter belongs to instead of
  // its created date (see chapterParentTitle's own doc comment for why) --
  // falls back to the date only in the unexpected case its parent's own
  // title couldn't be resolved (e.g. the parent itself no longer exists).
  const chapterMetadataText = isChapter
    ? `$ ${chapterParentTitle ?? createdDate}`
    : null

  const handleDragStart = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.setData(NOTE_DRAG_MIME_TYPE, serializeNoteDragPayload({ noteId: note.id, sourceSectionId: null }))
  }, [note.id])

  const rowActions = useMemo(
    () => noteRowActionList(note, actions, isModified, isFileConflict, isChapterParentUnavailable),
    [note, actions, isModified, isFileConflict, isChapterParentUnavailable],
  )
  // A tree card's one row swaps its modified time for the actions on hover;
  // a big card keeps the time in its meta row and shows the actions at the
  // end of its title row instead (top right, where the hand goes first).
  const modifiedLabel = <ModifiedDateLabel timestampMs={note.updatedAtMs} />

  return (
    <div
      className={`note-list-item${isActive ? ' is-active' : ''}${isTreeVariant ? ' is-tree-card' : ''}${isModified ? ' is-modified' : ''}${isExternal ? ' is-external' : ''}${isArchiveFoldOutChapter ? ' is-archive-fold-out-chapter' : ''}`}
      data-note-id={note.id}
      role="option"
      aria-selected={isActive}
      data-drag-source=""
      data-hover-host=""
      onPointerDown={armPointerDrag}
      onDragStart={handleDragStart}
      onClick={handleSelect}
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      {isTreeVariant ? (
        <div className="note-list-content">
          <div className="note-list-meta-row note-tree-card-row">
            <span className="note-list-title">{displayTitle || 'Untitled'}</span>
            <span className="note-list-meta-right"><HoverActions rest={modifiedLabel} actions={rowActions} /></span>
          </div>
        </div>
      ) : (
        <div className="note-list-columns">
          <div className="note-list-column note-list-column-primary">
            <div className="note-list-content">
              <div className="note-list-title-row">
                <div className="note-list-title">{displayTitle || 'Untitled'}</div>
                <HoverActions rest={null} actions={rowActions} />
              </div>
              <div className="note-list-meta-row">
                <span className="note-list-meta-left">
                  {chapterMetadataText ?? (noteListMetaKind === 'id' ? formatIdWithSigil(note.assignedId, '$') : createdDate)}
                </span>
                <span className="note-list-meta-right">{modifiedLabel}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
})

type CategoryTreeViewProps = {
  groups: PrimaryGroup[]
  activeNoteId: string | null
  persistedUnfoldedPrimary: string[]
  persistedUnfoldedSecondary: string[]
  onCollapseChange: (next: { unfoldedPrimary: string[]; unfoldedSecondary: string[] }) => void
  onSelect: (noteId: string) => void
  actions: NoteRowActions
  /** Archive mode only: a non-self-archived parent's own archived chapters, keyed by parent note id -- see App.tsx's own doc comment on the memo that builds this. Undefined in Category mode, where chapters never appear at all. */
  archivedChaptersByParentId?: Map<string, NoteSummary[]>
}

const CategoryTreeView = memo(function CategoryTreeView({
  groups,
  activeNoteId,
  persistedUnfoldedPrimary,
  persistedUnfoldedSecondary,
  onCollapseChange,
  onSelect,
  actions,
  archivedChaptersByParentId,
}: CategoryTreeViewProps) {
  // Which non-self-archived parent rows currently have their own archived
  // chapters folded open -- purely transient UI state (see the "pure
  // fold-out" rule in the doc comment on the renderItem below),
  // deliberately not persisted app state: it resets to fully collapsed on
  // every fresh visit to the Archive tree, same as it would if this were
  // simply never remembered.
  const [expandedArchiveParentIds, setExpandedArchiveParentIds] = useState<Set<string>>(() => new Set())
  const toggleArchivedChaptersFold = useCallback((parentNoteId: string) => {
    setExpandedArchiveParentIds((previous) => {
      const next = new Set(previous)
      if (next.has(parentNoteId)) {
        next.delete(parentNoteId)
      } else {
        next.add(parentNoteId)
      }
      return next
    })
  }, [])

  const renderItem = useCallback((note: NoteSummary) => {
                    // A parent that's here purely because of its own
                    // archived chapters (not itself archived) is a pure
                    // fold-out toggle -- clicking it never opens the
                    // editor, only shows/hides its own archived chapters
                    // indented beneath it. A self-archived parent behaves
                    // exactly like any other note row: click opens it (its
                    // chapter bar shows every chapter regardless of
                    // archived status -- see useNoteChapters.ts's virtual
                    // merge), and it never gets a fold-out of its own here.
                    const archivedChapters = archivedChaptersByParentId?.get(note.id)
                    const isFoldOutParent = Boolean(archivedChapters?.length) && !isArchivedNote(note)
                    const isExpanded = isFoldOutParent && expandedArchiveParentIds.has(note.id)
                    return (
                      <Fragment key={note.id}>
                        <NoteListItem
                          note={note}
                          isActive={note.id === activeNoteId}
                          onSelect={isFoldOutParent ? () => toggleArchivedChaptersFold(note.id) : onSelect}
                          actions={actions}
                          variant="tree"
                        />
                        {isExpanded ? archivedChapters!.map((chapter) => (
                          <NoteListItem
                            key={chapter.id}
                            note={chapter}
                            isActive={chapter.id === activeNoteId}
                            onSelect={onSelect}
                            actions={actions}
                            variant="tree"
                            chapterParentTitle={note.title}
                            isArchiveFoldOutChapter
                          />
                        )) : null}
                      </Fragment>
                    )
  }, [activeNoteId, actions, archivedChaptersByParentId, expandedArchiveParentIds, onSelect, toggleArchivedChaptersFold])

  // The Category and Archive trees start with every section and divider
  // folded, so what they remember is what the reader unfolded.
  const folds = useMemo(() => ({ primary: persistedUnfoldedPrimary, secondary: persistedUnfoldedSecondary }), [persistedUnfoldedPrimary, persistedUnfoldedSecondary])
  const onFoldsChange = useCallback((next: CategoryTreeFolds) => onCollapseChange({ unfoldedPrimary: next.primary, unfoldedSecondary: next.secondary }), [onCollapseChange])

  return (
    <CategoryTree
      groups={groups}
      renderItem={renderItem}
      startsFolded
      folds={folds}
      onFoldsChange={onFoldsChange}
      emptyLabel="No notes available for this category view."
      ariaLabel="Category tree"
    />
  )
})


function compareNewestFirst(a: NoteSummary, b: NoteSummary): number {
  return b.updatedAtMs - a.updatedAtMs
}

function App() {
  useWindowDragRegion()

  // Off unless localStorage['thockdown:debug-focus'] === '1'; attaches nothing
  // otherwise. See src/dev/focusDiagnostics.ts for what it traces and why.
  useEffect(() => { installFocusDiagnostics() }, [])

  const appShellRef = useRef<HTMLDivElement | null>(null)
  const windowControlsGridRef = useRef<HTMLElement | null>(null)
  const sidebarContentRef = useRef<HTMLDivElement | null>(null)
  const optionsContentRef = useRef<HTMLDivElement | null>(null)
  const sidebarSearchInputRef = useRef<HTMLInputElement | null>(null)
  const documentReplaceInputRef = useRef<HTMLInputElement | null>(null)
  const glazeLinearSeedInputRef = useRef<HTMLInputElement | null>(null)
  const glazeRadialSeedInputRef = useRef<HTMLInputElement | null>(null)
  const [notes, setNoteSummaries] = useState<NoteSummary[]>([])
  /**
   * Every listed note's content, by id -- kept out of `notes` itself, which is
   * React state (see shared/noteContentStore.ts). Written only by `setNotes`
   * below, read through `readNoteContent`. What it holds is as current as the
   * last summary the main process sent for that note, or the text the
   * renderer itself last saved (`withSavedNote`: a save returns no content).
   */
  const noteContentByIdRef = useRef(new Map<string, string>())
  const setNotes = useCallback((next: SetStateAction<NoteSummary[]>) => {
    setNoteSummaries((previous) => {
      const entries = typeof next === 'function' ? next(previous) : next
      return entries === previous ? previous : keepIfUnchanged(adoptNoteSummaries(entries, noteContentByIdRef.current), previous)
    })
  }, [])
  const readNoteContent = useCallback((noteId: string) => noteContentByIdRef.current.get(noteId) ?? '', [])
  /**
   * Every open note's document, shared by all slots: the text of a note while
   * any slot shows it, and the one place it is written from
   * (editorSection/noteDocumentStore.ts). `persist` writes a change no slot
   * made -- a chapter merged into a note, an image renamed in it.
   */
  const [noteDocuments] = useState(() => createNoteDocumentStore({
    persist: async (noteId, text) => {
      if (!window.thockdownNotes) return
      const saved = await window.thockdownNotes.saveNote({ id: noteId, text })
      setNotes((previous) => withSavedNote(previous, saved, text))
    },
  }))
  /**
   * Counts note listings asked for and deletions announced. A listing's
   * result is merged only if nothing was asked or deleted after it was
   * requested: two refreshes in flight can answer out of order, and a
   * listing taken before a deletion re-adds the deleted note.
   */
  const noteListingEpochRef = useRef(0)
  // A deleted note is let go of wherever it is open, however it was deleted
  // (a purge, a chapter merged away, a parent taking its chapters with it, an
  // empty Open Items chapter removed by a save) -- and that includes the
  // notes list: a caller that refreshes the list after its own delete covers
  // only its own delete, and every path that did not left a sidebar entry
  // pointing at no note (the main process also announces an id it was asked
  // to load and does not have, so an entry gone stale any other way heals on
  // the first press).
  useEffect(() => window.thockdownNotes?.onNoteDeleted((payload) => {
    noteListingEpochRef.current += 1
    noteDocuments.remove(payload.id)
    setNotes((previous) => (previous.some((note) => note.id === payload.id)
      ? previous.filter((note) => note.id !== payload.id)
      : previous))
  }), [noteDocuments, setNotes])
  const notesRef = useRef<NoteSummary[]>([])
  const [noteTransitionLockRef] = useState(createTransitionLock)

  useEffect(() => {
    notesRef.current = notes
  }, [notes])

  // A chapter the main process made by itself (the Open Items a save calls
  // for, a contents chapter) is a note the list does not have yet, and the
  // chapter bar shows none it cannot find there. A change the reader asked
  // for lists the notes itself while it holds the lock, so it is waited for
  // rather than listed twice; a note not listed itself is on its way in with
  // its chapters.
  useEffect(() => chapterLists.subscribe((parentNoteId) => {
    const isMissingOne = () => {
      const noteIds = new Set(notesRef.current.map((note) => note.id))
      return parentNoteId !== null && noteIds.has(parentNoteId)
        && Boolean(chapterLists.of(parentNoteId)?.some((chapter) => !noteIds.has(chapter.chapterNoteId)))
    }
    if (!isMissingOne()) return
    void noteTransitionLockRef.whenLetGo().then(() => {
      if (isMissingOne()) void refreshNotesRef.current()
    })
  }), [noteTransitionLockRef])
  const [searchQuery, setSearchQuery] = useState('')
  // The options panel's own search term, kept apart from the note search so
  // that leaving the options for a note list (and coming back) costs neither.
  const [optionsSearchQuery, setOptionsSearchQuery] = useState('')
  // The dictionary view's filter (sidebar/DictionaryPanel.tsx), kept apart from the options' own.
  const [dictionarySearchQuery, setDictionarySearchQuery] = useState('')
  // The Music Library's song filter: what the search field holds while the
  // Songs view is up, separate from the note search's and not kept across a
  // restart.
  const [songsSearchQuery, setSongsSearchQuery] = useState('')
  const [soundscapesSearchQuery, setSoundscapesSearchQuery] = useState('')
  const [optionsSection, setOptionsSection] = useState<OptionsSectionId>(DEFAULT_OPTIONS_SECTION)
  // Which preset subsection of Options is unfolded, if any: its dock shows
  // while it is. Kept here rather than in the fold, so the subsection is
  // still open when the panel comes back from the icon picker.
  const [openPresetSubsection, setOpenPresetSubsection] = useState<PresetSubsectionId | null>(null)
  const [musicSetListGrouping, setMusicSetListGrouping] = useState<MusicSetListGrouping>(DEFAULT_MUSIC_SET_LIST_GROUPING)
  const musicLibrarySlot = useSyncExternalStore(subscribeMusicLibrarySlot, readMusicLibrarySlot)
  // Whether the options panel's Colors section is open, which docks its colour picker below the sidebar.
  const [isColorsSectionOpen, setIsColorsSectionOpen] = useState(false)
  // The find options last set in any slot (useDocumentFind's toggles),
  // reported up by the sections. State rather than a ref so that a toggle
  // changes buildMenuStateSnapshot and the debounced save follows it.
  const [documentFindOptions, setDocumentFindOptions] = useState({ caseSensitive: false, wholeWord: false })
  const [restoredDocumentFindCaseSensitive, setRestoredDocumentFindCaseSensitive] = useState<boolean | null>(null)
  const [restoredDocumentFindWholeWord, setRestoredDocumentFindWholeWord] = useState<boolean | null>(null)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [isExportingMd, setIsExportingMd] = useState(false)
  const [exportFolder, setExportFolder] = useState<string | null>(null)
  // Which features exist at all (shared/features.ts): the toggle bar at the
  // top of Options. Each consumer below reads its own flag and tears its
  // feature down when it is off.
  const [features, setFeatures] = useState<FeatureToggles>(DEFAULT_FEATURE_TOGGLES)
  const spellCheckEnabled = features.spellCheck
  const toggleSpellCheck = useCallback(() => setFeatures((previous) => ({ ...previous, spellCheck: !previous.spellCheck })), [])
  const [spellCheckDictionaries, setSpellCheckDictionaries] = useState<string[]>(() => [...DEFAULT_SPELL_CHECK_DICTIONARIES])
  // The spell checker (spellCheck/spellCheckClient.ts) is one per window;
  // it loads nothing until an editor first asks, so this costs nothing while
  // spell checking is off.
  useEffect(() => {
    spellCheckClient.setActiveDictionaries(spellCheckDictionaries)
  }, [spellCheckDictionaries])
  // A dictionary created or installed is made to be used, so it starts out
  // active; one deleted leaves the active list. Judged against the list as it
  // was last seen, from the first listing the main process gave on.
  const { dictionaries: spellCheckDictionaryList, listed: spellCheckDictionariesListed } = useSyncExternalStore(subscribeDictionaries, readDictionaries)
  const seenDictionaryIdsRef = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!spellCheckDictionariesListed) return
    const ids = new Set(spellCheckDictionaryList.map((entry) => entry.id))
    const seen = seenDictionaryIdsRef.current
    seenDictionaryIdsRef.current = ids
    if (seen === null) return
    const added = [...ids].filter((id) => !seen.has(id))
    const removed = [...seen].filter((id) => !ids.has(id))
    if (added.length === 0 && removed.length === 0) return
    setSpellCheckDictionaries((previous) => [...previous.filter((id) => !removed.includes(id)), ...added.filter((id) => !previous.includes(id))])
  }, [spellCheckDictionaryList, spellCheckDictionariesListed])
  const [typingTrailSettings, setTypingTrailSettings] = useState<TypingTrailSettings>(DEFAULT_TYPING_TRAIL_SETTINGS)
  useEffect(() => {
    typingTrail.configure(typingTrailSettings)
  }, [typingTrailSettings])
  // Every change is persisted at once, through the one sanctioned path (see
  // persistMenuStateNowRef). An effect rather than a call in the setter, so
  // the snapshot is built from the render that already holds the new value.
  const [beatSettings, setBeatSettings] = useState<BeatSettings>(DEFAULT_BEAT_SETTINGS)
  // Global, not the layout's: how flashing elements (the caret's blink) flash,
  // and the presets of its shape (shared/flashing.ts). Soundkeeper > Visualization >
  // Caret Pulse.
  const [flashMatching, setFlashMatching] = useState(FLASH_MATCHING_DEFAULT)
  // Global: Options > Tools > Tooltips (shared/tooltipSettings.ts).
  const [tooltipSettings, setTooltipSettings] = useState<TooltipSettings>(DEFAULT_TOOLTIP_SETTINGS)
  const [flashShapePreferences, setFlashShapePreferences] = useState<FlashShapePreferences>(DEFAULT_FLASH_SHAPE_PREFERENCES)
  // The live shape IS the active preset's; an edit is written into it.
  const flashing = useMemo<FlashingSettings>(
    () => ({ ...activePreset(FLASH_SHAPE_KIND, flashShapePreferences).settings, matching: flashMatching }),
    [flashShapePreferences, flashMatching],
  )
  const editFlashShape = useCallback((patch: Partial<FlashShape>) => {
    setFlashShapePreferences((previous) => editActivePreset(FLASH_SHAPE_KIND, previous, { ...activePreset(FLASH_SHAPE_KIND, previous).settings, ...patch }))
  }, [])
  // One cycle sampled once per change of the curve: the free cycle's keyframes and the matched clock both read it.
  const flashCycleLevels = useMemo(() => flashLevels(flashing.curve), [flashing.curve])
  const flashCyclesPerBeat = FLASH_MATCHINGS[flashing.matching].cyclesPerBeat
  const flashClock = useMemo(
    () => (flashCyclesPerBeat > 0 ? { levels: flashCycleLevels, cyclesPerBeat: flashCyclesPerBeat } : null),
    [flashCycleLevels, flashCyclesPerBeat],
  )
  // Speed reading's settings: pushed to the session's store on every change,
  // and a session's own change (its words per minute, from the arrow keys)
  // handed back once when it ends.
  const [speedReadingSettings, setSpeedReadingSettings] = useState<SpeedReadingSettings>(DEFAULT_SPEED_READING_SETTINGS)
  useEffect(() => {
    applySpeedReadingSettings(speedReadingSettings)
  }, [speedReadingSettings])
  useEffect(() => onSpeedReadingSettingsCommit(setSpeedReadingSettings), [])
  useEffect(() => {
    void persistMenuStateNowRef.current()
  }, [typingTrailSettings, beatSettings, speedReadingSettings, features])
  const customCursorEnabled = features.customCursor
  const toggleFeature = useCallback((id: FeatureId) => setFeatures((previous) => ({ ...previous, [id]: !previous[id] })), [])
  const [customCursorDotColor, setCustomCursorDotColor] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.dotColor)
  const [customCursorCenterColor, setCustomCursorCenterColor] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.centerColor)
  const [customCursorTrailColor, setCustomCursorTrailColor] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.trailColor)
  const [customCursorDotCount, setCustomCursorDotCount] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.dotCount)
  const [customCursorRadiusPx, setCustomCursorRadiusPx] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.radiusPx)
  const [customCursorSpinHz, setCustomCursorSpinHz] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.spinHz)
  const [customCursorTrailThicknessPx, setCustomCursorTrailThicknessPx] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.trailThicknessPx)
  const [customCursorTrailFadeMs, setCustomCursorTrailFadeMs] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.trailFadeMs)
  const [customCursorDotSizePx, setCustomCursorDotSizePx] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.dotSizePx)
  const [customCursorCenterSizePx, setCustomCursorCenterSizePx] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.centerSizePx)
  const [customCursorHaloColor, setCustomCursorHaloColor] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.haloColor)
  const [customCursorHaloRadiusPx, setCustomCursorHaloRadiusPx] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.haloRadiusPx)
  const [customCursorHaloFalloff, setCustomCursorHaloFalloff] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.haloFalloff)
  const [customCursorPulseMagnitude, setCustomCursorPulseMagnitude] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseMagnitude)
  const [customCursorPulseHz, setCustomCursorPulseHz] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseHz)
  const [customCursorClickRamp, setCustomCursorClickRamp] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.clickRamp)
  const [customCursorClickSkew, setCustomCursorClickSkew] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSkew)
  const [customCursorClickSpeedX, setCustomCursorClickSpeedX] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSpeedX)
  const [customCursorClickMaxSpeed, setCustomCursorClickMaxSpeed] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMaxSpeed)
  const [customCursorClickMinHoldMs, setCustomCursorClickMinHoldMs] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMinHoldMs)
  const [customCursorClickBalance, setCustomCursorClickBalance] = useState(DEFAULT_CUSTOM_CURSOR_SETTINGS.clickBalance)
  // Block caret appearance (Options > Caret). Layout-scoped, like the cursor
  // settings above -- the caret's fill colour is highlightColors.caret, which
  // already lives in the same loadout payload.
  const [caretSizeDeviationPx, setCaretSizeDeviationPx] = useState(DEFAULT_CARET_SETTINGS.sizeDeviationPx)
  const [caretOutlineWidthPx, setCaretOutlineWidthPx] = useState(DEFAULT_CARET_SETTINGS.outlineWidthPx)
  const [caretOutlineColor, setCaretOutlineColor] = useState(DEFAULT_CARET_SETTINGS.outlineColor)
  const [caretHaloSpreadPx, setCaretHaloSpreadPx] = useState(DEFAULT_CARET_SETTINGS.haloSpreadPx)
  const [caretHaloBlurPx, setCaretHaloBlurPx] = useState(DEFAULT_CARET_SETTINGS.haloBlurPx)
  const [caretHaloColor, setCaretHaloColor] = useState(DEFAULT_CARET_SETTINGS.haloColor)
  // How the visualizer follows the music, global (Soundkeeper > Visualization, saved in the app state).
  // The grid beat is kept here; the edge, the pane, the rest of the
  // visualizer mode's look and the signal it reads are the ACTIVE VISUALIZER
  // PRESET's (@thockdown/visualizer/shared/visualizerPresets.ts, VisualizerState).
  const [visualizerState, setVisualizerState] = useState<VisualizerState>(DEFAULT_VISUALIZER_STATE)
  const visualizerPresetPreferences = visualizerState.presets
  const visualizer = useMemo(() => shownVisualizer(visualizerState), [visualizerState])
  const setVisualizer = useCallback((updater: (previous: VisualizerSettings) => VisualizerSettings) => {
    setVisualizerState((state) => editVisualizerState(state, updater))
  }, [])
  const setVisualizerPresetPreferences = useCallback((presets: VisualizerPresetPreferences) => {
    setVisualizerState((state) => ({ ...state, presets }))
  }, [])
  // The layout's part of it: whether the caret follows the music, and the colours.
  const [visualizerColors, setVisualizerColors] = useState<VisualizerColors>(() => defaultVisualizerColors(false))
  const [windowIsMaximized, setWindowIsMaximized] = useState(false)
  const [windowIsCollapsed, setWindowIsCollapsed] = useState(false)
  const [windowModeTransitionOverlayNonce, setWindowModeTransitionOverlayNonce] = useState(0)
  const [viewStyle, setViewStyle] = useState<ViewStyleKey>('calibrilight')
  const [viewSpacing, setViewSpacing] = useState<number>(DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER)
  const [viewLetterSpacingEm, setViewLetterSpacingEm] = useState<number>(DEFAULT_VIEW_LETTER_SPACING_EM)
  const [editorStyle, setEditorStyle] = useState<MonoFontKey>(DEFAULT_EDITOR_STYLE)
  const [editorSpacing, setEditorSpacing] = useState<number>(DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER)
  // The visualizer's font: one setting for both size modes; double size mode doubles its boxes and keeps its text size (visualizerFontForMode).
  const [visualizerFontSetting, setVisualizerFont] = useState<VisualizerFont>(DEFAULT_VISUALIZER_FONT)
  const [editorGlyphPaddingPx, setEditorGlyphPaddingPx] = useState<number>(DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX)
  const [uiFontStyle, setUiFontStyle] = useState<UiFontKey>(DEFAULT_UI_FONT_KEY)
  const [borderRadiusRegularPx, setBorderRadiusRegularPx] = useState<number>(DEFAULT_BORDER_RADIUS_REGULAR_PX)
  const [spacingRegularPx, setSpacingRegularPx] = useState<number>(DEFAULT_SPACING_REGULAR_PX)
  const [borderAlphaPercent, setBorderAlphaPercent] = useState<number>(DEFAULT_BORDER_ALPHA_PERCENT)
  const [boxShadowAlphaPercent, setBoxShadowAlphaPercent] = useState<number>(DEFAULT_BOX_SHADOW_ALPHA_PERCENT)

  // The window-controls column is sized to exactly what's in it -- the audio
  // player on the left, the window buttons on the right, one spacing-regular
  // between them -- rather than to a round number with slack left over. The
  // arithmetic lives in shared/windowChromeMetrics.ts because the main process
  // needs the same figure for the window minimum and used to keep a hand-copied
  // literal of it that went stale; see that module's header.
  const windowControlsWidthPx = useMemo(
    () => computeWindowControlsWidthPx(spacingRegularPx),
    [spacingRegularPx],
  )

  const windowControlsCollapsedWidthPx = useMemo(
    () => computeWindowControlsCollapsedWidthPx(spacingRegularPx),
    [spacingRegularPx],
  )

  // The size mode actually ON SCREEN: it follows the zoom the page really has,
  // not the one requested. isDoubleSizeMode is the reader's choice (the
  // button, what is saved); the zoom it asks for is applied by the main
  // process a moment later, over IPC. Everything visual keyed to the mode --
  // the font-size set above all -- switches on this instead, so it lands in
  // the very frame the zoom does. Keyed to the request, the new sizes were
  // painted at the old zoom first and the zoom caught up after: a two-step,
  // messy transition.
  const [isDoubleSizeApplied, setIsDoubleSizeApplied] = useState(() => readPageZoomFactor() > 1)
  useEffect(() => {
    // A zoom change arrives as a resize, dispatched before that frame paints.
    // flushSync commits the switch inside the handler: an ordinary update
    // from a native resize listener is applied after paint, which would show
    // the new zoom with the old sizes for a frame -- the same mess the other
    // way round. Only when it actually changes, so a window being dragged
    // wider costs nothing.
    let applied = readPageZoomFactor() > 1
    const handleResize = () => {
      const next = readPageZoomFactor() > 1
      if (next === applied) return
      applied = next
      flushSync(() => setIsDoubleSizeApplied(next))
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])
  // Font sizes are remembered per size mode: edit view, render view and the
  // interface each keep one value for regular mode and one for double size,
  // so switching modes never asks the reader to re-tune them. Spacing needs
  // no pair -- it scales with the zoom on its own. Both sets always exist,
  // each with its own mode's defaults (DEFAULT_FONT_SIZES_BY_MODE). The names below are the values
  // of the mode on screen (isDoubleSizeApplied), and their setters write into
  // that mode's set only.
  const [fontSizesByMode, setFontSizesByMode] = useState<FontSizesByMode>(DEFAULT_FONT_SIZES_BY_MODE)
  const { editorFontSize, viewFontSize, uiFontScale } = isDoubleSizeApplied ? fontSizesByMode.double : fontSizesByMode.regular
  // What the stylesheets' sizes are multiplied by; uiFontScale is the reader's number.
  const uiScale = uiScaleFactor(uiFontScale)

  // Mirrors --sidebar-min-width in tokens.css: the sidebar has to be wide
  // enough for the options panel's always-visible top section (font
  // settings + preset buttons, a 6-column grid of square buttons) plus a
  // spacing-large gutter on each side inside .sidebar-content, its own
  // border, the custom scrollbar slot beside it, and the sidebar's own
  // right-hand padding (--sidebar-padding-right, i.e. spacing-regular). Kept
  // in JS too because this value also drives the app-grid's inline
  // gridTemplateColumns below, which overrides the CSS column width.
  const sidebarWidthPx = useMemo(() => {
    const sidebarOptionsContentWidthPx = BTN_SQUARE_REGULAR_SIZE_PX * 6 + 7 * spacingRegularPx + 2
    const sidebarPaddingRightPx = spacingRegularPx // mirrors --spacing-regular
    const sidebarScrollbarSlotWidthPx = spacingRegularPx + scrollTrackSizeFor(uiScale).thicknessPx // mirrors --sidebar-scrollbar-slot-width
    return Math.round(
      sidebarOptionsContentWidthPx
      + spacingRegularPx * 4 // mirrors --spacing-large * 2
      + SIDEBAR_CONTENT_BORDER_PX
      + sidebarScrollbarSlotWidthPx
      + sidebarPaddingRightPx,
    )
  }, [spacingRegularPx, uiScale])

  // The narrowest the toolbar column is allowed to get: exactly enough for the
  // formatting toolbar's compact layout to show three groups of three side by
  // side (two rows of them, so all six groups still fit), plus the display-modes
  // panel beside it. Mirrors toolbar.css -- .toolbar-grid's own left margin, the
  // display-modes panel, .toolbar-container's margins and border, and inside it
  // the markdown toolbar's padding, three groups of three --btn-square-half-size
  // buttons with spacing-small between them, and spacing-large between groups.
  // Was a flat number derived from a hardcoded window minimum; it's the other
  // way round now, since this is the thing with an actual content floor.
  const toolbarMinWidthPx = useMemo(() => {
    const smallGapPx = spacingRegularPx / 2 // mirrors --spacing-small
    const largeGapPx = spacingRegularPx * 2 // mirrors --spacing-large
    const compactButtonPx = (BTN_SQUARE_LARGE_SIZE_PX - smallGapPx) / 2 // mirrors --btn-square-half-size
    const groupWidthPx = 3 * compactButtonPx + 2 * smallGapPx
    const formattingWidthPx = 2 * spacingRegularPx + 3 * groupWidthPx + 2 * largeGapPx
    const toolbarContainerWidthPx = formattingWidthPx + TOOLBAR_CONTAINER_BORDER_PX + 2 * spacingRegularPx /* .toolbar-container's side margins */
    const displayModesWidthPx = 2 * spacingRegularPx + BTN_SQUARE_LARGE_SIZE_PX + DISPLAY_MODES_BORDER_PX
    return Math.ceil(spacingRegularPx + displayModesWidthPx + toolbarContainerWidthPx)
  }, [spacingRegularPx])

  const appShellMinWidthPx = useMemo(
    () => sidebarWidthPx + GRID_DIVIDER_PX + toolbarMinWidthPx + windowControlsWidthPx,
    [sidebarWidthPx, toolbarMinWidthPx, windowControlsWidthPx],
  )

  // The window height the sidebar's Date section needs to show four note
  // cards without scrolling, measured off the rendered sidebar (see the effect
  // that sets this). Null until the first
  // measurement lands, and while the sidebar is hidden or in a view this floor
  // isn't about -- the arithmetic below stands in for those.
  const [measuredMinHeightPx, setMeasuredMinHeightPx] = useState<number | null>(null)

  // The shortest the window may get. The measurement above is the authority;
  // what follows is the stand-in until it arrives, mirroring sidebar.css top to
  // bottom -- the sidebar's own vertical padding and the gaps between its
  // children, the search box (the input's fixed height),
  // the view-toggle row (its padding plus the mode buttons, which are square
  // and so take their height from how wide six of them plus their gaps come out
  // in the sidebar's width), the two-line date-filter rail, the pagination bar,
  // and inside the scroll frame the note list's own padding, four cards and the
  // three spacing-large gaps between them. Everything below the sidebar's floor
  // -- tab bar, chapter bar, stats row -- adds up to less than this, so the
  // sidebar is what sets it.
  //
  // It is deliberately NOT the value used once a measurement exists: this is a
  // model of the stylesheet, and a model of a layout is exactly what kept being
  // a pixel short (it can't see .sidebar-content's borders, or that the card
  // count comes from a rounded clientHeight rather than from what fits).
  const appShellMinHeightPx = useMemo(() => {
    if (measuredMinHeightPx !== null) return Math.ceil(measuredMinHeightPx)

    const smallGapPx = spacingRegularPx / 2 // mirrors --spacing-small
    const largeGapPx = spacingRegularPx * 2 // mirrors --spacing-large

    const searchBoxPx = BTN_SQUARE_REGULAR_SIZE_PX + 2 * spacingRegularPx
    // .view-toggle's buttons are `flex: 1 1 0` with `aspect-ratio: 1 / 1`, so
    // their height is however wide a sixth of the row turns out to be.
    const viewToggleRowWidthPx = sidebarWidthPx
      - spacingRegularPx /* --sidebar-padding-right */
      - spacingRegularPx /* --sidebar-view-padding-left */
    const modeButtonPx = (viewToggleRowWidthPx - 4 * spacingRegularPx - smallGapPx) / 6
    const viewTogglePx = 2 * spacingRegularPx + modeButtonPx
    // Two rows of chips (months, years), the first with a spacing-regular
    // margin under it, and the rail's own padding-bottom.
    const dateFilterRailPx = 2 * SIDEBAR_MINI_CONTROL_HEIGHT_PX + 2 * spacingRegularPx
    // Always reserved, even though the pagination bar only appears once the
    // list runs to more than one page: at this height it always does (that's
    // the whole point of the floor), and the bar showing up is exactly when
    // its row would otherwise be taken out of the four cards. The bar itself
    // has no padding -- it's as tall as its 20px buttons -- and being a fifth
    // child of the sidebar it also adds one more gap.
    const paginationPx = SIDEBAR_MINI_CONTROL_HEIGHT_PX + spacingRegularPx

    const computedChromePx = 2 * spacingRegularPx // .notes-sidebar padding
      + 3 * spacingRegularPx // gaps between its four always-present children
      + searchBoxPx
      + viewTogglePx
      + dateFilterRailPx
      + paginationPx

    const noteCardPx = noteListRowContentHeightPx(uiScale) + 2 * largeGapPx
    const fourCardsPx = 2 * largeGapPx /* .notes-list top/bottom padding */
      + SIDEBAR_MIN_VISIBLE_NOTE_CARDS * noteCardPx
      + (SIDEBAR_MIN_VISIBLE_NOTE_CARDS - 1) * largeGapPx

    return Math.ceil(computedChromePx + fourCardsPx + SUB_PIXEL_QUANTUM_PX)
  }, [measuredMinHeightPx, sidebarWidthPx, spacingRegularPx, uiScale])
  const [editorFontLoadVersion, setEditorFontLoadVersion] = useState(0)
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('date')
  // Whether the four list sections (date, category, archive, trash) are the
  // IMAGES view's (stored images, imageLibrary/) rather than the NOTES
  // view's. The two views hold the same four sections, which is why this is
  // one flag beside the mode rather than four more modes.
  const [sidebarShowsImages, setSidebarShowsImages] = useState(false)
  /** A Markdown backup's id conflicts rename the existing notes and images rather than the incoming ones (shared/notesBackup.ts). */
  const [importRenamesExisting, setImportRenamesExisting] = useState(false)
  // The section each of those two views was on when it was last left; the
  // view on screen reads its section from `sidebarMode`
  // (shared/sidebarSections.ts).
  const [sidebarSections, setSidebarSections] = useState<SidebarSections>(DEFAULT_SIDEBAR_SECTIONS)
  const [lastSidebarModeBeforeOptions, setLastSidebarModeBeforeOptions] = useState<Exclude<SidebarMode, 'options'>>('date')
  const [sidebarViewStateByMode, setSidebarViewStateByMode] = useState<SidebarViewStateByMode>(() => createDefaultSidebarViewStateByMode())
  const [selectedMonths, setSelectedMonths] = useState<Set<number>>(new Set())
  const [selectedYears, setSelectedYears] = useState<Set<number | 'older'>>(new Set())
  const [currentPage, setCurrentPage] = useState(1)
  const [findPage, setFindPage] = useState(1)
  const [categoryUnfoldedPrimary, setCategoryUnfoldedPrimary] = useState<string[]>([])
  const [categoryUnfoldedSecondary, setCategoryUnfoldedSecondary] = useState<string[]>([])
  const [archiveUnfoldedPrimary, setArchiveUnfoldedPrimary] = useState<string[]>([])
  const [archiveUnfoldedSecondary, setArchiveUnfoldedSecondary] = useState<string[]>([])
  const [sidebarTreeScrollerEl, setSidebarTreeScrollerEl] = useState<HTMLDivElement | null>(null)
  // The sidebar's own scroller, as state as well as a ref: immersive mode
  // unmounts the sidebar and restores it with nothing else changed, so the
  // custom scrollbar's listeners and observers -- and the thumb's position,
  // which is written imperatively -- must key on the element itself or they
  // stay attached to the detached one (the options view, which scrolls this
  // element, came back with a thumb that never moved again).
  const [sidebarContentEl, setSidebarContentEl] = useState<HTMLDivElement | null>(null)
  const setSidebarContentRef = useCallback((el: HTMLDivElement | null) => {
    sidebarContentRef.current = el
    setSidebarContentEl(el)
  }, [])
  // Set when the startup bootstrap (loading the note list / database) fails
  // repeatedly. Surfaced as a visible banner -- previously a failure here
  // just retried silently forever with only a console.error, leaving the
  // app looking "half broken" (no active note, so word count/timeline/tag
  // input all stayed empty) with no indication anything was wrong.
  const [bootstrapError, setBootstrapError] = useState<string | null>(null)
  const [persistenceReady, setPersistenceReady] = useState(false)
  // Seeded at the shell's own minimum; the real width lands on the first
  // ResizeObserver callback (see appShellMinWidthPx).
  // The shell's measured width is an INPUT (the window's width -- nothing we
  // render sets it), so it is observed. The minimum it is clamped to depends
  // on the sidebar's visibility, so the clamp is applied here, in render, and
  // never in the observer's effect: applied there, it lagged a render behind
  // every sidebar toggle, and so did everything laid out from it.
  const [appShellMeasuredWidthPx, setAppShellMeasuredWidthPx] = useState(0)
  const [isSidebarVisible, setIsSidebarVisible] = useState(true)
  // Immersion, ONE setting with three values. Immersive mode: the active
  // slot alone, full screen, no chrome. The visualizer (F5) is immersive mode
  // with the active slot showing the visualizer scene over its note
  // (visualizer/VisualizerScene.tsx); being one setting rather than a second
  // flag beside the first, "visualizer but not immersive" cannot be
  // expressed. Transient by design -- never persisted, so a launch always
  // opens in the ordinary layout. While it lasts the sidebar is off screen
  // WITHOUT its saved setting changing: isSidebarShown, not
  // isSidebarVisible, is what the layout and anything asking "is the sidebar
  // on screen" read. isSidebarVisible stays the reader's setting, and is
  // exactly what leaving immersion returns to.
  const [immersion, setImmersionState] = useState<'off' | 'immersive' | 'visualizer'>('off')
  const isImmersiveMode = immersion !== 'off'
  const isVisualizerMode = immersion === 'visualizer'
  // What F5 (or Escape) returns to when the visualizer is left.
  const immersionBeforeVisualizerRef = useRef<'off' | 'immersive'>('off')
  const isSidebarShown = isSidebarVisible && !isImmersiveMode
  const appShellWidthPx = Math.max(
    isSidebarShown ? appShellMinWidthPx : appShellMinWidthPx - (sidebarWidthPx + GRID_DIVIDER_PX),
    appShellMeasuredWidthPx,
  )
  const setImmersion = useCallback((next: 'off' | 'immersive' | 'visualizer') => {
    // Mini mode is the app at its smallest, immersive the editor at its
    // largest; the one is not a way into the other.
    if (next !== 'off' && windowIsCollapsed) return
    setImmersionState(next)
    window.windowControls?.setFullScreen?.(next !== 'off')
  }, [windowIsCollapsed])
  const setImmersiveMode = useCallback((next: boolean) => setImmersion(next ? 'immersive' : 'off'), [setImmersion])
  const toggleVisualizerMode = useCallback(() => {
    if (immersion === 'visualizer') {
      setImmersion(immersionBeforeVisualizerRef.current)
      return
    }
    immersionBeforeVisualizerRef.current = immersion
    setImmersion('visualizer')
  }, [immersion, setImmersion])
  const [isEscapeHoldPanelOpen, setIsEscapeHoldPanelOpen] = useState(false)
  const escapeHoldTimerRef = useRef<number | null>(null)
  const escapeHoldTriggeredRef = useRef(false)
  const escapeFreshCycleWhilePanelOpenRef = useRef(false)
  // Set when an Escape keydown was spent on a field (defocusing it, or
  // handing focus back to the editor from find/replace/tags), so the same
  // press's keyup does not ALSO toggle the view -- the keyup listener runs on
  // every Escape regardless of what its keydown did. Opt-out rather than
  // "keyup only acts on keydowns this handler armed": CM6 claims Escape
  // itself when there is a text selection (simplifySelection), so that
  // keydown never reaches here, and its view toggle comes from keyup alone.
  // Cleared by every fresh Escape keydown, so a keyup the window never saw
  // cannot swallow a later press.
  const escapeConsumedByFieldRef = useRef(false)
  const clearEscapeHoldTimer = useCallback(() => {
    if (escapeHoldTimerRef.current !== null) {
      window.clearTimeout(escapeHoldTimerRef.current)
      escapeHoldTimerRef.current = null
    }
  }, [])
  useEffect(() => clearEscapeHoldTimer, [clearEscapeHoldTimer])
  const handleEscapeHoldPanelClose = useCallback(() => {
    setIsEscapeHoldPanelOpen(false)
    clearEscapeHoldTimer()
    escapeHoldTriggeredRef.current = false
    escapeFreshCycleWhilePanelOpenRef.current = false
    // A mode that IS its feature's whole interface goes down with the ring.
    // Without this, lowering the adventure's ring left its slot occupied,
    // empty and its toggle lit -- a view with no way back into it. See
    // EscapeMenuMode.onDismiss.
    //
    // ONLY when the ring being lowered is that mode's OWN. A mode lives in
    // one slot and does not compete for the window's single ring, so Escape
    // in a note beside it is not a dismissal of it -- and treating it as one
    // ended a game the reader was not even looking at.
    if (isModeOwningActiveSlotRef.current) escapeMenuModeRef.current?.onDismiss?.()
  }, [clearEscapeHoldTimer])
  // An Escape hold in progress has the key down under it, and losing the
  // window means its release will never be seen -- so losing the window ends
  // the press: the pending stage is cancelled (otherwise it fires while away)
  // and the next Escape is read as a fresh one.
  useEffect(() => {
    const onBlur = () => {
      clearEscapeHoldTimer()
      escapeHoldTriggeredRef.current = false
      escapeFreshCycleWhilePanelOpenRef.current = false
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [clearEscapeHoldTimer])
  // "Double size" mode: 2x page zoom paired with a doubled window minimum --
  // see the window-control:double-size-mode handler in electron/main.ts.
  const [isDoubleSizeMode, setIsDoubleSizeMode] = useState(false)
  const isDoubleSizeModeRef = useRef(isDoubleSizeMode)
  isDoubleSizeModeRef.current = isDoubleSizeMode
  // Whether double size is possible, as the main process judges it: always
  // in a free window, and maximized or full screen only where it fits the display
  // (electron/doubleSizeFits.ts). Where it stops fitting the main process has
  // already set the zoom back to 1; here the MODE goes off with
  // it and is saved, exactly as a press of the button would, so the button
  // and the mode never disagree. Nothing turns it back on but the reader,
  // and the toggle refuses while it does not fit.
  const [isDoubleSizeAvailable, setIsDoubleSizeAvailable] = useState(true)
  const isDoubleSizeAvailableRef = useRef(isDoubleSizeAvailable)
  isDoubleSizeAvailableRef.current = isDoubleSizeAvailable
  useEffect(() => window.windowControls?.onDoubleSizeAvailableChange?.((available) => {
    isDoubleSizeAvailableRef.current = available
    setIsDoubleSizeAvailable(available)
    if (!available && isDoubleSizeModeRef.current) {
      isDoubleSizeModeRef.current = false
      setIsDoubleSizeMode(false)
      persistMenuStateNowRef.current({ isDoubleSizeMode: false })
    }
  }), [])
  const setActiveModeFontSize = useCallback((key: keyof FontSizeSet, value: number) => {
    const mode = isDoubleSizeApplied ? 'double' : 'regular'
    setFontSizesByMode((previous) => ({ ...previous, [mode]: { ...previous[mode], [key]: value } }))
  }, [isDoubleSizeApplied])
  const setEditorFontSize = useCallback((px: number) => setActiveModeFontSize('editorFontSize', px), [setActiveModeFontSize])
  const setViewFontSize = useCallback((px: number) => setActiveModeFontSize('viewFontSize', px), [setActiveModeFontSize])
  const setUiFontScale = useCallback((scale: number) => setActiveModeFontSize('uiFontScale', scale), [setActiveModeFontSize])
  const visualizerFont = useMemo(
    () => visualizerFontForMode(visualizerFontSetting, isDoubleSizeApplied),
    [visualizerFontSetting, isDoubleSizeApplied],
  )
  useTypographyWheel(
    {
      edit: { size: editorFontSize, spacing: editorGlyphPaddingPx, height: editorSpacing },
      render: { size: viewFontSize, spacing: viewLetterSpacingEm, height: viewSpacing },
    },
    {
      edit: { size: setEditorFontSize, spacing: setEditorGlyphPaddingPx, height: setEditorSpacing },
      render: { size: setViewFontSize, spacing: setViewLetterSpacingEm, height: setViewSpacing },
    },
  )
  // Line-number gutter visibility, keyed per editor slot (sectionId) -- not
  // per note/chapter, so switching which note a slot shows leaves the toggle
  // alone. Absent key = off (a freshly created slot starts with the gutter
  // off). Entries are pruned whenever a slot closes (handleCloseSlot/the
  // swap-close path below) -- the toggle is a property of "this occupied
  // slot," not of any section identity that might outlive it, so there is
  // nothing to restore once the slot is gone, even for a named section later
  // recalled via swapIntoSlot.
  const [reviewGutterVisibleBySection, setReviewGutterVisibleBySection] = useState<Record<string, boolean>>({})
  // Review-flag gutter column visibility, keyed the same way, but toggled
  // independently of the line-number column (right-click on the toggle
  // button -- see handleToggleReviewFlags). Left-click
  // (handleToggleReviewGutter) drives both columns together, based on the
  // CURRENT line-number state, ignoring whatever this was set to -- so a
  // user who right-clicked flags off/on separately still gets predictable
  // "both on" / "both off" behavior from a left click.
  const [reviewFlagsVisibleBySection, setReviewFlagsVisibleBySection] = useState<Record<string, boolean>>({})
  // Which solid each slot's empty scene shows (PersistedMenuState's
  // emptySceneStepBySection); saved by the ordinary debounced snapshot.
  const [emptySceneStepBySection, setEmptySceneStepBySection] = useState<Record<string, number>>({})
  const handleEmptySceneStep = useCallback((sectionId: string, delta: 1 | -1) => {
    setEmptySceneStepBySection((previous) => ({ ...previous, [sectionId]: (previous[sectionId] ?? 0) + delta }))
  }, [])
  // The sections actually occupying a slot right now, sorted left-to-right --
  // resolved from window.thockdownSections.listSections() during bootstrap
  // (see the bootstrap effect below), filtered to position !== null. Starts
  // as a single unnamed default section so there's always something to
  // render before that async round-trip completes.
  const [editorSections, setEditorSections] = useState<EditorSectionEntry[]>(() => [
    { id: DEFAULT_EDITOR_SECTION_ID, name: null, position: 0, widthFraction: null, fixedWidthPx: null, lastActiveNoteId: null, noteSlotInitialized: false },
  ])
  /**
   * The saved adventure run, if any (packages/adventure). Lives here rather than
   * inside the game module because it is persisted app state like
   * everything else around it, and a run has exactly one home; see
   * useAdventureEscapeMenu.ts's module comment.
   */
  const [adventureSave, setAdventureSave] = useState<GameSave | null>(null)
  /**
   * The ONE record of a slot being given over to something that is not one
   * of the reader's own notes -- the User Guide, the adventure, or an
   * undocked note. Three separate nullable fields used to live here, one per
   * kind, and that shape is what produced every orphaned-toggle defect in
   * this area: see src/shared/slotOverlay.ts, which owns the rule.
   *
   * READ IT FOR THE RETURN, NOT FOR WHAT IS ON SCREEN. What a slot is
   * actually showing is `liveOccupancyBySectionId` below, reported by the
   * section that owns the slot. This record can be stale; it can never
   * therefore be wrong about the screen, because nothing asks it.
   */
  const [slotOverlay, setSlotOverlay] = useState<SlotOverlay | null>(null)
  // Read by callbacks registered once (registerImageLibraryHost); plain assignment every render.
  const slotOverlayRef = useRef(slotOverlay)
  slotOverlayRef.current = slotOverlay
  /**
   * What each slot reports it is actually showing (shared/slotOverlay.ts's
   * `occupancyOf`, evaluated by the section itself, which is the only thing
   * that knows its own active note reactively).
   *
   * One direction of flow, and that is the point: the section reports, App
   * aggregates. Nothing here ever corrects a section, and no effect watches
   * a section in order to retract a flag -- the two that used to do exactly
   * that are gone with this map.
   *
   * REPORTS FROM SLOTS THAT NO LONGER EXIST STAY IN HERE, because unmounting
   * is the one event a reporter cannot report. Nothing reads this raw: every
   * consumer goes through `liveOccupancyBySectionId` below, which is why a
   * closed slot's entry is inert rather than a claim about the screen.
   */
  const [occupancyBySectionId, setOccupancyBySectionId] = useState<Record<string, SlotOccupancy>>({})

  /**
   * A section telling us what its slot is showing. Guarded against writing
   * an unchanged value, because this is called from the section's render
   * path: an unconditional set would re-render every section on every
   * keystroke.
   */
  const reportSlotOccupancy = useCallback((
    sectionId: string,
    occupancy: SlotOccupancy,
    arrival: { arrivedNoteId: string | null; displacedNoteId: string | null } | null,
  ) => {
    setOccupancyBySectionId((previous) => {
      const existing = previous[sectionId]
      if (existing && sameOccupancy(existing, occupancy)) return previous
      return { ...previous, [sectionId]: occupancy }
    })

    // A NOTE ARRIVING IN A SLOT LOWERS THE RING. The two are different kinds
    // of thing: in a note the text is the content and the ring is a menu over
    // it, but for a mode the ring IS the content -- so a ring left up over a
    // note the reader just chose is a menu they did not ask for, sitting on
    // top of the thing they did.
    //
    // Only an arriving NOTE, not an emptying: opening the adventure clears
    // the slot and raises the ring in the same gesture, and treating that
    // clear as a switch would close the ring on the way in.
    // A hold still pending goes with it, or the menu would rise again over
    // the note that just arrived.
    // A ring that tells of a failure the reader has not answered stays: of two
    // files opened together, the second arrives over the word on the first.
    if (arrival?.arrivedNoteId) {
      if (readActionFailure() === null) setIsEscapeHoldPanelOpen(false)
      clearEscapeHoldTimer()
    }

    // A guide that ARRIVED without us opening it -- a restored session, one
    // of its own cross-references -- still owes the slot its note back. It is already
    // displayed correctly, because the guide is derived rather than declared
    // (shared/slotOverlay.ts); what it lacks is the return, and this is the
    // one moment anything knows what it displaced.
    //
    // Gated on `arrival` and not merely on the occupancy: closing the guide
    // passes through one render where the record has been cleared but the
    // note has not yet changed, and acting on the snapshot there re-recorded
    // the overlay that had just been closed. Confirmed live before this gate
    // existed -- the persisted record survived every close.
    //
    // This is the ONE observer left in this design, and it is safe where the
    // reconcilers it replaced were not: it writes RETURN MEMORY, never
    // display truth. Its worst failure is sending the reader back to the
    // wrong note; it cannot make the app claim something the screen
    // contradicts.
    if (!arrival || occupancy.kind !== 'guide') return
    setSlotOverlay((previous) => {
      if (previous?.kind === 'guide' && previous.sectionId === sectionId) return previous
      const overlay: SlotOverlay = { kind: 'guide', sectionId, previousNoteId: arrival.displacedNoteId }
      void persistMenuStateNowRef.current({ slotOverlay: overlay })
      return overlay
    })
  }, [clearEscapeHoldTimer])

  /**
   * What the slots THAT EXIST are showing. The only form of the aggregate
   * anything is allowed to read -- see shared/slotOverlay.ts's `liveOccupancy`
   * for what a report from a closed slot did to the window control before this
   * existed.
   */
  const liveOccupancyBySectionId = useMemo(
    () => liveOccupancy(editorSections.map((entry) => entry.id), occupancyBySectionId),
    [editorSections, occupancyBySectionId],
  )

  const guideSectionId = useMemo(
    () => sectionShowingOverlay(editorSections.map((entry) => entry.id), occupancyBySectionId, 'guide'),
    [editorSections, occupancyBySectionId],
  )
  const adventureSectionId = useMemo(
    () => sectionShowingOverlay(editorSections.map((entry) => entry.id), occupancyBySectionId, 'adventure'),
    [editorSections, occupancyBySectionId],
  )
  /**
   * The undocked note, when one is genuinely on screen. Read from the record
   * but only ever believed alongside the slot's own report -- the record on
   * its own is return memory, not evidence.
   */
  // Memoized rather than derived inline: a fresh object each render would
  // change the identity of every callback that depends on it, and several
  // of those are passed down into both editor sections.
  const undockedNote = useMemo(
    () => (slotOverlay?.kind === 'undocked' && slotOverlay.noteId
      ? { noteId: slotOverlay.noteId, sectionId: slotOverlay.sectionId, previousNoteId: slotOverlay.previousNoteId }
      : null),
    [slotOverlay],
  )
  // Which note each section should activate once it first mounts and
  // registers -- populated by bootstrap, drained by the effect below as
  // each section's registry entry appears. Not app state: this is one-shot
  // bootstrap wiring, not something that should trigger a re-render itself.
  const initialNoteIdBySectionIdRef = useRef<Map<string, string>>(new Map())
  /**
   * The slot a restored ADVENTURE overlay names, waiting for that section to
   * register so it can be emptied and made active. One-shot bootstrap
   * wiring, exactly like initialNoteIdBySectionIdRef above -- see the effect
   * that drains it for why it must not be a standing reconciler.
   */
  const pendingAdventureSlotRef = useRef<string | null>(null)
  // Same one-shot hand-off pattern, for forcing a section's bar mode right
  // after it mounts -- used so a section swapped in via the tab-bar-mode
  // picker doesn't revert to its own fresh default of 'tags'. Drained by
  // the effect below once each named section has registered.
  const pendingChapterBarModeBySectionIdRef = useRef<Map<string, 'tags' | 'tabs'>>(new Map())
  // Which section last received a caret placement, click, or keystroke.
  // Interactions that target "the current note" without a section of their
  // own -- Find & Replace today, drag-a-note-onto-a-section later -- read
  // this rather than assuming there's only one section. It starts at
  // DEFAULT_EDITOR_SECTION_ID and follows the section that receives input,
  // including a right-hand section promoted when the leftmost slot closes.
  const [activeSectionId, setActiveSectionId] = useState<string>(DEFAULT_EDITOR_SECTION_ID)
  const markSectionActive = useCallback((sectionId: string) => {
    setActiveSectionId((previous) => (previous === sectionId ? previous : sectionId))
  }, [])
  // Section registry (Phase 4b) -- see src/editorSection/sectionRegistry.ts.
  // The section-scoped hooks still all live inside <EditorSection> today,
  // hardcoded to one section, but that single instance publishes its results
  // here (see the registerSectionHandle call inside EditorSection) so chrome
  // (tag handlers, export, sidebar actions, the global toolbar, etc.) can
  // read through the registry instead of closing over section-owned state
  // directly.
  const sectionRegistryRef = useRef<Map<string, SectionHandle>>(new Map())
  const registerSectionHandle = useCallback((sectionId: string, handle: SectionHandle) => {
    sectionRegistryRef.current.set(sectionId, handle)
  }, [])
  const getActiveSection = useCallback((): SectionHandle | undefined => (
    getActiveSectionHandle(sectionRegistryRef, activeSectionId)
  ), [activeSectionId])
  // Lets one section's drop handler (a tab dragged in from elsewhere) reach
  // into a *different* section's own handle to unpin it there -- each
  // section's pinnedTabs state is local to its own useSectionTabs instance,
  // not broadcast, so the section that's losing the tab has to be the one
  // to update its own state (via its own registered handle), not the IPC
  // layer directly.
  const unpinNoteFromSection = useCallback((sectionId: string, noteId: string) => {
    void sectionRegistryRef.current.get(sectionId)?.unpinNoteTab(noteId)
  }, [])

  // The part of the active slot that App draws (sectionRegistry.ts's
  // SectionView), told by the slot after each of its renders. App renders
  // when that part changed and not for every caret move and typed character.
  const [activeSection, setActiveSection] = useState<SectionView | undefined>(undefined)
  const activeSectionViewRef = useRef<SectionView | undefined>(undefined)
  // Told after every render of the active slot, for what follows its text without App rendering for it (NoteImageLibraryList).
  const activeSectionListenersRef = useRef(new Set<() => void>())
  const subscribeActiveSection = useCallback((listener: () => void) => {
    activeSectionListenersRef.current.add(listener)
    return () => { activeSectionListenersRef.current.delete(listener) }
  }, [])
  const reportSectionHandle = useCallback((sectionId: string, handle: SectionHandle) => {
    if (sectionId !== activeSectionId) return
    for (const listener of activeSectionListenersRef.current) listener()
    const view = sectionViewOf(handle, activeSectionViewRef.current)
    if (view === activeSectionViewRef.current) return
    activeSectionViewRef.current = view
    setActiveSection(view)
  }, [activeSectionId])
  useEffect(() => {
    window.windowControls?.setSectionCount?.(editorSections.length)
  }, [editorSections.length])

  // Hand the main process the chrome minimum we just derived, so the native
  // window minimum tracks the spacing setting instead of being pinned to the
  // default-spacing constants mirrored over there. Both width variants go
  // across because main picks between them on sidebar visibility.
  useEffect(() => {
    window.windowControls?.setChromeMinSize?.({
      width: appShellMinWidthPx,
      widthWithoutSidebar: appShellMinWidthPx - (sidebarWidthPx + GRID_DIVIDER_PX),
      height: appShellMinHeightPx,
      doubleSize: isDoubleSizeApplied,
    })
  }, [appShellMinWidthPx, appShellMinHeightPx, sidebarWidthPx, isDoubleSizeApplied])

  const toggleSidebarVisible = useCallback(() => {
    // From immersive mode the sidebar is off screen whatever its setting, so a
    // toggle can only mean "show it". Leaving immersive already brings back a
    // sidebar that was showing before; only one that was hidden needs the
    // toggle itself, which then shows it.
    if (isImmersiveMode) {
      setImmersiveMode(false)
      if (isSidebarVisible) return
    }
    const next = !isSidebarVisible
    setIsSidebarVisible(next)

    // Notify main process so it can adjust native window constraints immediately
    try {
      window.windowControls?.setSidebarVisible?.(next)
    } catch {
      // ignore
    }

    // Persisted once, always through persistMenuStateNow (via a ref proxy:
    // see persistMenuStateNowRef's doc comment). Hiding the sidebar while the
    // options panel is selected also restores the last non-options mode, so
    // the gear icon is not left highlighted on a hidden sidebar; that
    // transition persists the new visibility with the mode in one write
    // (persistMenuStateOnce's extraOverrides), because two immediate persists
    // from one handler are what reverted settings on restart before.
    if (!next && sidebarMode === 'options') {
      runSidebarMenuTransitionRef.current(lastSidebarModeBeforeOptions ?? 'date', { isSidebarVisible: next })
    } else {
      persistMenuStateNowRef.current({ isSidebarVisible: next })
    }
  }, [sidebarMode, lastSidebarModeBeforeOptions, isImmersiveMode, isSidebarVisible, setImmersiveMode])

  const handleToggleDoubleSizeMode = useCallback(() => {
    const next = !isDoubleSizeModeRef.current
    // Double size does not fit this screen: refused, as the dimmed button says.
    if (next && !isDoubleSizeAvailableRef.current) return
    isDoubleSizeModeRef.current = next
    // The zoom is set HERE, in the page, and the sizes keyed to it are
    // committed in the same task (flushSync), so the next frame is the new
    // mode whole. Left to the main process, the zoom arrived over IPC a frame
    // or more after the switch, and the frames between showed one mode's
    // sizes at the other's zoom. The main process still applies the doubled
    // window minimum, and its setZoomFactor finds the zoom already there.
    // Without window controls (browser mode) there is no zoom to follow.
    if (window.windowControls) {
      window.windowControls.setPageZoomFactor(next ? 2 : 1)
      flushSync(() => setIsDoubleSizeApplied(next))
      window.windowControls.setDoubleSizeMode(next)
    }
    setIsDoubleSizeMode(next)
    // Persisted through persistMenuStateNow via its ref proxy (see
    // persistMenuStateNowRef's own doc comment: this handler is declared
    // before it, the same TDZ/staleness situation as toggleSidebarVisible).
    persistMenuStateNowRef.current({ isDoubleSizeMode: next })
    // buildMenuStateSnapshot/persistMenuStateNow are declared later in this
    // component (via useCallback further down), so listing them here would
    // throw a TDZ ReferenceError the moment this dependency array is
    // evaluated during render -- referencing them inside the callback
    // *body* is fine (see the identical note on toggleSidebarVisible above).
  }, [])

  const [renderScrollDynamic, setRenderScrollDynamic] = useState(() => getRenderScrollDynamic())
  const renderScrollResponsiveness = deriveRenderScrollResponsivenessFromDynamic(renderScrollDynamic)
  const [renderScrollTotalTimeSec, setRenderScrollTotalTimeSec] = useState(() => getRenderScrollTotalTimeSec())
  const [renderScrollMaxSpeedPxPerSec, setRenderScrollMaxSpeedPxPerSec] = useState(() => getRenderScrollMaxSpeedPxPerSec())
  const [renderScrollSkew, setRenderScrollSkew] = useState(() => getRenderScrollSkew())
  const [wheelSpinThresholdMs, setWheelSpinThresholdMsState] = useState(() => getWheelSpinThresholdMs())
  const [wheelSpinDampenDivisor, setWheelSpinDampenDivisorState] = useState(() => getWheelSpinDampenDivisor())
  const [wheelSpinCutoffMs, setWheelSpinCutoffMsState] = useState(() => getWheelSpinCutoffMs())
  const [wheelStepRows, setWheelStepRowsState] = useState(() => getWheelStepRows())
  const [wheelStepLines, setWheelStepLinesState] = useState(() => getWheelStepLines())
  const [uiMode, setUiMode] = useState<UiLoadoutMode>('light')
  const [uiLoadoutEntries, setUiLoadoutEntries] = useState<UiLoadoutEntry[]>([])
  const [highlightColors, setHighlightColors] = useState<HighlightColors>(DEFAULT_HIGHLIGHT_COLORS)
  const [editorTextColors, setEditorTextColors] = useState<Record<EditorTextColorTargetKey, string>>(() => ({
    editorEditText: DEFAULT_EDITOR_TEXT_COLORS.editorEditText,
    editorRenderText: DEFAULT_EDITOR_TEXT_COLORS.editorRenderText,
  }))
  const [textureEnabled] = useState(true)
  const [textureMaterials, setTextureMaterials] = useState<TextureMaterialsBySurface>(() => cloneTextureMaterials(DEFAULT_TEXTURE_MATERIALS))
  const [glazeSettings, setGlazeSettings] = useState<GlazeSettings>(() => DEFAULT_GLAZE_SETTINGS)
  const [boxBevel, setBoxBevel] = useState<BoxBevelSettings>(() => DEFAULT_BOX_BEVEL)
  const [glazeLinearSeedInput, setGlazeLinearSeedInput] = useState(() => String(DEFAULT_GLAZE_SETTINGS.linearSeed))
  const [isGlazeLinearSeedEditing, setIsGlazeLinearSeedEditing] = useState(false)
  const [glazeRadialSeedInput, setGlazeRadialSeedInput] = useState(() => String(DEFAULT_GLAZE_SETTINGS.radialSeed))
  const [isGlazeRadialSeedEditing, setIsGlazeRadialSeedEditing] = useState(false)
  const [darkMode, setDarkMode] = useState<DarkModeKey>('none')
  const [filterInvert, setFilterInvert] = useState(0)
  // The bevel and the scene's invert, published as the phone publishes them.
  usePublishLayoutScene(boxBevel, filterInvert)
  const [filterSepia, setFilterSepia] = useState(0)
  const [filterHueRotate, setFilterHueRotate] = useState(0)
  const [filterBrightness, setFilterBrightness] = useState(1)
  const [filterContrast, setFilterContrast] = useState(1)
  const [filterSaturate, setFilterSaturate] = useState(1)
  const [filterColorize, setFilterColorize] = useState(0)
  const [filterColorizeHue, setFilterColorizeHue] = useState(0)
  // Keystroke sounds: app-wide, a preset list of their own (shared/keystrokeSounds.ts);
  // the live settings ARE the active preset's.
  const [keystrokeSoundPreferences, setKeystrokeSoundPreferences] = useState<KeystrokeSoundPreferences>(DEFAULT_KEYSTROKE_SOUND_PREFERENCES)
  const keystrokeSound = useMemo(() => activePreset(KEYSTROKE_SOUND_KIND, keystrokeSoundPreferences).settings, [keystrokeSoundPreferences])
  // A preset chosen (or created) in Keystroke Sounds' grids: Mute is a choice
  // beside the presets there, so choosing one of them also ends the mute.
  const chooseKeystrokeSound = useCallback((list: KeystrokeSoundPreferences) => {
    setKeystrokeSoundPreferences(list)
    setFeatures((previous) => (previous.keySounds ? previous : { ...previous, keySounds: true }))
  }, [])
  useBeatFeedback(beatSettings, visualizer, visualizerColors, flashClock, isVisualizerMode, uiMode)
  // The setting lives in a module store (the preview's img component and the
  // export read it there); App subscribes so the persisted snapshot follows it.
  const allowRemoteImages = useRemoteImagesAllowed()
  // Where a note stops being measured in pixels and its scrollbar counts
  // characters instead (editor/documentPosition.ts), and whether every note
  // counts characters. These were reader settings and are fixed now, at the
  // largest threshold; they stay props so the line can be tuned here.
  const noteSizeThresholdBlocks = DEFAULT_CONTINUOUS_DOCUMENT_MAX_BLOCKS
  const forceCharacterScrollbarThumb = false
  const [musicVolume, setMusicVolume] = useState(0.8)
  const [musicReverbAmount, setMusicReverbAmount] = useState(0)
  const [musicReverbRoom, setMusicReverbRoom] = useState(DEFAULT_MUSIC_PLAYER_CONFIG.reverbRoom)
  const [musicReverbFoliage, setMusicReverbFoliage] = useState(DEFAULT_MUSIC_PLAYER_CONFIG.reverbFoliage)
  const [musicStereoWidth, setMusicStereoWidth] = useState(DEFAULT_MUSIC_PLAYER_CONFIG.stereoWidth)
  // Mute / bypass are flags over the levels above, never a zeroed level plus a
  // remembered copy -- see PersistedMenuState's note on why.
  const [musicMuted, setMusicMuted] = useState(false)
  const [musicReverbBypassed, setMusicReverbBypassed] = useState(false)
  // The soundscape engine follows this state and nothing else: every change --
  // a control, the player's switch, a restore from disk -- reaches it through
  // this one effect, so there is no path that updates the sound without the
  // state or the state without the sound.
  const [soundscapePreferences, setSoundscapePreferences] = useState<SoundscapePreferences>(DEFAULT_SOUNDSCAPE_PREFERENCES)
  const editingSoundscapes = isSidebarShown && !windowIsCollapsed && sidebarMode === 'soundscapes'
  const { editorSoundscape, changeEditorSoundscape } = useSoundscapeEditor(editingSoundscapes, soundscapePreferences, setSoundscapePreferences)
  const { previewSong, previewing } = useSongPreview(isSidebarShown && !windowIsCollapsed && sidebarMode === 'songs', toMusicUrl, musicMuted ? 0 : musicVolume)
  // The soundscape's channel switch: switched out, a playing soundscape is silent (the phone's model, mixTransport.ts).
  const [soundscapeChannel, setSoundscapeChannel] = useState(true)
  // THE TIMER (docs/soundkeeper-session.md, T1-T3): it counts while the mix is
  // heard, from the moment it starts to be; a pause ends the countdown, and the
  // countdown's end pauses the mix. The session's rules are soundkeeperSession.ts's.
  const [timer, setTimer] = useState<TimerSettings>(DEFAULT_TIMER)
  const musicHeard = useSyncExternalStore(subscribeNowPlaying, () => readNowPlaying().musicPlaying)
  // THE SCHEDULE (Soundkeeper's Schedules section, as on the phone).
  const soundscapePresetList = useMemo(() => soundscapePresets(soundscapePreferences), [soundscapePreferences])
  const [schedule, setSchedule] = useState<Schedule>(() => sanitizeSchedule(null, []))
  // A deleted soundscape leaves the entries that held it empty.
  useEffect(() => setSchedule((current) => sanitizeSchedule(current, soundscapePresetList)), [soundscapePresetList])
  const [editingScheduleEntryId, setEditingScheduleEntryId] = useState<string | null>(null)
  // Edit auditions the entry even when its days, power or the schedule itself are off.
  const audition = isSidebarShown && !windowIsCollapsed && sidebarMode === 'schedules' && editingScheduleEntryId !== null
    ? schedule.entries.find(entry => entry.id === editingScheduleEntryId) ?? null
    : null
  const holdingMusic = previewing || audition !== null
  useEffect(() => {
    if (!holdingMusic) return
    musicPlayerService.setPreviewing(true)
    return () => musicPlayerService.setPreviewing(false)
  }, [holdingMusic])
  // The entry whose run the schedule is in now (scheduleClock.ts, the rule the
  // shared cases hold), followed by one timeout to the next event's start.
  const [runEntryId, setRunEntryId] = useState<string | null>(null)
  // When the run heard now ends with nothing after it (ms since epoch), so its
  // long fade-out can be placed to END at the stop time (docs/fades.md).
  const [runEndsAt, setRunEndsAt] = useState<number | null>(null)
  useEffect(() => {
    if (!schedule.enabled) {
      setRunEntryId(null)
      setRunEndsAt(null)
      return
    }
    const soundscapeEvents = scheduleEvents(schedule)
    const musicEvents = musicScheduleEvents(schedule)
    const begins = [...soundscapeEvents, ...musicEvents].map(eventBegins)
    let handle = 0
    // The shared rule (scheduleClock.ts) already places every event so that
    // its fade is COMPLETE at its minute: a change of entry, and a stop,
    // begin LONG early. During a stop's lead the run it ends is still the
    // one heard, fading out (`runEndsAt` is its minute); at the minute it ends.
    const stopMinutes = [...soundscapeEvents, ...musicEvents].filter((event) => event.kind === 'stop').map((event) => event.minute * 60)
    const wakes = [...begins, ...stopMinutes]
    const follow = () => {
      const second = secondOfWeekNow()
      const run = runAt(soundscapeEvents, musicEvents, second)
      setRunEntryId(run?.entryId ?? null)
      setRunEndsAt(run !== null && run.endsInSec !== null ? Date.now() + run.endsInSec * 1000 - (Date.now() % 1000) : null)
      if (wakes.length === 0) return
      const wait = Math.min(...wakes.map((at) => ((at - second - 1 + SECONDS_PER_WEEK) % SECONDS_PER_WEEK) + 1))
      // Never one long timeout: it would come late by as long as the computer slept (wallClockTimeout.ts).
      handle = window.setTimeout(follow, Math.min(wait * 1000 - (Date.now() % 1000), CLOCK_CHECK_MS))
    }
    follow()
    return () => window.clearTimeout(handle)
  }, [schedule])
  // THE SESSION (docs/soundkeeper-session.md; soundkeeperSession.ts holds the
  // rules): regular mode follows what the listener plays, the schedule's run
  // is heard only while regular mode is stopped, the timer counts regular play.
  const sessionRef = useRef(INITIAL_SESSION)
  const [scheduleRunHeard, setScheduleRunHeard] = useState(false)
  const [sessionDeadline, setSessionDeadline] = useState<number | null>(null)
  const [timerEndsAt, setTimerEndsAt] = useState<number | null>(null)
  // Music the schedule started still counts as the schedule's until it has stopped.
  const [musicIsScheduled, setMusicIsScheduled] = useState(false)
  useEffect(() => {
    if (!musicHeard) setMusicIsScheduled(false)
  }, [musicHeard])
  // The soundscape as a pick reaches it (mixTransport.ts's playFromDashboard).
  const desktopSoundscapeHeard = scheduleRunHeard || (soundscapePreferences.enabled && soundscapeChannel)
  useEffect(() => {
    installMixSoundscape({
      heard: desktopSoundscapeHeard,
      set: (mode) => setSoundscapePreferences((current) => ({ ...current, enabled: mode === 'playing' })),
    })
    return () => installMixSoundscape(null)
  }, [desktopSoundscapeHeard])
  // Regular play is what the listener PLAYS, not what is heard (S3): a
  // soundscape whose channel is switched out plays silent and the session
  // keeps playing, its timer counting, as on the phone.
  const regularHeard = !scheduleRunHeard && ((musicHeard && !musicIsScheduled) || soundscapePreferences.enabled)
  const publishSession = useCallback(() => {
    const session = sessionRef.current
    setScheduleRunHeard(sourceOf(session) === 'schedule')
    setSessionDeadline(nextDeadline(session))
    setTimerEndsAt(session.timerEndsAt)
  }, [])
  useEffect(() => {
    sessionRef.current = advance(setScheduleEnabled(sessionRef.current, schedule.enabled), Date.now(), runEntryId)
    publishSession()
  }, [schedule.enabled, runEntryId, publishSession])
  // Keyed on the timer's DURATION, not its record (T6): setting the duration
  // it already has, or editing its quick-access presets, is no change.
  const timerSeconds = activeTimerSeconds(timer)
  useEffect(() => {
    const now = Date.now()
    const session = sessionRef.current
    if (regularHeard) sessionRef.current = playSession(session, now, timerSeconds > 0 ? timerSeconds : null)
    else if (session.regular === 'playing') sessionRef.current = pauseSession(session, now)
    publishSession()
  }, [regularHeard, timerSeconds, publishSession])
  // T2: a change of soundscape while playing counts the whole timer again;
  // the soundscape already in force, chosen again, is no change (P7).
  const activeSoundscapeId = soundscapePreferences.activePresetId
  const timerSecondsRef = useRef(timerSeconds)
  timerSecondsRef.current = timerSeconds
  const previousSoundscapeIdRef = useRef(activeSoundscapeId)
  useEffect(() => {
    if (previousSoundscapeIdRef.current === activeSoundscapeId) return
    previousSoundscapeIdRef.current = activeSoundscapeId
    const seconds = timerSecondsRef.current
    sessionRef.current = soundscapeChanged(sessionRef.current, Date.now(), seconds > 0 ? seconds : null)
    publishSession()
  }, [activeSoundscapeId, publishSession])
  useEffect(() => {
    if (sessionDeadline === null) return
    // A timer with a run waiting behind it hands over by a LONG crossfade
    // COMPLETE at the timer's end (docs/fades.md), so the hand-over is taken
    // LONG early, as at the timer's end.
    const handsOver = sessionRef.current.timerEndsAt === sessionDeadline && sessionRef.current.scheduledId !== null
    const at = handsOver ? sessionDeadline - FADE_LONG_SEC * 1000 : sessionDeadline
    return setWallClockTimeout(() => {
      const before = sessionRef.current
      sessionRef.current = advance(before, handsOver ? sessionDeadline : Date.now(), before.scheduledId)
      // A run waiting behind the timer takes over by crossfading (AudioControls'
      // scheduleEntryId), so only a timer with nothing after it pauses.
      if (before.regular === 'playing' && sessionRef.current.regular === 'stopped' && sourceOf(sessionRef.current) !== 'schedule') {
        // T3: the timer's end pauses what the listener plays.
        readNowPlaying().pauseMusic()
        setSoundscapePreferences((current) => (current.enabled ? { ...current, enabled: false } : current))
      }
      publishSession()
    }, at)
  }, [sessionDeadline, runEntryId, publishSession])
  // What the run plays (R2): its entry's soundscape, song set and volumes,
  // whatever the live switches and volumes say; its soundstage is playedSoundstage below.
  const runEntry: ScheduleEntry | null = scheduleRunHeard ? schedule.entries.find((entry) => entry.id === runEntryId) ?? null : null
  const wasAuditioning = useRef(false)
  const heardEntry = audition ?? runEntry
  const heardPreset = heardEntry?.presetId == null ? null : soundscapePresetList.find((preset) => preset.id === heardEntry.presetId) ?? null
  useEffect(() => {
    if (editingSoundscapes) {
      soundscapeEngine.apply(editorSoundscape)
      return
    }
    soundscapeEngine.apply(heardEntry !== null
      ? (heardPreset !== null ? { ...applySoundscapePreset(soundscapePreferences, heardPreset, true), masterVolume: heardEntry.mix.soundscape } : { ...soundscapePreferences, enabled: false })
      : soundscapeChannel ? soundscapePreferences : { ...soundscapePreferences, enabled: false },
    // Into or between runs a change of soundscape is a LONG crossfade (docs/fades.md).
    audition || wasAuditioning.current ? FADE_SHORT_SEC : heardEntry !== null ? FADE_LONG_SEC : undefined)
  }, [editingSoundscapes, editorSoundscape, soundscapePreferences, soundscapeChannel, heardEntry, heardPreset, audition])
  // The entry's master volume: the desktop's stand-in for the phone's media
  // volume (Joe, 2026-12-06), and the stage every whole-output fade of
  // docs/fades.md is drawn on. A run fades in LONG from its start and a
  // change of entry moves the master over LONG; a run ending with nothing
  // after it, and a timer longer than TIMER_SHORT_MAX_SEC ending with nothing
  // after it, fade out LONG so as to be silent AT that moment (`fadingOut`).
  // The output stays silent until something is heard again. setOutputMaster
  // ramps from the level reached, so a change mid-fade carries on from there.
  const runMaster = runEntry === null ? 1 : volumeGain(runEntry.mix.device ?? 1)
  const [fadingOut, setFadingOut] = useState(false)
  const outputMaster = audition ? volumeGain(audition.mix.device ?? 1) : fadingOut ? 0 : runMaster
  const previousRunIdRef = useRef<string | null>(null)
  useEffect(() => {
    const runId = runEntry?.id ?? null
    const runStarted = runId !== null && previousRunIdRef.current === null
    previousRunIdRef.current = runId
    // Returning to a scheduled run should be as quick as opening the editor.
    const returning = wasAuditioning.current
    wasAuditioning.current = audition !== null
    if (audition || returning) {
      setOutputMaster(outputMaster, FADE_INSTANT_SEC)
      return
    }
    if (runStarted) setOutputMaster(0, FADE_INSTANT_SEC)
    setOutputMaster(outputMaster, fadingOut || runId !== null ? FADE_LONG_SEC : FADE_INSTANT_SEC)
  }, [outputMaster, fadingOut, runEntry?.id, audition])
  // Something STARTING to be heard (a run beginning, the listener pressing
  // play) ends a fade-out; what was already playing as it began does not.
  const heardKey = `${regularHeard}:${runEntry?.id ?? ''}`
  const previousHeardKeyRef = useRef(heardKey)
  useEffect(() => {
    if (heardKey !== previousHeardKeyRef.current && (regularHeard || runEntry !== null)) setFadingOut(false)
    previousHeardKeyRef.current = heardKey
  }, [heardKey, regularHeard, runEntry])
  useEffect(() => {
    const endsAt = runEntry !== null ? runEndsAt
      : timerEndsAt !== null && timerEndFadeSec(activeTimerSeconds(timer)) === FADE_LONG_SEC && !(schedule.enabled && runEntryId !== null) ? timerEndsAt
      : null
    if (endsAt === null) return
    return setWallClockTimeout(() => setFadingOut(true), endsAt - FADE_LONG_SEC * 1000)
  }, [runEntry, runEndsAt, timerEndsAt, timer, schedule.enabled, runEntryId])
  const runSetId = runEntry?.setId ?? null
  const runKey = runEntry === null ? null : `${runEntry.id}:${runSetId}`
  const previousRunKeyRef = useRef<string | null>(null)
  useEffect(() => {
    const previous = previousRunKeyRef.current
    previousRunKeyRef.current = runKey
    if (runKey === previous) return
    if (runKey !== null && runSetId !== null) {
      setMusicIsScheduled(true)
      void readNowPlaying().startMusic()
    } else if (previous !== null) {
      // A run without music following one with it takes the music out over the LONG fade (docs/fades.md).
      readNowPlaying().pauseMusic(runKey !== null ? FADE_LONG_SEC : undefined)
    }
  }, [runKey, runSetId])
  // The Dashboard's page: the pool list, or the timer's lengths (its dock's hourglass).
  // The dashboard's page (the phone's store, dashboardPage.ts): the pool's
  // songs, or what one of the dock's buttons opened in their place.
  const dashboardPage = useSyncExternalStore(subscribeDashboardPage, readDashboardPage)
  // A song's Thockdown Tags (songTagsEdit.ts: a hold on its card), shown in the
  // view it was held in and left with it.
  const songTagsId = useSyncExternalStore(subscribeSongTagsEdit, readSongTagsEdit)
  useEffect(() => { closeSongTags() }, [sidebarMode])
  // A press on the dock's song name scrolls the pool's list to that song.
  const [poolSongFocusRequest, setPoolSongFocusRequest] = useState<{ sequence: number; songId: number | null } | null>(null)
  const poolSongFocusSequence = useRef(0)
  const openPoolAtSong = useCallback((songId: number | null) => {
    poolSongFocusSequence.current += 1
    setPoolSongFocusRequest({ sequence: poolSongFocusSequence.current, songId })
    showDashboardPage('songs')
  }, [])
  // A soundscape picked on the dashboard becomes the one that plays: heard at
  // once while one is heard (crossfading), else only chosen.
  const pickDashboardSoundscape = useCallback((preset: SoundscapePreset) => {
    setSoundscapePreferences((current) => applySoundscapePreset(current, preset, current.enabled))
  }, [])
  const finishPoolSongFocus = useCallback((sequence: number) => {
    setPoolSongFocusRequest((request) => (request?.sequence === sequence ? null : request))
  }, [])
  const [musicActiveSlots, setMusicActiveSlots] = useState<import('@thockdown/visualizer/shared/audioPlayer').PlaylistSlot[]>([])
  const [musicSets, setMusicSets] = useState<MusicSet[]>(() =>
    FACTORY_MUSIC_SETS.map((set) => ({ ...set })),
  )
  const [musicPoolFilter, setMusicPoolFilter] = useState<MusicPoolFilter>(EMPTY_POOL_FILTER)
  // The Thockdown Tags narrowing the music pool (shared/songTags.ts), picked from the dashboard's pool line.
  const [musicPoolTags, setMusicPoolTags] = useState<PoolTag[]>(NO_POOL_TAGS)
  // The library choice narrowing the music pool (an artist, album or folder), from a pool list divider.
  const [musicLibraryChoice, setMusicLibraryChoice] = useState<LibraryChoice | null>(null)
  // The dashboard dock's six play preset slots (playPresetSlots.ts), saved as `soundkeeperPlayPresets`.
  const [playPresetSlots, setPlayPresetSlots] = useState<(PlayPresetSlot | null)[]>(() => slotsOf([]))
  // The audio output picked on the dashboard (a media device id; '' for the system's default).
  const [audioOutputDeviceId, setAudioOutputDeviceId] = useState('')
  useEffect(() => { installDesktopAudioConnection(setAudioOutputDeviceId) }, [])
  useEffect(() => { setRememberedOutput(audioOutputDeviceId) }, [audioOutputDeviceId])
  const [musicPlayMode, setMusicPlayModeState] = useState<PlayMode>('mix')
  // The order kept while the mix plays (musicPool.ts's PlayOrder): choosing an
  // order records it, so switching the mix off returns to it.
  const [musicPlayOrder, setMusicPlayOrder] = useState<PlayOrder>('folder')
  const setMusicPlayMode = useCallback((mode: PlayMode, order?: PlayOrder) => {
    setMusicPlayModeState(mode)
    setMusicPlayOrder((kept) => playOrderOf(mode, order ?? kept))
  }, [])
  const [musicChannel, setMusicChannel] = useState(true)
  // The EQ curve (shared/musicEqCurve.ts) and the soundstages (shared/soundstages.ts).
  const [musicEqCurve, setMusicEqCurve] = useState<EqPoint[]>(() => FLAT_EQ_CURVE.map((point) => ({ ...point })))
  const [soundstagePreferences, setSoundstagePreferences] = useState<SoundstagePreferences>(DEFAULT_SOUNDSTAGE_PREFERENCES)
  // Last-played song/position/playing-state restored from the previous session,
  // handed to AudioControls once as its "initial*" props (see below).
  const [musicRestoreSongId, setMusicRestoreSongId] = useState<number | null>(null)
  const [musicRestorePositionSec, setMusicRestorePositionSec] = useState(0)
  const [musicRestoreWasPlaying, setMusicRestoreWasPlaying] = useState(false)
  // Kept fresh by AudioControls; read by buildMenuStateSnapshot so the latest
  // song/position/playing-state is captured whenever app state is saved.
  const musicPlaybackRef = useRef<import('./components/AudioControls').MusicPlaybackSnapshot>({
    songId: null,
    positionSec: 0,
    wasPlaying: false,
  })
  const appStateSaveTimerRef = useRef<number | null>(null)
  const resettingAppStateRef = useRef(false)
  // Mirrors useSectionTabs' chapterBarMode so buildMenuStateSnapshot (defined
  // earlier than the hook call, since it depends on things the hook itself
  // depends on) can read the latest value without a definition-order cycle.
  const chapterBarModeRef = useRef<'tags' | 'tabs'>('tabs')
  const [restoredTabBarMode, setRestoredTabBarMode] = useState<'tags' | 'tabs' | null>(null)

  const externalNoteOriginalTextByIdRef = useRef<Map<string, string>>(new Map())
  const [externalFileConflictIds, setExternalFileConflictIds] = useState<ReadonlySet<string>>(() => new Set())
  // An open external note follows its file: taken over when the reader has
  // not edited the note, kept and marked unsaved when both changed
  // (externalFileSync.ts).
  useEffect(() => {
    const notesApi = window.thockdownNotes
    const externalFiles = window.thockdownExternalFiles
    if (!notesApi || !externalFiles) return
    return installExternalFileSync({
      noteDocuments,
      externalFiles,
      notes: notesApi,
      onBaseline: (noteId, text) => externalNoteOriginalTextByIdRef.current.set(noteId, text),
      onSummary: (summary, text) => setNotes((previous) => withSavedNote(previous, summary, text)),
      onConflict: (noteId, conflicted) => setExternalFileConflictIds((previous) => {
        if (previous.has(noteId) === conflicted) return previous
        const next = new Set(previous)
        if (conflicted) next.add(noteId)
        else next.delete(noteId)
        return next
      }),
    })
  }, [noteDocuments, setNotes])
  // A conflict lasts while the note is unsaved: every way it becomes clean
  // (a save from any route, an adoption, the file catching up) ends it, so
  // it is ended here, from the one fact they share, rather than at each.
  useEffect(() => {
    setExternalFileConflictIds((previous) => {
      if (previous.size === 0) return previous
      const unsaved = new Set(notes.filter((note) => note.hasUnsavedChanges).map((note) => note.id))
      const next = new Set([...previous].filter((noteId) => unsaved.has(noteId)))
      return next.size === previous.size ? previous : next
    })
  }, [notes])
  const pendingSidebarScrollRestoreRef = useRef<{ mode: SidebarMode; scrollTop: number } | null>(null)
  // Stay here rather than move into useEditorSectionMount: activateNote and
  // queueAppStateSave (both still in App.tsx) also read/write these, and
  // the hook receives them as injected refs, same as latestEditorTextRef.

  const externalOpenQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingExternalImportPathsRef = useRef<Set<string>>(new Set())
  const sidebarTextureRef = useRef<HTMLDivElement | null>(null)

  const editorRuntimeMetrics = useMemo(
    () => resolveEditorRuntimeMetrics(editorStyle, editorFontSize, editorSpacing, editorGlyphPaddingPx),
    // editorFontLoadVersion isn't read here -- it's a counter bumped once a
    // custom font finishes loading, the only signal that font metrics may
    // have changed even though the style/size/spacing inputs above haven't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorStyle, editorFontSize, editorSpacing, editorGlyphPaddingPx, editorFontLoadVersion],
  )

  const editorFontFamily = useMemo(() => resolveEditorFontFamily(editorStyle), [editorStyle])
  // Every textured surface's image and tint (packages/look/textures/useLookTextures.ts).
  const textureVariables = useLookTextures(textureMaterials, textureEnabled)
  // Everything the visual loadout decides about the look, in one place
  // (packages/look/loadoutTheme.ts), which the mobile app uses as well.
  const theme = useMemo(() => themeFrame({
    borderRadiusRegularPx,
    spacingRegularPx,
    borderAlphaPercent,
    boxShadowAlphaPercent,
    highlightColors,
    editorTextColors,
    glaze: glazeSettings,
    filterInvert,
    filterSepia,
    filterHueRotate,
    filterBrightness,
    filterContrast,
    filterSaturate,
    filterColorize,
    filterColorizeHue,
  }, {
    isPreviewMode: activeSection?.isPreviewMode ?? false,
    colorGrading: features.colorGrading,
  }), [
    features.colorGrading,
    borderRadiusRegularPx,
    spacingRegularPx,
    borderAlphaPercent,
    boxShadowAlphaPercent,
    highlightColors,
    editorTextColors,
    glazeSettings,
    filterInvert,
    filterSepia,
    filterHueRotate,
    filterBrightness,
    filterContrast,
    filterSaturate,
    filterColorize,
    filterColorizeHue,
    activeSection?.isPreviewMode,
  ])

  useEffect(() => {
    const textureApi = window.thockdownTextures
    if (!textureApi) return

    const keep: TextureCacheRequest[] = [
      {
        surface: 'appGrid',
        width: TEXTURE_REPEAT_TILE_SIZE,
        height: TEXTURE_REPEAT_TILE_SIZE,
        seed: textureMaterials.appGrid.seed,
        textureStrength: textureMaterials.appGrid.textureStrength,
        granularity: textureMaterials.appGrid.granularity,
        vSteps: textureMaterials.appGrid.vSteps,
        algorithmVersion: TEXTURE_ALGORITHM_VERSION,
      },
      {
        surface: 'sidebarContent',
        width: TEXTURE_REPEAT_TILE_SIZE,
        height: TEXTURE_REPEAT_TILE_SIZE,
        seed: textureMaterials.sidebarContent.seed,
        textureStrength: textureMaterials.sidebarContent.textureStrength,
        granularity: textureMaterials.sidebarContent.granularity,
        vSteps: textureMaterials.sidebarContent.vSteps,
        algorithmVersion: TEXTURE_ALGORITHM_VERSION,
      },
      {
        surface: 'editorEditText',
        width: TEXTURE_REPEAT_TILE_SIZE,
        height: TEXTURE_REPEAT_TILE_SIZE,
        seed: textureMaterials.editorEditText.seed,
        textureStrength: textureMaterials.editorEditText.textureStrength,
        granularity: textureMaterials.editorEditText.granularity,
        vSteps: textureMaterials.editorEditText.vSteps,
        algorithmVersion: TEXTURE_ALGORITHM_VERSION,
      },
      {
        surface: 'editorRenderText',
        width: TEXTURE_REPEAT_TILE_SIZE,
        height: TEXTURE_REPEAT_TILE_SIZE,
        seed: textureMaterials.editorRenderText.seed,
        textureStrength: textureMaterials.editorRenderText.textureStrength,
        granularity: textureMaterials.editorRenderText.granularity,
        vSteps: textureMaterials.editorRenderText.vSteps,
        algorithmVersion: TEXTURE_ALGORITHM_VERSION,
      },
    ]

    void textureApi.purgeCachedTextures({ keep, maxEntries: 96, maxAgeMs: 1000 * 60 * 60 * 24 * 14 })
  }, [
    textureMaterials,
  ])

  const customCursorSettings: CustomCursorSettings = useMemo(() => ({
    // Never on Linux, whatever the setting says (shared/platform.ts).
    enabled: customCursorEnabled && !IS_LINUX_DESKTOP,
    dotColor: customCursorDotColor,
    centerColor: customCursorCenterColor,
    trailColor: customCursorTrailColor,
    dotCount: customCursorDotCount,
    radiusPx: customCursorRadiusPx,
    spinHz: customCursorSpinHz,
    trailThicknessPx: customCursorTrailThicknessPx,
    trailFadeMs: customCursorTrailFadeMs,
    dotSizePx: customCursorDotSizePx,
    centerSizePx: customCursorCenterSizePx,
    haloColor: customCursorHaloColor,
    haloRadiusPx: customCursorHaloRadiusPx,
    haloFalloff: customCursorHaloFalloff,
    pulseMagnitude: customCursorPulseMagnitude,
    pulseHz: customCursorPulseHz,
    clickRamp: customCursorClickRamp,
    clickSkew: customCursorClickSkew,
    clickSpeedX: customCursorClickSpeedX,
    clickMaxSpeed: customCursorClickMaxSpeed,
    clickMinHoldMs: customCursorClickMinHoldMs,
    clickBalance: customCursorClickBalance,
  }), [
    customCursorEnabled,
    customCursorDotColor,
    customCursorCenterColor,
    customCursorTrailColor,
    customCursorDotCount,
    customCursorRadiusPx,
    customCursorSpinHz,
    customCursorTrailThicknessPx,
    customCursorTrailFadeMs,
    customCursorDotSizePx,
    customCursorCenterSizePx,
    customCursorHaloColor,
    customCursorHaloRadiusPx,
    customCursorHaloFalloff,
    customCursorPulseMagnitude,
    customCursorPulseHz,
    customCursorClickRamp,
    customCursorClickSkew,
    customCursorClickSpeedX,
    customCursorClickMaxSpeed,
    customCursorClickMinHoldMs,
    customCursorClickBalance,
  ])

  const updateTextureMaterial = useCallback((surface: TextureSurfaceKey, updater: (current: TextureMaterialSettings) => TextureMaterialSettings) => {
    setTextureMaterials((previous) => {
      const next = cloneTextureMaterials(previous)
      next[surface] = updater(next[surface])
      return next
    })
  }, [])

  const setHighlightColorCss = useCallback((key: HighlightColorKey, css: string) => {
    setHighlightColors((previous) => (previous[key] === css ? previous : { ...previous, [key]: css }))
  }, [])

  const setEditorTextColorCss = useCallback((target: EditorTextColorTargetKey, css: string) => {
    setEditorTextColors((previous) => (previous[target] === css ? previous : { ...previous, [target]: css }))
  }, [])

  const setTextureMaterial = useCallback((surface: TextureSurfaceKey, material: TextureMaterialSettings) => {
    updateTextureMaterial(surface, () => cloneTextureMaterial(material))
  }, [updateTextureMaterial])

  const applyDarkModePreset = useCallback((key: DarkModeKey) => {
    setDarkMode(key)
    const v = DARK_MODE_PRESET_VALUES[key]
    setFilterInvert(v.filterInvert)
    setFilterSepia(v.filterSepia)
    setFilterHueRotate(v.filterHueRotate)
    setFilterBrightness(v.filterBrightness)
    setFilterContrast(v.filterContrast)
    setFilterSaturate(v.filterSaturate)
    setFilterColorize(v.filterColorize)
    setFilterColorizeHue(v.filterColorizeHue)
  }, [])

  const captureUiLayoutLoadout = useCallback((): UiLayoutLoadout => {
    return {
      borderRadiusRegularPx,
      spacingRegularPx,
      borderAlphaPercent,
      boxShadowAlphaPercent,
      glaze: glazeSettings,
      boxBevel,
      darkMode,
      filterInvert,
      filterSepia,
      filterHueRotate,
      filterBrightness,
      filterContrast,
      filterSaturate,
      filterColorize,
      filterColorizeHue,
      highlightColors: {
        caret: highlightColors.caret,
        search: highlightColors.search,
        selectionEdit: highlightColors.selectionEdit,
        selectionRender: highlightColors.selectionRender,
        textBase: highlightColors.textBase,
        textEmbossEdit: highlightColors.textEmbossEdit,
        textEmbossRender: highlightColors.textEmbossRender,
        textEmbossUi: highlightColors.textEmbossUi,
        background: highlightColors.background,
        topBackground: highlightColors.topBackground,
        bottomBackground: highlightColors.bottomBackground,
        gridOutline: highlightColors.gridOutline,
        grid: highlightColors.grid,
        gutterBackground: highlightColors.gutterBackground,
        immersiveScrollThumb: highlightColors.immersiveScrollThumb,
        flowTrail: highlightColors.flowTrail,
        spellCheck: highlightColors.spellCheck,
        reviewLine: highlightColors.reviewLine,
        warningLine: highlightColors.warningLine,
        lineNumber: highlightColors.lineNumber,
        base: highlightColors.base,
        inputFields: highlightColors.inputFields,
        appButtons: highlightColors.appButtons,
        markdownHeadline: highlightColors.markdownHeadline,
        markdownList: highlightColors.markdownList,
        markdownBlockquote: highlightColors.markdownBlockquote,
        markdownCode: highlightColors.markdownCode,
        markdownChecked: highlightColors.markdownChecked,
        markdownUnchecked: highlightColors.markdownUnchecked,
      },
      editorTextColors: {
        editorEditText: editorTextColors.editorEditText,
        editorRenderText: editorTextColors.editorRenderText,
      },
      textureMaterials: cloneTextureMaterials(textureMaterials),
      cursorDotColor: customCursorDotColor,
      cursorCenterColor: customCursorCenterColor,
      cursorTrailColor: customCursorTrailColor,
      cursorDotCount: customCursorDotCount,
      cursorRadiusPx: customCursorRadiusPx,
      cursorSpinHz: customCursorSpinHz,
      cursorTrailThicknessPx: customCursorTrailThicknessPx,
      cursorTrailFadeMs: customCursorTrailFadeMs,
      cursorDotSizePx: customCursorDotSizePx,
      cursorCenterSizePx: customCursorCenterSizePx,
      cursorHaloColor: customCursorHaloColor,
      cursorHaloRadiusPx: customCursorHaloRadiusPx,
      cursorHaloFalloff: customCursorHaloFalloff,
      cursorPulseMagnitude: customCursorPulseMagnitude,
      cursorPulseHz: customCursorPulseHz,
      cursorClickRamp: customCursorClickRamp,
      cursorClickSkew: customCursorClickSkew,
      cursorClickSpeedX: customCursorClickSpeedX,
      cursorClickMaxSpeed: customCursorClickMaxSpeed,
      cursorClickMinHoldMs: customCursorClickMinHoldMs,
      cursorClickBalance: customCursorClickBalance,
      caretSizeDeviationPx,
      caretOutlineWidthPx,
      caretOutlineColor,
      caretHaloSpreadPx,
      caretHaloBlurPx,
      caretHaloColor,
      visualizerColors,
    }
  }, [
    borderRadiusRegularPx,
    spacingRegularPx,
    borderAlphaPercent,
    boxShadowAlphaPercent,
    glazeSettings,
    boxBevel,
    darkMode,
    filterInvert,
    filterSepia,
    filterHueRotate,
    filterBrightness,
    filterContrast,
    filterSaturate,
    filterColorize,
    filterColorizeHue,
    textureMaterials,
    highlightColors,
    editorTextColors,
    customCursorDotColor,
    customCursorCenterColor,
    customCursorTrailColor,
    customCursorDotCount,
    customCursorRadiusPx,
    customCursorSpinHz,
    customCursorTrailThicknessPx,
    customCursorTrailFadeMs,
    customCursorDotSizePx,
    customCursorCenterSizePx,
    customCursorHaloColor,
    customCursorHaloRadiusPx,
    customCursorHaloFalloff,
    customCursorPulseMagnitude,
    customCursorPulseHz,
    customCursorClickRamp,
    customCursorClickSkew,
    customCursorClickSpeedX,
    customCursorClickMaxSpeed,
    customCursorClickMinHoldMs,
    customCursorClickBalance,
    caretSizeDeviationPx,
    caretOutlineWidthPx,
    caretOutlineColor,
    caretHaloSpreadPx,
    caretHaloBlurPx,
    caretHaloColor,
    visualizerColors,
  ])

  const applyUiLayoutLoadout = useCallback((loadoutInput: unknown) => {
    const loadout = normalizeUiLoadoutForSignature(loadoutInput)
    setBorderRadiusRegularPx(
      clamp(
        Math.round(loadout.borderRadiusRegularPx),
        BORDER_RADIUS_REGULAR_MIN_PX,
        BORDER_RADIUS_REGULAR_MAX_PX,
      ),
    )
    setSpacingRegularPx(
      clamp(
        Math.round(loadout.spacingRegularPx),
        SPACING_REGULAR_MIN_PX,
        SPACING_REGULAR_MAX_PX,
      ),
    )
    setBorderAlphaPercent(
      clamp(
        Math.round(loadout.borderAlphaPercent),
        BORDER_ALPHA_PERCENT_MIN,
        BORDER_ALPHA_PERCENT_MAX,
      ),
    )
    setBoxShadowAlphaPercent(
      clamp(
        Math.round(loadout.boxShadowAlphaPercent),
        BOX_SHADOW_ALPHA_PERCENT_MIN,
        BOX_SHADOW_ALPHA_PERCENT_MAX,
      ),
    )
    setGlazeSettings(sanitizeGlazeSettings(loadout.glaze, DEFAULT_GLAZE_SETTINGS))
    setBoxBevel(sanitizeBoxBevel(loadout.boxBevel))
    // Apply darkMode preset to sliders; individual filter values from the
    // loadout then override preset values if they were customised further.
    applyDarkModePreset(loadout.darkMode ?? 'none')
    setFilterInvert(loadout.filterInvert ?? 0)
    setFilterSepia(loadout.filterSepia ?? 0)
    setFilterHueRotate(loadout.filterHueRotate ?? 0)
    setFilterBrightness(loadout.filterBrightness ?? 1)
    setFilterContrast(loadout.filterContrast ?? 1)
    setFilterSaturate(loadout.filterSaturate ?? 0.5)
    setFilterColorize(loadout.filterColorize ?? 0)
    setFilterColorizeHue(loadout.filterColorizeHue ?? 0)
    setHighlightColors({
      caret: loadout.highlightColors.caret,
      search: loadout.highlightColors.search,
      selectionEdit: loadout.highlightColors.selectionEdit,
      selectionRender: loadout.highlightColors.selectionRender,
      textBase: loadout.highlightColors.textBase,
      textEmbossEdit: loadout.highlightColors.textEmbossEdit,
      textEmbossRender: loadout.highlightColors.textEmbossRender,
      textEmbossUi: loadout.highlightColors.textEmbossUi,
      background: loadout.highlightColors.background,
      topBackground: loadout.highlightColors.topBackground,
      bottomBackground: loadout.highlightColors.bottomBackground,
      gridOutline: loadout.highlightColors.gridOutline,
      grid: loadout.highlightColors.grid,
      gutterBackground: loadout.highlightColors.gutterBackground,
      immersiveScrollThumb: loadout.highlightColors.immersiveScrollThumb ?? DEFAULT_HIGHLIGHT_COLORS.immersiveScrollThumb,
      flowTrail: loadout.highlightColors.flowTrail ?? DEFAULT_HIGHLIGHT_COLORS.flowTrail,
      spellCheck: loadout.highlightColors.spellCheck,
      reviewLine: loadout.highlightColors.reviewLine,
      warningLine: loadout.highlightColors.warningLine,
      lineNumber: loadout.highlightColors.lineNumber,
      base: loadout.highlightColors.base,
      inputFields: loadout.highlightColors.inputFields,
      appButtons: loadout.highlightColors.appButtons,
      markdownHeadline: loadout.highlightColors.markdownHeadline,
      markdownList: loadout.highlightColors.markdownList,
      markdownBlockquote: loadout.highlightColors.markdownBlockquote,
      markdownCode: loadout.highlightColors.markdownCode,
      markdownChecked: loadout.highlightColors.markdownChecked,
      markdownUnchecked: loadout.highlightColors.markdownUnchecked,
    })
    setEditorTextColors({
      editorEditText: loadout.editorTextColors.editorEditText,
      editorRenderText: loadout.editorTextColors.editorRenderText,
    })
    setTextureMaterials(cloneTextureMaterials(loadout.textureMaterials))
    setCustomCursorDotColor(loadout.cursorDotColor ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.dotColor)
    setCustomCursorCenterColor(loadout.cursorCenterColor ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.centerColor)
    setCustomCursorTrailColor(loadout.cursorTrailColor ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.trailColor)
    setCustomCursorDotCount(clamp(
      loadout.cursorDotCount ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.dotCount,
      CURSOR_DOT_COUNT_MIN, CURSOR_DOT_COUNT_MAX,
    ))
    setCustomCursorRadiusPx(clamp(
      loadout.cursorRadiusPx ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.radiusPx,
      CURSOR_RADIUS_MIN_PX, CURSOR_RADIUS_MAX_PX,
    ))
    setCustomCursorSpinHz(clamp(
      loadout.cursorSpinHz ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.spinHz,
      CURSOR_SPIN_HZ_MIN, CURSOR_SPIN_HZ_MAX,
    ))
    setCustomCursorTrailThicknessPx(clamp(
      loadout.cursorTrailThicknessPx ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.trailThicknessPx,
      CURSOR_TRAIL_THICKNESS_MIN_PX, CURSOR_TRAIL_THICKNESS_MAX_PX,
    ))
    setCustomCursorTrailFadeMs(clamp(
      loadout.cursorTrailFadeMs ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.trailFadeMs,
      CURSOR_TRAIL_FADE_MIN_MS, CURSOR_TRAIL_FADE_MAX_MS,
    ))
    setCustomCursorDotSizePx(clamp(
      loadout.cursorDotSizePx ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.dotSizePx,
      CURSOR_DOT_SIZE_MIN_PX, CURSOR_DOT_SIZE_MAX_PX,
    ))
    setCustomCursorCenterSizePx(clamp(
      loadout.cursorCenterSizePx ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.centerSizePx,
      CURSOR_CENTER_SIZE_MIN_PX, CURSOR_CENTER_SIZE_MAX_PX,
    ))
    setCustomCursorHaloColor(loadout.cursorHaloColor ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.haloColor)
    setCustomCursorHaloRadiusPx(clamp(
      loadout.cursorHaloRadiusPx ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.haloRadiusPx,
      CURSOR_HALO_RADIUS_MIN_PX, CURSOR_HALO_RADIUS_MAX_PX,
    ))
    setCustomCursorHaloFalloff(clamp(
      loadout.cursorHaloFalloff ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.haloFalloff,
      CURSOR_HALO_FALLOFF_MIN, CURSOR_HALO_FALLOFF_MAX,
    ))
    setCustomCursorPulseMagnitude(clamp(
      loadout.cursorPulseMagnitude ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseMagnitude,
      CURSOR_PULSE_MAGNITUDE_MIN, CURSOR_PULSE_MAGNITUDE_MAX,
    ))
    setCustomCursorPulseHz(clamp(
      loadout.cursorPulseHz ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseHz,
      CURSOR_PULSE_HZ_MIN, CURSOR_PULSE_HZ_MAX,
    ))
    setCustomCursorClickRamp(clamp(
      loadout.cursorClickRamp ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.clickRamp,
      CURSOR_CLICK_RAMP_MIN, CURSOR_CLICK_RAMP_MAX,
    ))
    setCustomCursorClickSkew(clamp(
      loadout.cursorClickSkew ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSkew,
      CURSOR_CLICK_SKEW_MIN, CURSOR_CLICK_SKEW_MAX,
    ))
    setCustomCursorClickSpeedX(clamp(
      loadout.cursorClickSpeedX ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSpeedX,
      CURSOR_CLICK_SPEED_X_MIN, CURSOR_CLICK_SPEED_X_MAX,
    ))
    setCustomCursorClickMaxSpeed(clamp(
      loadout.cursorClickMaxSpeed ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMaxSpeed,
      CURSOR_CLICK_MAX_SPEED_MIN, CURSOR_CLICK_MAX_SPEED_MAX,
    ))
    setCustomCursorClickMinHoldMs(clamp(
      loadout.cursorClickMinHoldMs ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMinHoldMs,
      CURSOR_CLICK_MIN_HOLD_MIN_MS, CURSOR_CLICK_MIN_HOLD_MAX_MS,
    ))
    setCustomCursorClickBalance(clamp(
      loadout.cursorClickBalance ?? DEFAULT_CUSTOM_CURSOR_SETTINGS.clickBalance,
      CURSOR_CLICK_BALANCE_MIN, CURSOR_CLICK_BALANCE_MAX,
    ))
    setCaretSizeDeviationPx(clamp(
      Math.round(loadout.caretSizeDeviationPx ?? DEFAULT_CARET_SETTINGS.sizeDeviationPx),
      CARET_SIZE_DEVIATION_MIN_PX, CARET_SIZE_DEVIATION_MAX_PX,
    ))
    setCaretOutlineWidthPx(clamp(
      Math.round(loadout.caretOutlineWidthPx ?? DEFAULT_CARET_SETTINGS.outlineWidthPx),
      CARET_OUTLINE_WIDTH_MIN_PX, CARET_OUTLINE_WIDTH_MAX_PX,
    ))
    setCaretOutlineColor(loadout.caretOutlineColor ?? DEFAULT_CARET_SETTINGS.outlineColor)
    setCaretHaloSpreadPx(clamp(
      Math.round(loadout.caretHaloSpreadPx ?? DEFAULT_CARET_SETTINGS.haloSpreadPx),
      CARET_HALO_SPREAD_MIN_PX, CARET_HALO_SPREAD_MAX_PX,
    ))
    setCaretHaloBlurPx(clamp(
      Math.round(loadout.caretHaloBlurPx ?? DEFAULT_CARET_SETTINGS.haloBlurPx),
      CARET_HALO_BLUR_MIN_PX, CARET_HALO_BLUR_MAX_PX,
    ))
    setCaretHaloColor(loadout.caretHaloColor ?? DEFAULT_CARET_SETTINGS.haloColor)
    setVisualizerColors(loadout.visualizerColors)
  }, [applyDarkModePreset])

  const capturedUiLayoutLoadout = useMemo(
    () => captureUiLayoutLoadout(),
    [captureUiLayoutLoadout],
  )

  const currentUiLoadoutSignature = useMemo(
    () => buildUiLoadoutSignature(capturedUiLayoutLoadout),
    [capturedUiLayoutLoadout],
  )

  // --- Loadout entry derivations (per current uiMode) -----------------------

  const layoutEntriesForCurrentMode = useMemo(() => layoutsOfMode({ entries: uiLoadoutEntries, mode: uiMode }), [uiLoadoutEntries, uiMode])
  const activeEntryForCurrentMode = useMemo(() => activeLayoutOf({ entries: uiLoadoutEntries, mode: uiMode }), [uiLoadoutEntries, uiMode])
  const factoryPresetEntriesForCurrentMode = useMemo(() => layoutEntriesForCurrentMode.filter((entry) => idKind(entry.id) === 'factory'), [layoutEntriesForCurrentMode])
  const customSlotEntriesForCurrentMode = useMemo(() => layoutEntriesForCurrentMode.filter((entry) => idKind(entry.id) === 'custom'), [layoutEntriesForCurrentMode])

  // --- Loadout actions --------------------------------------------------

  /**
   * A layout switch is ONE transaction: every texture image the new look
   * needs is brought into the texture store, decoded, BEFORE any of its state
   * changes, and then all of it is set in one batch, so its first render
   * shows the new colours, geometry and textures together. Applying first
   * and letting each texture follow on its own showed the new colours over
   * the old textures, then each surface changing in its own frame, and the
   * backdrop panels empty for up to a second (packages/look/textures/textureStore.ts).
   *
   * `layoutTargetRef` is WHERE A SWITCH UNDER WAY IS HEADING: the mode and
   * the layout rows, which change in the same render as the look (rows naming
   * another active layout than the one on screen would have the edit debounce
   * write the old look into it). The look shown is always the target's own
   * active layout, read when it is shown, so mode, rows and look cannot come
   * from different presses. Whatever arrives while a switch is being prepared
   * changes the target, and every press reads it (`layoutTarget`) rather than
   * what is still on screen. Null while nothing is under way.
   */
  const layoutTargetRef = useRef<LayoutTarget | null>(null)
  const shownLayoutsRef = useRef<LayoutTarget>({ entries: uiLoadoutEntries, mode: uiMode })
  shownLayoutsRef.current = { entries: uiLoadoutEntries, mode: uiMode }
  const liveLayoutSignatureRef = useRef(currentUiLoadoutSignature)
  liveLayoutSignatureRef.current = currentUiLoadoutSignature
  /** New rows under the same look. Readable at once: the next action may start before the render that shows them. */
  const setShownLayoutEntries = useCallback((entries: UiLoadoutEntry[]) => {
    shownLayoutsRef.current = { ...shownLayoutsRef.current, entries }
    setUiLoadoutEntries(entries)
  }, [])
  const layoutTarget = useCallback(() => layoutTargetRef.current ?? shownLayoutsRef.current, [])
  const lookSwitchTicketRef = useRef(0)
  /**
   * An edit of a layout not yet written to it (the debounce below), with the
   * layout it was made in. Written before anything that reads or copies the
   * layouts, before another look is shown, and at quit.
   */
  const pendingLayoutEditRef = useRef<{ id: number; payload: UiLayoutLoadout; timer: number } | null>(null)
  const flushLayoutEdit = useCallback(async () => {
    const pending = pendingLayoutEditRef.current
    if (!pending || !window.thockdownLoadouts) return
    window.clearTimeout(pending.timer)
    pendingLayoutEditRef.current = null
    try {
      const { entries } = await window.thockdownLoadouts.edit(pending.id, pending.payload)
      if (layoutTargetRef.current) layoutTargetRef.current = { ...layoutTargetRef.current, entries }
      else setShownLayoutEntries(entries)
    } catch (error) {
      console.error('Failed to edit a UI layout', error)
    }
  }, [setShownLayoutEntries])

  const showLayouts = useCallback((change: Partial<LayoutTarget>) => {
    const target = { ...layoutTarget(), ...change }
    const ticket = ++lookSwitchTicketRef.current
    const entry = activeLayoutOf(target)
    if (!entry) {
      layoutTargetRef.current = null
      setUiLoadoutEntries(target.entries)
      setUiMode(target.mode)
      return
    }
    layoutTargetRef.current = target
    const materials = normalizeUiLoadoutForSignature(entry.payload).textureMaterials
    void prepareLookTextures(lookTextureRequests(materials), textureEnabled).catch((error) => {
      // A texture that could not be made is no reason to leave the old look up.
      console.error('Failed to prepare a layout\'s textures', error)
    }).then(() => {
      if (ticket !== lookSwitchTicketRef.current) return
      // The controls ease their colours, borders and shadows for hover and
      // press. A layout switch is not one of those: left on, ~80 controls
      // faded from the old look over 150-200ms while the panels around them
      // had already changed (measured: ~480 transitions started per switch),
      // so the switch read as a slow smear rather than one change. So the
      // look is committed synchronously with transitions off and its style
      // resolved once while they are; turning them back on then starts
      // nothing, because nothing changes after that.
      const root = document.documentElement
      root.dataset.lookSwitch = ''
      const shown = layoutTargetRef.current ?? target
      layoutTargetRef.current = null
      // An edit made while this look was being prepared belongs to the one it replaces.
      void flushLayoutEdit()
      flushSync(() => {
        setUiLoadoutEntries(shown.entries)
        setUiMode(shown.mode)
        applyUiLayoutLoadout((activeLayoutOf(shown) ?? entry).payload)
      })
      void getComputedStyle(root).color
      delete root.dataset.lookSwitch
    })
  }, [applyUiLayoutLoadout, flushLayoutEdit, layoutTarget, textureEnabled])

  /**
   * Every action on the layouts goes through here, one after the other, so
   * each starts from the rows the one before it left. The rows it returns are
   * shown, and with them the look, where the active layout is no longer the
   * one on screen (another became active, or it was restored or reset).
   */
  const layoutActionsRef = useRef<Promise<void>>(Promise.resolve())
  const changeLoadouts = useCallback((action: (api: UiLoadoutApi, target: LayoutTarget) => Promise<UiLoadoutListResult | null>): Promise<void> => {
    const run = async () => {
      const api = window.thockdownLoadouts
      if (!api) return
      try {
        await flushLayoutEdit()
        const result = await action(api, layoutTarget())
        if (!result) return
        const { entries } = result
        const active = activeLayoutOf({ ...layoutTarget(), entries })
        if (!layoutTargetRef.current && active?.signature === liveLayoutSignatureRef.current) setShownLayoutEntries(entries)
        else showLayouts({ entries })
      } catch (error) {
        console.error('Failed to change UI layouts', error)
      }
    }
    layoutActionsRef.current = layoutActionsRef.current.then(run)
    return layoutActionsRef.current
  }, [flushLayoutEdit, layoutTarget, showLayouts, setShownLayoutEntries])

  const selectLoadoutPreset = useCallback((id: number) => changeLoadouts((api) => api.setActive(id)), [changeLoadouts])
  const createLoadout = useCallback(() => changeLoadouts((api, { mode }) => api.create(mode)), [changeLoadouts])
  /** The dock's reset: the active layout becomes NEUTRAL_BASE, as an edit like any other. */
  const resetActiveLoadout = useCallback(() => changeLoadouts(async (api, target) => {
    const active = activeLayoutOf(target)
    return active ? api.edit(active.id, NEUTRAL_LOADOUT) : null
  }), [changeLoadouts])

  // Holding right-click on a layout of the reader's own exports it. The hold
  // is armHold's (so it announces itself on the cursor, at the threshold
  // every "I mean it" hold uses), on pointer events.
  const customLoadoutExportHoldRef = useRef<{ pointerId: number; cancel: () => void } | null>(null)

  const cancelCustomLoadoutExportHold = useCallback(() => {
    customLoadoutExportHoldRef.current?.cancel()
    customLoadoutExportHoldRef.current = null
  }, [])

  const handleCustomLoadoutSlotRightPointerDown = useCallback((event: PointerEvent<HTMLButtonElement>, entryId: number) => {
    if (event.button !== 2) return
    cancelCustomLoadoutExportHold()
    const cancel = armHold(() => {
      customLoadoutExportHoldRef.current = null
      void flushLayoutEdit().then(() => window.thockdownLoadouts?.exportTdlEntry(entryId)).catch((error) => reportActionFailure('Layout not exported', error))
    }, HOLD_COMMIT_MS)
    customLoadoutExportHoldRef.current = { pointerId: event.pointerId, cancel }
  }, [cancelCustomLoadoutExportHold, flushLayoutEdit])

  // The right press is the button's own gesture; no menu ever follows it.
  const handleCustomLoadoutSlotContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
  }, [])

  useEffect(() => cancelCustomLoadoutExportHold, [cancelCustomLoadoutExportHold])

  const exportLayoutsTdl = useCallback(async () => {
    if (!window.thockdownLoadouts) return
    try {
      await flushLayoutEdit()
      await window.thockdownLoadouts.exportTdl()
    } catch (error) {
      reportActionFailure('Layouts not exported', error)
    }
  }, [flushLayoutEdit])

  const importLayoutsTdl = useCallback(async () => {
    try {
      // Outside the row of actions: the file dialog is up for as long as the reader likes.
      await window.thockdownLoadouts?.importTdl()
      await changeLoadouts((api) => api.list())
    } catch (error) {
      reportActionFailure('Layouts not imported', error)
    }
  }, [changeLoadouts])

  // The mode changes in the same render as the look it brings, once that
  // look's textures are ready (showLayouts).
  const toggleUiMode = useCallback(() => {
    void flushLayoutEdit()
    showLayouts({ mode: layoutTarget().mode === 'light' ? 'dark' : 'light' })
  }, [flushLayoutEdit, layoutTarget, showLayouts])

  /**
   * Steps the mode's layout to the next (+1) or previous (-1) preset,
   * wrapping, in the order the options panel lists them: the factory presets,
   * then the reader's own. The choice is persisted as a press on the preset's
   * button is.
   */
  const stepLayoutPreset = useCallback((direction: 1 | -1) => {
    void changeLoadouts(async (api, target) => {
      const cycle = layoutsOfMode(target)
      if (cycle.length === 0) return null
      const current = cycle.findIndex((entry) => entry.isActive)
      const next = current < 0
        ? (direction > 0 ? 0 : cycle.length - 1)
        : (current + direction + cycle.length) % cycle.length
      return api.setActive(cycle[next].id)
    })
  }, [changeLoadouts])

  // Runs once persistence has fully restored appState (including uiMode,
  // set deep inside the bootstrap effect further below). Firing this on
  // plain mount (`[]`) instead of `[persistenceReady]` was the bug: uiMode
  // is a state value closed over at the time this effect was created, and
  // with an empty dependency array that's permanently the initial 'light'
  // default â€” no matter what the bootstrap effect later restores it to.
  // That meant every launch re-applied the light-mode loadout's payload
  // (colors, filters, glaze, audio, everything â€” see showLayouts)
  // over whatever appState had just correctly restored, even when the app
  // was last closed in dark mode. Gating on persistenceReady means this
  // effect's closure is freshly created on the render where uiMode already
  // holds its final restored value.
  useEffect(() => {
    if (!persistenceReady) return
    if (!window.thockdownLoadouts) return
    let cancelled = false

    void window.thockdownLoadouts.list()
      .then((result) => {
        if (cancelled) return
        showLayouts({ entries: result.entries })
      })
      .catch((error) => {
        console.error('Failed to load UI loadouts', error)
      })

    return () => {
      cancelled = true
    }
    // uiMode is intentionally excluded: manual light/dark toggling already
    // applies the target mode's loadout itself (see toggleUiMode) â€” this
    // effect's job is only the one-time apply-on-launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistenceReady])

  // Debounced: whenever the live captured state drifts from the active entry
  // for the current mode, it is written into that entry: an edit.
  useEffect(() => {
    if (!window.thockdownLoadouts || !activeEntryForCurrentMode) return
    if (pendingLayoutEditRef.current) window.clearTimeout(pendingLayoutEditRef.current.timer)
    pendingLayoutEditRef.current = activeEntryForCurrentMode.signature === currentUiLoadoutSignature ? null : {
      id: activeEntryForCurrentMode.id,
      payload: capturedUiLayoutLoadout,
      timer: window.setTimeout(() => { void flushLayoutEdit() }, LAYOUT_EDIT_DEBOUNCE_MS),
    }
  }, [activeEntryForCurrentMode, currentUiLoadoutSignature, capturedUiLayoutLoadout, flushLayoutEdit])
  useEffect(() => () => window.clearTimeout(pendingLayoutEditRef.current?.timer), [])

  // The following are all defined later in this component than
  // <EditorSection> is rendered, so it receives stable ref-wrapped proxies
  // instead of the live values directly (EditorSection forwards them into
  // its own internal useEditorSectionMount call). Each ref is synced with a
  // plain assignment right after the real function's own definition,
  // further down -- not a useEffect, since refs don't need one and this
  // keeps them current within the same render rather than one render behind.
  const queueAppStateSaveRef = useRef<(selectedNoteId: string | null) => void>(() => {})
  const updateActiveNoteTitlePreviewRef = useRef<(nextText: string) => void>(() => {})
  // Same ref-proxy technique as the three above, for the same TDZ reason --
  // persistMenuStateNow is declared later than handleToggleDoubleSizeMode/
  // toggleSidebarVisible, which both need to call it. Unlike those three,
  // nothing needs a *stable-identity* wrapper around this one (it's only
  // ever called directly, never handed to a prop or another hook's deps
  // array), so there's no xStable counterpart -- callers just use
  // persistMenuStateNowRef.current(...) directly. Critically, a plain ref
  // reassigned unconditionally every render (see the assignment right after
  // persistMenuStateNow's own definition) is what keeps this from going
  // stale -- confirmed live: an earlier version of this fix instead put
  // persistMenuStateNow itself in a `useCallback` and had the two early
  // handlers call it directly with an empty deps array, which pinned them
  // to the *first* render's persistMenuStateNow forever -- captured while
  // persistenceReady was still false, so the toggle silently stopped
  // persisting anything at all. A dependency array can't fix this without
  // also being able to list persistMenuStateNow itself, which is exactly
  // what TDZ forbids here -- a ref sidesteps the whole problem instead of
  // fighting it.
  const persistMenuStateNowRef = useRef<(overrides?: Parameters<typeof buildMenuStateSnapshot>[0]) => Promise<void> | undefined>(() => undefined)
  // The same proxy for runSidebarMenuTransition, which toggleSidebarVisible
  // also calls from above its declaration. Calling it straight from that
  // callback's body reached whichever runSidebarMenuTransition existed when
  // toggleSidebarVisible was last re-created, and the two re-create on
  // different dependencies (sidebarViewStateByMode is the transition's, not
  // the toggle's), so a toggle could restore a mode from stale view state.
  const runSidebarMenuTransitionRef = useRef<(nextMode: SidebarMode, extraOverrides?: Parameters<typeof buildMenuStateSnapshot>[0]) => void>(() => undefined)
  /**
   * The escape ring's current mode, for handleEscapeHoldPanelClose -- which
   * is declared far above the contribution it needs to consult. Same
   * ref-proxy technique, and the same TDZ reason, as the refs above; a
   * dependency array cannot list something declared later in the file, and
   * would silently pin this to a first-render closure if it tried.
   */
  const escapeMenuModeRef = useRef<{ onDismiss?: () => void } | null>(null)
  /**
   * Whether that mode owns the slot the reader is actually in -- same
   * ref-proxy technique and the same TDZ reason as `escapeMenuModeRef`
   * above, since `handleEscapeHoldPanelClose` is declared far earlier than
   * the section state it has to consult.
   */
  const isModeOwningActiveSlotRef = useRef(false)

  const queueAppStateSaveStable = useCallback((selectedNoteId: string | null) => queueAppStateSaveRef.current(selectedNoteId), [])
  const updateActiveNoteTitlePreviewStable = useCallback((nextText: string) => updateActiveNoteTitlePreviewRef.current(nextText), [])


  const buildMenuStateSnapshot = useCallback((overrides?: {
    sidebarMode?: SidebarMode
    sidebarViewStateByMode?: SidebarViewStateByMode
    isSidebarVisible?: boolean
    slotOverlay?: SlotOverlay | null
    isDoubleSizeMode?: boolean
    reviewGutterVisibleBySection?: Record<string, boolean>
    reviewFlagsVisibleBySection?: Record<string, boolean>
    emptySceneStepBySection?: Record<string, number>
    adventure?: GameSave | null
    allowRemoteImages?: boolean
    sidebarShowsImages?: boolean
  }): PersistedMenuState => {
    const effectiveViewStateByMode = overrides?.sidebarViewStateByMode ?? sidebarViewStateByMode
    const effectiveShowsImages = overrides?.sidebarShowsImages ?? sidebarShowsImages

    return {
      sidebarMode: overrides?.sidebarMode ?? sidebarMode,
      selectedMonths: [...selectedMonths],
      selectedYears: [...selectedYears],
      searchQuery,
      optionsSearchQuery,
      optionsSection,
      musicSetListGrouping,
      musicLibrarySlot: musicLibrarySlot ?? undefined,
      // The section being left and the one being entered are both recorded,
      // so the saved sections are right whichever of them is a list section.
      sidebarSections: rememberSidebarSection(
        rememberSidebarSection(sidebarSections, sidebarMode, sidebarShowsImages),
        overrides?.sidebarMode ?? sidebarMode,
        effectiveShowsImages,
      ),
      documentFindCaseSensitive: documentFindOptions.caseSensitive,
      documentFindWholeWord: documentFindOptions.wholeWord,
      isPreviewMode: getActiveSection()?.isPreviewMode,
      viewStyle,
      viewFontSize: fontSizesByMode.regular.viewFontSize,
      viewSpacing,
      viewLetterSpacingEm,
      editorStyle,
      editorFontSize: fontSizesByMode.regular.editorFontSize,
      editorSpacing,
      editorGlyphPaddingPx,
      // The regular mode's size is the one stored inside; double size mode's has its own field.
      visualizerFont: visualizerFontSetting,
      visualizer,
      visualizerPresets: visualizerPresetPreferences,
      uiFontStyle,
      uiFontScale: fontSizesByMode.regular.uiFontScale,
      // Double size mode's own font sizes -- see fontSizesByMode.
      doubleSizeEditorFontSize: fontSizesByMode.double.editorFontSize,
      doubleSizeViewFontSize: fontSizesByMode.double.viewFontSize,
      doubleSizeUiFontScale: fontSizesByMode.double.uiFontScale,
      borderRadiusRegularPx,
      spacingRegularPx,
      borderAlphaPercent,
      boxShadowAlphaPercent,

      exportFolder: exportFolder ?? undefined,
      renderScrollDynamic,
      renderScrollResponsiveness,
      renderScrollTotalTimeSec,
      renderScrollMaxSpeedPxPerSec,
      renderScrollSkew,
      wheelSpinThresholdMs,
      wheelSpinDampenDivisor,
      wheelSpinCutoffMs,
      wheelStepRows,
      wheelStepLines,
      glaze: glazeSettings,
      boxBevel,
      darkMode,
      uiMode,
      filterInvert,
      filterSepia,
      filterHueRotate,
      filterBrightness,
      filterContrast,
      filterSaturate,
      filterColorize,
      filterColorizeHue,
      keystrokeSoundPresets: keystrokeSoundPreferences,
      musicVolume,
      musicReverbAmount,
      musicReverbRoom,
      musicReverbFoliage,
      musicStereoWidth,
      musicMuted,
      musicReverbBypassed,
      soundscapeChannel,
      soundkeeperTimer: timer,
      soundkeeperSchedule: schedule,
      soundscapes: soundscapePreferences,
      musicActiveSlots,
      musicPoolFilter,
      musicPoolTags,
      musicLibraryChoice,
      soundkeeperPlayPresets: playPresetSlots,
      audioOutputDeviceId,
      musicPlayMode,
      musicPlayOrder,
      musicChannel,
      musicSoundstages: soundstagePreferences,
      musicEqCurve,
      musicLastSongId: musicPlaybackRef.current.songId ?? undefined,
      // Live while a track plays, so a save at any moment (quit included)
      // has the position as it is; otherwise where the pause or the track
      // change left it.
      musicLastPositionSec: musicPlaybackRef.current.wasPlaying ? musicPlayerService.currentTime : musicPlaybackRef.current.positionSec,
      musicWasPlaying: musicPlaybackRef.current.wasPlaying,
      highlightCaretColor: highlightColors.caret,
      highlightSearchColor: highlightColors.search,
      highlightSelectionColor: highlightColors.selectionEdit,
      highlightSelectionEditColor: highlightColors.selectionEdit,
      highlightSelectionRenderColor: highlightColors.selectionRender,
      highlightTextBaseColor: highlightColors.textBase,
      highlightTextEmbossColor: highlightColors.textEmbossUi,
      highlightTextEmbossEditColor: highlightColors.textEmbossEdit,
      highlightTextEmbossRenderColor: highlightColors.textEmbossRender,
      highlightTextEmbossUiColor: highlightColors.textEmbossUi,
      highlightBackgroundColor: highlightColors.background,
      highlightTopBackgroundColor: highlightColors.topBackground,
      highlightBottomBackgroundColor: highlightColors.bottomBackground,
      highlightGridOutlineColor: highlightColors.gridOutline,
      highlightGridColor: highlightColors.grid,
      highlightGutterBackgroundColor: highlightColors.gutterBackground,
      highlightImmersiveScrollThumbColor: highlightColors.immersiveScrollThumb,
      highlightFlowTrailColor: highlightColors.flowTrail,
      highlightSpellCheckColor: highlightColors.spellCheck,
      highlightReviewColor: highlightColors.reviewLine,
      highlightWarningColor: highlightColors.warningLine,
      highlightLineNumberColor: highlightColors.lineNumber,
      highlightBaseColor: highlightColors.base,
      highlightInputFieldsColor: highlightColors.inputFields,
      highlightAppButtonsColor: highlightColors.appButtons,
      highlightMarkdownHeadlineColor: highlightColors.markdownHeadline,
      highlightMarkdownListColor: highlightColors.markdownList,
      highlightMarkdownBlockquoteColor: highlightColors.markdownBlockquote,
      highlightMarkdownCodeColor: highlightColors.markdownCode,
      highlightMarkdownCheckedColor: highlightColors.markdownChecked,
      highlightMarkdownUncheckedColor: highlightColors.markdownUnchecked,
      textureEnabled,
      editorEditTextColor: editorTextColors.editorEditText,
      editorRenderTextColor: editorTextColors.editorRenderText,
      textureMaterials,
      sidebarViewState: {
        ...effectiveViewStateByMode,
        category: {
          ...effectiveViewStateByMode.category,
          unfoldedPrimary: categoryUnfoldedPrimary,
          unfoldedSecondary: categoryUnfoldedSecondary,
        },
        archive: {
          ...effectiveViewStateByMode.archive,
          unfoldedPrimary: archiveUnfoldedPrimary,
          unfoldedSecondary: archiveUnfoldedSecondary,
        },
      },
      features,
      spellCheckDictionaries,
      typingTrail: typingTrailSettings,
      beat: beatSettings,
      flashMatching,
      flashingPresets: flashShapePreferences,
      tooltips: tooltipSettings,
      speedReading: speedReadingSettings,
      chapterBarMode: chapterBarModeRef.current,
      isSidebarVisible: overrides?.isSidebarVisible ?? isSidebarVisible,
      // These three are presence-checked (`'x' in overrides`) rather than
      // `??`-defaulted, and it matters: null is a MEANINGFUL override for
      // each of them -- "the guide is closed", "nothing is undocked", "the
      // run was dismissed" -- and `??` treats it as "no override given" and
      // falls back to the state value this closure captured. Every caller
      // that passes null does so from a handler that has just called the
      // corresponding setState, which has not re-rendered yet, so the
      // captured value is precisely the stale one being cleared: closing
      // the User Guide persisted it as still open, and the next launch
      // reopened it. See TODO.md's entry, and buildMenuStateSnapshot's own
      // note on why an override exists at all.
      slotOverlay: overrides && 'slotOverlay' in overrides ? overrides.slotOverlay ?? null : slotOverlay,
      isDoubleSizeMode: overrides?.isDoubleSizeMode ?? isDoubleSizeMode,
      reviewGutterVisibleBySection: overrides?.reviewGutterVisibleBySection ?? reviewGutterVisibleBySection,
      reviewFlagsVisibleBySection: overrides?.reviewFlagsVisibleBySection ?? reviewFlagsVisibleBySection,
      // Only the slots that exist: a closed slot's id is never used again.
      emptySceneStepBySection: Object.fromEntries(
        Object.entries(overrides?.emptySceneStepBySection ?? emptySceneStepBySection)
          .filter(([sectionId]) => editorSections.some((entry) => entry.id === sectionId)),
      ),
      adventure: overrides && 'adventure' in overrides ? overrides.adventure ?? null : adventureSave,
      allowRemoteImages: overrides?.allowRemoteImages ?? allowRemoteImages,
      sidebarShowsImages: effectiveShowsImages,
      importRenamesExisting,
    }
  }, [
    importRenamesExisting,
    documentFindOptions,
    archiveUnfoldedPrimary,
    archiveUnfoldedSecondary,
    categoryUnfoldedPrimary,
    categoryUnfoldedSecondary,
    features,
    spellCheckDictionaries,
    typingTrailSettings,
    beatSettings,
    flashMatching,
    flashShapePreferences,
    tooltipSettings,
    speedReadingSettings,
    allowRemoteImages,
    sidebarShowsImages,
    fontSizesByMode,
    editorGlyphPaddingPx,
    uiFontStyle,
    borderRadiusRegularPx,
    spacingRegularPx,
    borderAlphaPercent,
    boxShadowAlphaPercent,
    editorSpacing,
    editorStyle,
    visualizerFontSetting,
    visualizer,
    visualizerPresetPreferences,
    exportFolder,
    getActiveSection,
    renderScrollDynamic,
    renderScrollResponsiveness,
    renderScrollMaxSpeedPxPerSec,
    renderScrollSkew,
    renderScrollTotalTimeSec,
    wheelSpinThresholdMs,
    wheelSpinDampenDivisor,
    wheelSpinCutoffMs,
    wheelStepRows,
    wheelStepLines,
    keystrokeSoundPreferences,
    textureEnabled,
    glazeSettings,
    boxBevel,
    musicVolume,
    musicReverbAmount,
    musicReverbRoom,
    musicReverbFoliage,
    musicStereoWidth,
    musicMuted,
    musicReverbBypassed,
    soundscapeChannel,
    timer,
    schedule,
    soundscapePreferences,
    musicActiveSlots,
    musicPoolFilter,
    musicPoolTags,
    musicLibraryChoice,
    playPresetSlots,
    audioOutputDeviceId,
    musicPlayMode,
    musicPlayOrder,
    musicChannel,
    soundstagePreferences,
    musicEqCurve,
    darkMode,
    uiMode,
    filterInvert,
    filterSepia,
    filterHueRotate,
    filterBrightness,
    filterContrast,
    filterSaturate,
    filterColorize,
    filterColorizeHue,
    textureMaterials,
    highlightColors,
    editorTextColors,
    searchQuery,
    optionsSearchQuery,
    optionsSection,
    musicSetListGrouping,
    musicLibrarySlot,
    sidebarSections,
    selectedMonths,
    selectedYears,
    sidebarMode,
    sidebarViewStateByMode,
    isSidebarVisible,
    isDoubleSizeMode,
    reviewGutterVisibleBySection,
    reviewFlagsVisibleBySection,
    emptySceneStepBySection,
    editorSections,
    viewSpacing,
    viewLetterSpacingEm,
    viewStyle,
    slotOverlay,
    adventureSave,
  ])

  /**
   * Persists the app state *right now*, for a change whose save must not
   * wait for the debounce (the main process acts on the saved value, or a
   * reload follows). Every other change is saved by the debounced save,
   * which an effect queues whenever the snapshot changes. Both build their
   * snapshot from the current state at the moment they write, so neither can
   * write back a stale copy over the other.
   */
  const persistMenuStateNow = useCallback((overrides?: Parameters<typeof buildMenuStateSnapshot>[0]) => {
    if (!window.thockdownState || !persistenceReady) return undefined
    const snapshot = buildMenuStateSnapshot(overrides)
    const section = getActiveSection()
    return window.thockdownState.saveAppState({
      selectedNoteId: section?.activeNoteId ?? null,
      viewport: section?.latestViewportRef.current ?? undefined,
      menu: snapshot,
    })
  }, [buildMenuStateSnapshot, getActiveSection, persistenceReady])
  // Unconditional plain assignment, every render -- see persistMenuStateNowRef's
  // own doc comment above for why this (not a dependency array) is what
  // keeps handleToggleDoubleSizeMode/toggleSidebarVisible's calls fresh.
  persistMenuStateNowRef.current = persistMenuStateNow

  // Persisted immediately: the main process's request filter follows the
  // SAVED setting, so a debounced save would leave images blocked (or, turned
  // off, still loading) until the debounce fired. Turning it OFF draws no
  // image from that moment, whatever the save does. Turning it ON draws only
  // once the save has landed -- the filter allows images from then on -- and
  // not at all if the save never ran or failed, so the preview never draws an
  // image the filter is still cancelling.
  const handleAllowRemoteImagesChange = useCallback((next: boolean) => {
    if (!next) setRemoteImagesAllowed(false)
    const saved = persistMenuStateNowRef.current({ allowRemoteImages: next })
    if (next && saved) {
      void saved.then(() => setRemoteImagesAllowed(true), () => {})
    }
  }, [])

  const getSidebarScrollerForMode = useCallback((mode: SidebarMode): HTMLDivElement | null => {
    // Panels (`isSidebarPanelMode`) scroll the sidebar's content box itself;
    // every list scrolls in its own box inside it.
    if (isSidebarPanelMode(mode)) {
      return sidebarContentEl
    }

    return sidebarTreeScrollerEl
  }, [sidebarContentEl, sidebarTreeScrollerEl])

  const captureSidebarModeState = useCallback((mode: SidebarMode): SidebarViewState => {
    const baseline = sidebarViewStateByMode[mode] ?? sanitizeSidebarViewState(undefined)
    const scroller = getSidebarScrollerForMode(mode)
    const scrollTop = scroller
      ? Math.max(0, Math.round(scroller.scrollTop))
      : baseline.scrollTop

    const base: SidebarViewState = {
      scrollTop,
      page: baseline.page,
      unfoldedPrimary: baseline.unfoldedPrimary,
      unfoldedSecondary: baseline.unfoldedSecondary,
    }

    if (isPagedNoteSection(mode)) {
      base.page = Math.max(1, currentPage)
    }

    if (mode === 'category') {
      base.unfoldedPrimary = categoryUnfoldedPrimary
      base.unfoldedSecondary = categoryUnfoldedSecondary
    }

    if (mode === 'archive') {
      base.unfoldedPrimary = archiveUnfoldedPrimary
      base.unfoldedSecondary = archiveUnfoldedSecondary
    }

    return base
  }, [
    archiveUnfoldedPrimary,
    archiveUnfoldedSecondary,
    categoryUnfoldedPrimary,
    categoryUnfoldedSecondary,
    currentPage,
    getSidebarScrollerForMode,
    sidebarViewStateByMode,
  ])

  const restoreSidebarModeStateFrom = useCallback((
    mode: SidebarMode,
    viewStateByMode: SidebarViewStateByMode,
  ) => {
    const snapshot = viewStateByMode[mode] ?? sanitizeSidebarViewState(undefined)
    pendingSidebarScrollRestoreRef.current = {
      mode,
      scrollTop: snapshot.scrollTop,
    }

    if (isPagedNoteSection(mode)) {
      setCurrentPage(Math.max(1, snapshot.page || 1))
    }

    if (mode === 'category') {
      setCategoryUnfoldedPrimary(snapshot.unfoldedPrimary)
      setCategoryUnfoldedSecondary(snapshot.unfoldedSecondary)
    }

    if (mode === 'archive') {
      setArchiveUnfoldedPrimary(snapshot.unfoldedPrimary)
      setArchiveUnfoldedSecondary(snapshot.unfoldedSecondary)
    }
  }, [])

  // extraOverrides exists for callers that changed some OTHER menu field
  // (e.g. isSidebarVisible) in the same synchronous handler just before
  // triggering this transition -- see the sidebar visibility toggle, which hides Options this way; the reason
  // this parameter exists. Passing it through here (merged into the same
  // snapshot as sidebarMode/sidebarViewStateByMode) is load-bearing, not a
  // convenience: buildMenuStateSnapshot falls back to reading isSidebarVisible
  // off live React state for anything not explicitly overridden, and that
  // state hasn't re-rendered yet this tick -- a caller that persisted its
  // own change first, via a *separate* persistMenuStateNow call, would just
  // get it silently clobbered back to the pre-change value by this call
  // (confirmed live: exactly what that toggle was doing).
  const persistMenuStateOnce = useCallback(async (
    nextSidebarMode: SidebarMode,
    nextSidebarViewStateByMode: SidebarViewStateByMode,
    extraOverrides?: Parameters<typeof buildMenuStateSnapshot>[0],
  ) => {
    await persistMenuStateNow({
      ...extraOverrides,
      sidebarMode: nextSidebarMode,
      sidebarViewStateByMode: nextSidebarViewStateByMode,
    })
  }, [persistMenuStateNow])

  const persistMenuStateForQuit = useCallback(() => {
    const currentModeSnapshot = captureSidebarModeState(sidebarMode)
    const nextSidebarViewStateByMode: SidebarViewStateByMode = {
      ...sidebarViewStateByMode,
      [sidebarMode]: currentModeSnapshot,
    }

    return persistMenuStateNow({
      sidebarMode,
      sidebarViewStateByMode: nextSidebarViewStateByMode,
    })
  }, [
    captureSidebarModeState,
    persistMenuStateNow,
    sidebarMode,
    sidebarViewStateByMode,
  ])

  const runSidebarMenuTransition = useCallback((
    nextMode: SidebarMode,
    // Passed straight through to persistMenuStateOnce -- see its own doc
    // comment for why a caller that just changed some other menu field
    // (e.g. isSidebarVisible) needs to hand it over here rather than
    // persisting it separately beforehand.
    extraOverrides?: Parameters<typeof buildMenuStateSnapshot>[0],
  ) => {
    if (nextMode === sidebarMode) {
      return
    }

    const leavingSnapshot = captureSidebarModeState(sidebarMode)
    const nextSidebarViewStateByMode: SidebarViewStateByMode = {
      ...sidebarViewStateByMode,
      [sidebarMode]: leavingSnapshot,
    }

    if (sidebarMode === 'options' && nextMode !== 'options') {
      setLastSidebarModeBeforeOptions(nextMode)
    }

    // A list section being left is the one its view comes back to.
    setSidebarSections((previous) => rememberSidebarSection(previous, sidebarMode, sidebarShowsImages))

    setSidebarViewStateByMode(nextSidebarViewStateByMode)
    setSidebarMode(nextMode)
    restoreSidebarModeStateFrom(nextMode, nextSidebarViewStateByMode)
    void persistMenuStateOnce(nextMode, nextSidebarViewStateByMode, extraOverrides)
  }, [
    sidebarMode,
    sidebarShowsImages,
    captureSidebarModeState,
    sidebarViewStateByMode,
    restoreSidebarModeStateFrom,
    persistMenuStateOnce,
  ])
  // Plain assignment every render, like persistMenuStateNowRef's.
  runSidebarMenuTransitionRef.current = runSidebarMenuTransition

  /**
   * Shows the sidebar (if hidden) on `mode` -- the one way a feature asks for
   * a particular sidebar panel to be on screen. runSidebarMenuTransition alone
   * cannot: it only switches modes, and returns early when `mode` is already
   * current, which left Ctrl+F on a hidden sidebar already in find mode doing
   * nothing visible at all.
   *
   * The visibility change is persisted together with the mode transition, in
   * the SAME snapshot -- not as a separate persistMenuStateNow call first.
   * isSidebarVisible's React state hasn't re-rendered yet this tick, so
   * runSidebarMenuTransition's own persist would otherwise read the *old*
   * value straight out of buildMenuStateSnapshot's fallback and silently
   * overwrite a correct separate write with it a moment later (confirmed live:
   * that's exactly what happened when the options toggle used to persist
   * isSidebarVisible on its own first). See persistMenuStateOnce's own doc
   * comment for the general rule this is an instance of. Only when there is
   * no transition to carry it does visibility persist on its own.
   */
  const showSidebarInMode = useCallback((mode: SidebarMode) => {
    // Asking for a sidebar panel is asking to leave immersive mode: it has no
    // sidebar to show one in.
    if (isImmersiveMode) setImmersiveMode(false)
    const wasHidden = !isSidebarVisible
    if (wasHidden) {
      setIsSidebarVisible(true)
      try {
        window.windowControls?.setSidebarVisible?.(true)
      } catch {
        // ignore
      }
    }

    if (mode !== sidebarMode) {
      runSidebarMenuTransition(mode, wasHidden ? { isSidebarVisible: true } : undefined)
    } else if (wasHidden) {
      void persistMenuStateNow({ isSidebarVisible: true })
    }
  }, [isImmersiveMode, setImmersiveMode, isSidebarVisible, sidebarMode, runSidebarMenuTransition, persistMenuStateNow])

  // The view bar's Options button: always Options at its first section,
  // Fonts, as the Soundkeeper button always opens the Dashboard
  // (openSoundkeeperHome). The mode left is remembered for hiding the
  // sidebar or collapsing the window while Options is up.
  const openOptionsHome = useCallback(() => {
    if (sidebarMode !== 'options') setLastSidebarModeBeforeOptions(sidebarMode)
    setOptionsSection(DEFAULT_OPTIONS_SECTION)
    showSidebarInMode('options')
  }, [showSidebarInMode, sidebarMode])

  // The Music Library is asked for from outside the sidebar (a held right
  // press on a set button of the music player): this is how such a request shows the Songs view,
  // bringing the sidebar up if it is hidden.
  const showSidebarInModeRef = useRef(showSidebarInMode)
  showSidebarInModeRef.current = showSidebarInMode
  const switchScheduleOff = useCallback(() => setSchedule((current) => ({ ...current, enabled: false })), [])
  // The music bar's options button: the Dashboard on the pool's song list,
  // as the Soundkeeper view's own button opens it (openSoundkeeperHome).
  const openSoundkeeperDashboard = useCallback(() => {
    showDashboardPage('songs')
    showSidebarInModeRef.current('dashboard')
  }, [])
  useEffect(() => registerMusicLibraryPresenter(() => showSidebarInModeRef.current('songs')), [])
  useEffect(() => registerDictionaryPresenter(() => showSidebarInModeRef.current('options')), [])

  const handleWindowMinimize = useCallback(() => {
    window.windowControls?.minimize?.()
  }, [])

  const handleWindowUtilityCollapseToggle = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()

    const windowControlsEl = windowControlsGridRef.current
    if (!windowControlsEl) return

    const probe = windowControlsEl.cloneNode(true) as HTMLElement
    probe.classList.add('is-collapsed', 'is-measure-probe')
    document.body.appendChild(probe)

    const probeRect = probe.getBoundingClientRect()
    probe.remove()

    // windowControlsCollapsedWidthPx/probeRect are both measured in CSS px,
    // which page zoom leaves untouched (zoom shrinks the viewport, not fixed
    // CSS lengths) -- but win.setBounds() sizes the *native* window, which
    // does need to be 2x bigger to still contain content that's rendering at
    // 2x its CSS size on screen. Same reasoning as computeEffectiveMinSize()
    // in electron/main.ts for the normal (non-collapsed) window minimum.
    // The zoom the page is actually at (see readPageZoomFactor), not the one
    // requested: this converts page pixels into window pixels, and only the
    // applied zoom says how big the content really renders.
    const doubleSizeMultiplier = readPageZoomFactor()
    // The probe is a real collapsed clone laid out at max-content, so its width
    // is the panel's actual footprint -- borders, spacing setting, every button
    // in it -- and needs no arithmetic to stay true when any of those change.
    // windowControlsCollapsedWidthPx is the fallback for the case the probe
    // reports nothing (never observed, but a 0 here would size the window to
    // the 96px floor and clip the player), exactly as `|| 160` is for height.
    const measuredWidth = Math.ceil(probeRect.width)
    const targetWidth =
      Math.max(96, measuredWidth || windowControlsCollapsedWidthPx) * doubleSizeMultiplier
    const targetHeight = Math.max(40, Math.ceil(probeRect.height || 160)) * doubleSizeMultiplier

    // Ensure overlay is committed in the same event turn before native resize.
    flushSync(() => {
      setWindowModeTransitionOverlayNonce((previous) => previous + 1)
    })

    const toggleAfterOverlayFrame = async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve())
        })
      })
      await window.windowControls?.toggleUtilityCollapse?.({ width: targetWidth, height: targetHeight })
    }

    void toggleAfterOverlayFrame()
  }, [windowControlsCollapsedWidthPx])

  const handleWindowToggleMaximize = useCallback(() => {
    window.windowControls?.toggleMaximize?.()
  }, [])

  const handleWindowClose = useCallback(() => {
    window.windowControls?.close?.()
  }, [])

  useEffect(() => {
    const unsubscribe = window.windowControls?.onMaximizeStateChange?.((isMaximized) => {
      setWindowIsMaximized(isMaximized)
    })
    return () => unsubscribe?.()
  }, [])

  useEffect(() => {
    const unsubscribe = window.windowControls?.onCollapsedStateChange?.((isCollapsed) => {
      setWindowIsCollapsed(isCollapsed)
      if (isCollapsed && sidebarMode === 'options') {
        runSidebarMenuTransition(lastSidebarModeBeforeOptions)
      }
    })
    return () => unsubscribe?.()
  }, [runSidebarMenuTransition, sidebarMode, lastSidebarModeBeforeOptions])

  // The window can leave full screen without us (an OS shortcut); immersive
  // mode follows it out rather than staying laid out for a screen the window
  // no longer has.
  useEffect(() => {
    const unsubscribe = window.windowControls?.onFullScreenStateChange?.((isFullScreen) => {
      if (!isFullScreen) setImmersionState('off')
    })
    return () => unsubscribe?.()
  }, [])

  useEffect(() => {
    window.windowControls?.reportBackgroundColor?.(theme.backgroundHex)
  }, [theme.backgroundHex])

  useEffect(() => {
    applyRenderScrollDynamic(renderScrollDynamic)
  }, [renderScrollDynamic])

  useEffect(() => {
    applyRenderScrollTotalTimeSec(renderScrollTotalTimeSec)
  }, [renderScrollTotalTimeSec])

  useEffect(() => {
    applyRenderScrollMaxSpeedPxPerSec(renderScrollMaxSpeedPxPerSec)
  }, [renderScrollMaxSpeedPxPerSec])

  useEffect(() => {
    applyRenderScrollSkew(renderScrollSkew)
  }, [renderScrollSkew])

  // The wheel handler reads these live from wheelSpin.ts at event time --
  // it is attached once at mount, deep inside CM6Editor, and re-attaching
  // wheel listeners on every drag of a slider is not a trade worth making.
  useEffect(() => {
    applyWheelSpinThresholdMs(wheelSpinThresholdMs)
  }, [wheelSpinThresholdMs])

  useEffect(() => {
    applyWheelSpinDampenDivisor(wheelSpinDampenDivisor)
  }, [wheelSpinDampenDivisor])

  useEffect(() => {
    applyWheelSpinCutoffMs(wheelSpinCutoffMs)
  }, [wheelSpinCutoffMs])

  useEffect(() => {
    applyWheelStepRows(wheelStepRows)
  }, [wheelStepRows])

  useEffect(() => {
    applyWheelStepLines(wheelStepLines)
  }, [wheelStepLines])

  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return

    let cancelled = false
    const fontSpec = `400 ${editorRuntimeMetrics.fontSizePx}px ${resolveEditorFontFamily(editorStyle)}`

    const ensureEditorFontLoaded = async () => {
      try {
        await document.fonts.load(fontSpec)
      } catch {
        return
      }

      if (!cancelled) {
        setEditorFontLoadVersion((previous) => previous + 1)
      }
    }

    void ensureEditorFontLoaded()

    return () => {
      cancelled = true
    }
  }, [editorStyle, editorRuntimeMetrics.fontSizePx])

  const layout = useMemo(() => {
    const toolbarWidthPx = Math.max(
      toolbarMinWidthPx,
      appShellWidthPx - (isSidebarShown ? (sidebarWidthPx + GRID_DIVIDER_PX) : 0) - windowControlsWidthPx,
    )

    return {
      toolbarWidthPx,
      gridTemplateColumns: `${isSidebarShown ? `${sidebarWidthPx}px ${GRID_DIVIDER_PX}px` : '0px 0px'} ${Math.round(toolbarWidthPx)}px ${windowControlsWidthPx}px`,
    }
  }, [appShellWidthPx, isSidebarShown, sidebarWidthPx, toolbarMinWidthPx, windowControlsWidthPx])

  // The combined 'editor' grid area (tab bar + viewer) spans the same two
  // columns the old 'toolbar'/'window_control' areas did -- its actual
  // pixel width is toolbarWidthPx's column plus the window-controls column.
  const editorSectionsRowWidthPx = Math.round(layout.toolbarWidthPx) + windowControlsWidthPx
  const canCreateSlot = editorSectionsRowWidthPx >= (
    (editorSections.length + 1) * SLOT_MIN_WIDTH_PX + editorSections.length * GRID_DIVIDER_PX
  )

  const appShellStyle = useMemo(() => {
    const style: CSSProperties & Record<string, string> = {
      gridTemplateColumns: layout.gridTemplateColumns,
      ...theme.shellVariables,
      // Caret outline/halo geometry + colours (Options > Caret), at full
      // strength: the blink is the caret face's opacity (shared/caretBlink.ts).
      '--caret-outline-width': `${caretOutlineWidthPx}px`,
      '--caret-outline-color': caretOutlineColor,
      '--caret-halo-spread': `${caretHaloSpreadPx}px`,
      '--caret-halo-blur': `${caretHaloBlurPx}px`,
      '--caret-halo-color': caretHaloColor,
      ...textureVariables,
    }
    return style
  }, [
    theme.shellVariables,
    textureVariables,
    caretOutlineWidthPx,
    caretOutlineColor,
    caretHaloSpreadPx,
    caretHaloBlurPx,
    caretHaloColor,
    layout.gridTemplateColumns,
  ])

  // The caret's blink: one opacity, drawn only when it changes (shared/caretBlink.ts).
  useEffect(() => {
    setCaretBlinkCycle(flashCycleLevels, flashing.cycleMs)
  }, [flashCycleLevels, flashing.cycleMs])

  const appRootStyle = useMemo(
    () => theme.rootVariables as CSSProperties & Record<string, string>,
    [theme.rootVariables],
  )

  useEffect(() => {
    applyDocumentTheme(document.documentElement, {
      borderRadiusRegularPx,
      spacingRegularPx,
      borderAlphaPercent,
      boxShadowAlphaPercent,
    })
  }, [borderRadiusRegularPx, spacingRegularPx, borderAlphaPercent, boxShadowAlphaPercent])

  useEffect(() => {
    const rootStyle = document.documentElement.style
    rootStyle.setProperty('--ui-font-family', resolveUiFontFamily(uiFontStyle))
    rootStyle.setProperty('--ui-font-scale', String(uiScale))
    installScrollTrackTokens(uiScale)
    document.documentElement.dataset.uiFont = uiFontStyle
  }, [uiFontStyle, uiScale])

  const [clearAppStatePrimed, setClearAppStatePrimed] = useState(false)

  const clearPersistedAppState = useCallback(async () => {
    if (!clearAppStatePrimed) {
      setClearAppStatePrimed(true)
      return
    }

    setClearAppStatePrimed(false)

    if (!window.thockdownState) return
    if (appStateSaveTimerRef.current !== null) {
      window.clearTimeout(appStateSaveTimerRef.current)
      appStateSaveTimerRef.current = null
    }
    await window.thockdownState.clearAppState(buildMenuStateSnapshot())
    resettingAppStateRef.current = true
    window.location.reload()
  }, [buildMenuStateSnapshot, clearAppStatePrimed])

  // The debounced save builds its snapshot when it FIRES, from the state as
  // it is then: a snapshot kept from earlier is a copy that goes stale, and
  // writing it back is how a setting changed since gets reverted.
  const buildMenuStateSnapshotRef = useRef(buildMenuStateSnapshot)
  buildMenuStateSnapshotRef.current = buildMenuStateSnapshot
  const queueAppStateSave = useCallback((selectedNoteId: string | null) => {
    if (!window.thockdownState) return
    if (!persistenceReady) return

    if (appStateSaveTimerRef.current !== null) {
      window.clearTimeout(appStateSaveTimerRef.current)
    }

    appStateSaveTimerRef.current = window.setTimeout(() => {
      appStateSaveTimerRef.current = null
      const viewport = getActiveSection()?.latestViewportRef.current
      void window.thockdownState?.saveAppState({
        selectedNoteId,
        viewport: viewport ?? undefined,
        menu: buildMenuStateSnapshotRef.current(),
      })
    }, APP_STATE_SAVE_DEBOUNCE_MS)
  }, [getActiveSection, persistenceReady])
  queueAppStateSaveRef.current = queueAppStateSave
  const queueActiveAppStateSave = useCallback(() => {
    queueAppStateSave(getActiveSection()?.activeNoteId ?? null)
  }, [getActiveSection, queueAppStateSave])

  const chooseExportFolder = useCallback(async () => {
    const folderPath = await window.thockdownExport?.selectExportFolder()
    if (!folderPath) return null

    setExportFolder(folderPath)

    return folderPath
  }, [])

  /**
   * The markdown an export writes, and the title its file is named after.
   * 'note' is whatever is open right now (a parent or a single chapter).
   * 'all' is the whole family assembled into one document: the parent, then
   * every real chapter in chapter-bar order. The auto-generated Table of
   * Contents and Open Items chapters are left out -- they are views over the
   * chapters, not content, and their chapter links point nowhere once the
   * chapters are no longer separate notes. A note open in any slot
   * contributes its live text, so an edit the autosave has not reached yet, or
   * could not write, is not silently missing from the file.
   */
  const buildExportMarkdown = useCallback(async (scope: ExportScope): Promise<{ text: string; title: string } | null> => {
    const section = getActiveSection()
    const activeNoteId = section?.activeNoteId
    if (!section || !activeNoteId) return null
    const liveText = section.readEditorText()
    const parentNoteId = section.menuIdentityNoteId ?? activeNoteId
    if (scope === 'note' || !window.thockdownChapters || !window.thockdownNotes) {
      return { text: liveText, title: deriveNoteTitleFromText(liveText) }
    }
    const notesApi = window.thockdownNotes
    const chapters = await window.thockdownChapters.listChapters(parentNoteId)
    const memberIds = [parentNoteId, ...splitChapterFamily(chapters, notes).realChapters.map((chapter) => chapter.chapterNoteId)]
    const texts = await Promise.all(memberIds.map(async (noteId) => (
      noteId === activeNoteId
        ? liveText
        : noteDocuments.read(noteId) ?? normalizeInternalText((await notesApi.loadNote({ id: noteId })).text)
    )))
    return {
      text: texts.map(trimBlankLines).filter((text) => text.length > 0).join('\n\n'),
      title: deriveNoteTitleFromText(texts[0] ?? ''),
    }
  }, [getActiveSection, noteDocuments, notes])

  const buildExportHtmlContent = useCallback(async (markdownText: string, title: string) => {
    const exportCss = await buildExportCss(viewStyle as ExportViewStyle, viewFontSize, viewSpacing, viewLetterSpacingEm)

    const markdownHtml = renderToStaticMarkup(
      <div className="pdf-exporter-page">
        <div className={`pdf-exporter-markdown-preview markdown-preview style-${viewStyle}`}>
          <ReactMarkdown
            remarkPlugins={PREVIEW_MARKDOWN_REMARK_PLUGINS}
            components={createPreviewMarkdownComponents(PREVIEW_MARKDOWN_NOOP_NAVIGATE, PREVIEW_MARKDOWN_NOOP_NAVIGATE)}
            urlTransform={previewUrlTransform}
          >
            {markdownText}
          </ReactMarkdown>
        </div>
      </div>,
    )

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
${renderToStaticMarkup(<title>{title}</title>)}
<base href="${document.location.href}">
<style>${exportCss}</style>
</head>
<body>
${markdownHtml}
<script>${exportPageScript()}</script>
</body>
</html>`
  }, [viewFontSize, viewSpacing, viewLetterSpacingEm, viewStyle])

  const saveSelectedNoteState = useCallback(async (selectedNoteId: string | null) => {
    if (!window.thockdownState) return
    await window.thockdownState.saveAppState({
      selectedNoteId,
      viewport: getActiveSection()?.latestViewportRef.current ?? undefined,
      menu: buildMenuStateSnapshot(),
    })
  }, [buildMenuStateSnapshot, getActiveSection])

  const refreshNotesRef = useRef<() => Promise<unknown>>(async () => null)
  const refreshNotes = useCallback(async (preferredId?: string | null) => {
    if (!window.thockdownNotes) return null

    const issued = ++noteListingEpochRef.current
    const listed = await window.thockdownNotes.listNotes()
    // A listing asked for before a deletion (or before a later listing) is
    // stale, and merging it would put the deleted note back in the list.
    if (issued === noteListingEpochRef.current) {
      setNotes((previous) => mergeNoteSummaries(previous, listed))
    }
    if (listed.length === 0) {
      return null
    }

    if (preferredId) {
      const preferred = listed.find((note) => note.id === preferredId)
      if (preferred) {
        return preferred.id
      }
    }

    // The User Guide's own family must never become the fallback "open
    // this by default" note just because its fixed seed timestamp (or the
    // auto-TOC chapter's own regenerate-on-seed timestamp) happens to sort
    // first -- confirmed live: on a genuinely fresh install (no persisted
    // preferredId yet), it otherwise wins this fallback and opens as a
    // normal, editable note, defeating the whole "only reachable via the
    // help button" design. listNotes() doesn't filter this family out itself
    // (unlike the sidebar's own dateEligibleNotes etc., in App.tsx) since the
    // guide's own cross-link resolution needs it present in the full notes
    // array -- only this fallback selection needs it excluded.
    const selectable = listed.filter((note) => !HELP_GUIDE_NOTE_IDS.has(note.id))
    return selectable[0]?.id ?? null
  }, [setNotes])
  refreshNotesRef.current = refreshNotes

  const importNotes = useCallback(async () => {
    const fileSyncApi = window.thockdownFileSync
    if (!fileSyncApi || !persistenceReady) return

    try {
      // Listed before the import: what it renames in them comes back as edits.
      const editors = openNoteEditors()
      const result = await fileSyncApi.importNotes({ openNoteIds: editors.map((editor) => editor.noteId), renameExisting: importRenamesExisting })
      applyBackupRenames(editors, result.renamedNotes ?? [], result.renamedImages ?? [])
      await refreshNotes()
      const errors = result.errors ?? []
      if (errors.length > 0) {
        reportActionFailure(errors.length === 1 ? '1 file not imported' : `${errors.length} files not imported`, errors.join('; '))
      }
    } catch (error) {
      reportActionFailure('Notes not imported', error)
    }
  }, [importRenamesExisting, persistenceReady, refreshNotes])

  const backupDatabase = useCallback(async () => {
    const fileSyncApi = window.thockdownFileSync
    if (!fileSyncApi) return
    try {
      await fileSyncApi.backupDatabase()
    } catch (error) {
      reportActionFailure('Notes not backed up', error)
    }
  }, [])

  const selectNote = useCallback(async (noteId: string, options?: { forceReload?: boolean }) => {
    if (!window.thockdownNotes) return
    if (!persistenceReady) return
    const section = getActiveSection()
    const activeNoteId = section?.activeNoteId ?? null
    if (noteId === activeNoteId && section?.wantsNote(noteId) && !options?.forceReload) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    try {
      if (section && !section.isPreviewMode && activeNoteId && noteId !== activeNoteId) {
        section.captureEditModeSnapshotFromEditor(activeNoteId)
      }
      await section?.flushPendingSaveNow()
      await section?.activateNote(noteId)
    } catch (error) {
      console.error('Failed to select note', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [
    getActiveSection,
    noteTransitionLockRef,
    persistenceReady,
  ])

  const handleSelectNote = useCallback((noteId: string) => {
    // Force a reload even for the active card to recover from any stale editor state.
    void selectNote(noteId, { forceReload: true })
  }, [selectNote])

  /**
   * Opens an overlay in the active slot: records where it is and what the
   * slot owes back, and hands any OTHER slot the overlay was holding its own
   * note back (a view can be lit in a slot the reader has since navigated
   * away from). What the newly opened overlay then puts IN the slot is the
   * caller's business -- the guide loads its note, the adventure empties it
   * -- and is the only part that differs between them.
   *
   * The arithmetic of what to remember lives in shared/slotOverlay.ts, not
   * here: two openers agreeing about a rule that fiddly by copying each
   * other is what produced the original defect that module documents.
   */
  const openOverlayHere = useCallback((kind: SlotOverlayKind, detail?: { noteId?: string | null; imageId?: string | null }): { sectionId: string } | null => {
    const targetSectionId = activeSectionId
    if (!targetSectionId) return null

    const plan = planOverlayOpen(kind, targetSectionId, getActiveSection()?.activeNoteId ?? null, slotOverlay, detail)
    setSlotOverlay(plan.overlay)
    persistMenuStateNow({ slotOverlay: plan.overlay })

    if (plan.handback) {
      const handle = sectionRegistryRef.current.get(plan.handback.sectionId)
      if (handle) {
        if (plan.handback.noteId) void handle.activateNote(plan.handback.noteId).catch(() => undefined)
        else void handle.clearActiveNote().catch(() => undefined)
      }
    }

    return { sectionId: targetSectionId }
  }, [activeSectionId, getActiveSection, persistMenuStateNow, slotOverlay])

  /**
   * Closes whatever overlay is up and gives its slot back what it remembers.
   * The one way out, for all three kinds -- there is nothing kind-specific
   * about handing a slot back.
   *
   * A slot that was EMPTY before must go back to empty, not keep the guide
   * as a leftover temporary tab: returning early when there is no note to
   * restore left the guide loaded while the toggle said closed, which then
   * let the next press open a second copy in another slot.
   */
  const closeOverlay = useCallback(async (): Promise<void> => {
    const plan = planOverlayClose(slotOverlay)
    if (!plan.restore || !slotOverlay) return

    // A record whose slot has already moved on is DROPPED, not acted on. The
    // reader has chosen what they want there; restoring what the overlay
    // remembered would take it away again -- and this is reachable now that a
    // note arriving lowers the ring, which can reach a mode's onDismiss a
    // beat after the slot stopped showing it. The invariant, applied: where
    // the record and the screen disagree, the screen wins.
    const live = liveOccupancyBySectionId[slotOverlay.sectionId]?.kind === slotOverlay.kind
    setSlotOverlay(null)
    persistMenuStateNow({ slotOverlay: null })
    if (!live) return

    const handle = sectionRegistryRef.current.get(plan.restore.sectionId)
    if (!handle) return
    if (plan.restore.noteId) {
      await handle.activateNote(plan.restore.noteId).catch(() => undefined)
      return
    }
    await handle.clearActiveNote().catch(() => undefined)
  }, [liveOccupancyBySectionId, persistMenuStateNow, slotOverlay])

  /**
   * The User Guide: an ordinary (timeless) note loaded through the exact
   * same selectNote path a sidebar click uses, not a dedicated overlay
   * component. Nothing marks it as "the guide" -- being one of its notes IS
   * being the guide (shared/slotOverlay.ts), so this records only the return
   * and then loads the note.
   */
  const openGuideViewHere = useCallback(async () => {
    if (!openOverlayHere('guide')) return
    await selectNote(HELP_GUIDE_ROOT_ID, { forceReload: true })
  }, [openOverlayHere, selectNote])

  /**
   * Writes a save through the one correct immediate-persist path
   * (persistMenuStateNow, per CLAUDE.md) as well as into React state. Every
   * committed choice comes through here, so a game is on disk before the
   * ring has finished repainting -- the game's whole promise is that
   * closing the app mid-adventure costs nothing, and a choice the player
   * made and the app then forgot is the one failure it cannot recover from.
   */
  const commitAdventureSave = useCallback((next: GameSave) => {
    setAdventureSave(next)
    persistMenuStateNow({ adventure: next })
  }, [persistMenuStateNow])

  /**
   * The adventure's tuning thumb, from the options panel's Debugging section
   * (model/chance.ts). Written straight onto the save -- which is where every
   * other thing about a run lives -- rather than into a second home on the
   * persisted menu; the adventure save already routes through both halves of
   * the persistence contract, so this needs neither a new field nor a new
   * line in `sanitizeMenu`.
   *
   * A save is CREATED if there is none, by exactly the call the game itself
   * makes when it first opens: a knob that silently did nothing until someone
   * had played once would be a knob nobody could trust.
   */
  const adventureSettings = adventureSave?.settings ?? DEFAULT_SETTINGS

  /**
   * ONE SETTER FOR FIVE SLIDERS, taking a patch.
   *
   * Five near-identical callbacks would be five places to forget the
   * create-if-absent line below, and the sixth setting would make it six.
   * `withTuning` clamps whatever arrives, so a caller cannot put an illegal
   * number in by passing one.
   */
  const setAdventureSettings = useCallback((patch: Partial<GameSave['settings']>) => {
    const base = adventureSave ?? emptySave(createSeed(Date.now()))
    commitAdventureSave(withTuning(base, patch))
  }, [adventureSave, commitAdventureSave])

  /**
   * TRUE MODE IS NOT A SLIDER and does not go through `withTuning`: turning
   * it on ENDS the run in progress, which is a different kind of act from
   * moving a number (model/gameState.ts's `withTrueMode`).
   */
  const setAdventureTrueMode = useCallback((value: boolean) => {
    const base = adventureSave ?? emptySave(createSeed(Date.now()))
    commitAdventureSave(withTrueMode(base, value))
  }, [adventureSave, commitAdventureSave])

  /** Whether the true mode switch is a click or a hold (model/gameState.ts). */
  const adventureTrueModeWouldWipe = adventureSave !== null && trueModeCostsProgress(adventureSave)

  /**
   * Gives the active slot over to the adventure and EMPTIES it -- the game
   * plays over a blank editor, not on top of somebody's note. Mirrors
   * openGuideViewHere in every respect except the last step.
   *
   * Does NOT raise the ring itself. A mode owning a slot IS an open ring
   * (SectionEditorArea.tsx), so raising it here would be a second, weaker
   * copy of that rule -- and the copy is what let a reload restore the
   * overlay without it.
   */
  /**
   * An image from the library, shown in the active slot (the overlay empties
   * it, as the adventure does). Escape, or a note arriving there, gives the
   * slot back; opening another image keeps the same return.
   */
  const openImageViewHere = useCallback(async (imageId: string) => {
    const handle = getActiveSection()
    if (!openOverlayHere('image', { imageId })) return
    await handle?.clearActiveNote().catch(() => undefined)
  }, [getActiveSection, openOverlayHere])

  // A rename from the image tag bar edits the notes open here and moves the
  // overlay record to the new name (imageLibraryStore.ts's renameImage).
  useEffect(() => {
    registerImageLibraryHost({
      // One per OPEN note, not per slot: a note in two slots is one document,
      // and an edit applied in one slot reaches the other through it. Applied
      // in an editor showing the note where there is one (one undo step there);
      // otherwise -- the note open only in a Time Machine view, read-only, or
      // still being written after its slot moved on -- to the document itself.
      // Every open note is listed, because the main process rewrites only the
      // notes nobody holds, and a document written later from an older text
      // would undo its rewrite.
      openNoteEditors: () => noteDocuments.openNoteIds().map((noteId) => {
        // True only when the edit was made: `change` answers whether the note
        // is open, and the edit is skipped when the text moved on meanwhile.
        const applyToDocument = (changes: Array<{ from: number; to: number; insert: string }>, expectedText: string) => {
          let applied = false
          noteDocuments.change(noteId, (text) => {
            if (text !== expectedText) return text
            applied = true
            return applyNonOverlappingChanges(text, changes)
          })
          return applied
        }
        const handle = [...sectionRegistryRef.current.values()].find((candidate) => (
          candidate.activeNoteId === noteId && candidate.previewedSnapshotId === null && candidate.adapterRef.current
        ))
        const adapter = handle?.adapterRef.current
        return {
          noteId,
          readText: () => noteDocuments.read(noteId) ?? '',
          applyEdit: (changes, expectedText) => Boolean(adapter?.applyEdit(changes, expectedText)) || applyToDocument(changes, expectedText),
        }
      }),
      onImageRenamed: (fromId, toId, rewrittenNoteIds) => {
        // The renderer's copy of each note main rewrote is stale (search,
        // chapters and previews read it): fetch the list again.
        if (rewrittenNoteIds.length > 0) void refreshNotesRef.current()
        const current = slotOverlayRef.current
        if (current?.kind !== 'image' || current.imageId !== fromId) return
        const next = { ...current, imageId: toId }
        setSlotOverlay(next)
        persistMenuStateNowRef.current({ slotOverlay: next })
      },
    })
  }, [noteDocuments])

  const openAdventureViewHere = useCallback(async () => {
    const handle = getActiveSection()
    if (!openOverlayHere('adventure')) return
    await handle?.clearActiveNote().catch(() => undefined)
  }, [getActiveSection, openOverlayHere])

  /**
   * Leaving the adventure. The SAVE is untouched: leaving is not losing, and
   * the same gesture that opened this drops straight back into the same
   * screen.
   *
   * Lowering the ring is part of leaving rather than a separate act, because
   * the ring is the whole game: a lowered ring over an empty slot is a lit
   * toggle with nothing behind it, which is precisely the orphan this work
   * exists to make unreachable. Dismissing the ring therefore comes back
   * here too -- see the mode's `onDismiss` below.
   */
  const closeAdventureView = useCallback(async (): Promise<void> => {
    setIsEscapeHoldPanelOpen(false)
    clearEscapeHoldTimer()
    await closeOverlay()
  }, [clearEscapeHoldTimer, closeOverlay])

  /**
   * The User Guide window control's other half. Left click is the guide
   * (handleHelpGuideToggle); right click is the adventure, opening it over
   * an empty slot or -- since a lit toggle always goes out when pressed,
   * whichever button press lit it -- closing it again.
   *
   * Deliberately hung off that button rather than given one of its own: the
   * game is a thing you find, and the guide's button is where somebody
   * poking at an unfamiliar app pokes. It reports itself honestly once
   * found (the button lights and turns into a flame), so it is a secret
   * exactly once.
   */
  const handleHelpGuideContextMenu = useCallback(async () => {
    if (adventureSectionId) {
      await closeAdventureView()
      return
    }
    await openAdventureViewHere()
  }, [adventureSectionId, closeAdventureView, openAdventureViewHere])

  /**
   * The escape-hold ring's takeover by the adventure game, plus the status
   * the tab bar and chapter bar show around the empty editor -- see
   * packages/interaction/escapeMenu/escapeMenuContract.ts. App.tsx supplies the saved game
   * and the two acts the game cannot perform for itself (persisting a save,
   * handing the slot back); everything else is the module's own.
   */
  // Stable identity, not an inline arrow: this callback is a dependency of
  // the mode the hook memoizes, and a fresh function every render would
  // rebuild that mode every render -- re-rendering both editor sections for
  // nothing on every unrelated state change in this very large component.
  const handleAdventureLeave = useCallback(() => {
    void closeAdventureView()
  }, [closeAdventureView])

  const escapeMenuContribution = useAdventureEscapeMenu({
    desktop: true,
    isAdventureViewActive: adventureSectionId !== null,
    save: adventureSave,
    onCommitSave: commitAdventureSave,
    onLeave: handleAdventureLeave,
  })
  /**
   * The escape-menu contribution a slot draws: the adventure where it lives.
   */
  const escapeMenuForSection = (sectionId: string): EscapeMenuContribution | null => {
    if (sectionId === adventureSectionId) return escapeMenuContribution
    return null
  }
  // Plain assignment every render, like persistMenuStateNowRef's -- a
  // conditional or effect-based one would let the handler above read a stale
  // mode for a frame, which for a dismissal is a frame that matters.
  escapeMenuModeRef.current = (activeSectionId ? escapeMenuForSection(activeSectionId)?.activeMode : null) ?? null

  /**
   * WHETHER A RING IS UP IN THE SLOT THE READER IS IN.
   *
   * Every consumer of this is about the reader's current keyboard and focus
   * context -- does Escape belong to a ring, should a click refocus an
   * editor -- so the question is about the ACTIVE slot and not about the
   * window.
   *
   * `isEscapeHoldPanelOpen` alone means "the reader raised it", and that is
   * not the whole story: a mode owning a slot IS an open ring
   * (escapeMenuContract.ts), because the ring is that mode's entire
   * interface rather than a menu over something else.
   *
   * Reloading with the adventure up is what exposed that: the overlay is
   * persisted and came back, the raised flag is transient session state and
   * did not, so the slot returned occupied with nothing in it -- half a
   * mode. Deriving it rather than re-raising the flag on restore is the
   * difference between the state being unrepresentable and it merely being
   * fixed on one path.
   *
   * BUT A MODE COUNTS ONLY IN ITS OWN SLOT. A mode is not a menu competing
   * for the one ring the window has; it is a slot's persistent interface
   * that happens to be drawn as one. Counting it here whatever slot it sat
   * in made a second slot's Escape belong to a game the reader was not
   * looking at -- and, worse, the ring itself followed focus out of the
   * game's slot and left it with no interface at all. Visibility is per
   * slot now (SectionEditorArea's isEscapeHoldActive); this is the active
   * slot's answer alone.
   *
   * This cannot deadlock against the converse rule (lowering the ring runs
   * the mode's onDismiss, which ends the mode): closing removes the mode in
   * the same action, and the mode's absence is what lets the ring stay down.
   */
  const isModeOwningActiveSlot = escapeMenuModeRef.current !== null
  const isEscapeRingUp = isEscapeHoldPanelOpen || isModeOwningActiveSlot
  // Plain assignment every render, for the same reason as the mode ref's.
  isModeOwningActiveSlotRef.current = isModeOwningActiveSlot

  // A FAILED EXPORT OR IMPORT raises the ring, which says what failed in its
  // middle (EscapeHoldPanel) until it is lowered or used, or the reader
  // presses anywhere. A game in the slot has its own ring up, which says it.
  // The visualizer covers the note and its ring: there the log alone has it.
  useEffect(() => {
    const show = () => {
      if (readActionFailure() === null) return
      if (isVisualizerMode) dismissActionFailure()
      else if (!isModeOwningActiveSlotRef.current) setIsEscapeHoldPanelOpen(true)
    }
    show()
    return subscribeActionFailure(show)
  }, [isVisualizerMode])
  useEffect(() => {
    window.addEventListener('pointerdown', dismissActionFailure, true)
    return () => window.removeEventListener('pointerdown', dismissActionFailure, true)
  }, [])
  useEffect(() => {
    if (!isEscapeRingUp) return
    return dismissActionFailure
  }, [isEscapeRingUp])

  /**
   * The window control is a TOGGLE, and a toggle that is lit always goes out
   * when pressed -- wherever the guide happens to be open. Making it depend on
   * which slot is focused (closing here, moving it there) would mean the same
   * button did two different things depending on state the user isn't looking
   * at, which is not what a toggle promises.
   */
  const handleHelpGuideToggle = useCallback(async () => {
    // A lit toggle goes out when pressed, and the adventure lights this same
    // button -- so a left click on a lit flame ends the adventure rather
    // than opening the guide behind it. Anything else would mean the button
    // sometimes stays lit after being pressed, which is the one thing a
    // toggle promises never to do.
    if (adventureSectionId) {
      await closeAdventureView()
      return
    }
    if (guideSectionId) {
      await closeOverlay()
      return
    }
    await openGuideViewHere()
  }, [adventureSectionId, closeAdventureView, guideSectionId, closeOverlay, openGuideViewHere])

  /**
   * The quick-actions menu is an OPEN, not a toggle: it says "User Guide", and
   * it is invoked from inside a particular slot. So it brings the guide HERE,
   * closing it wherever it was -- there is only ever one.
   */
  // F1: a tap toggles the guide -- closes it wherever it is showing, or
  // brings it into the active slot -- and a hold shows the shortcut
  // reference while held (shared/useHelpKey.ts). Unlike the window control
  // this is not the adventure's toggle too: the key says "help", so it never
  // ends a game that happens to light the same button. Nor does it open the
  // guide OVER the game: a slot has one overlay record, so the guide would
  // overwrite the game's and closing it would leave the slot empty. With the
  // game in the active slot and no guide showing, the tap does nothing; the
  // hold still shows the reference, which touches no slot.
  const isShortcutReferenceOpen = useHelpKey(() => {
    if (guideSectionId) {
      void closeOverlay()
      return
    }
    if (adventureSectionId === activeSectionId) return
    void openGuideViewHere()
  })
  // The visualizer's grid wave is portalled above everything, the quick
  // reference included, so it stands down while the reference is held.
  useEffect(() => {
    document.documentElement.classList.toggle('is-shortcut-reference-open', isShortcutReferenceOpen)
  }, [isShortcutReferenceOpen])

  const handleHelpModeOpen = useCallback(async () => {
    if (guideSectionId === activeSectionId) return
    // openOverlayHere hands the other slot its note back on its own, so the
    // guide never needs closing first -- moving IS closing, there.
    await openGuideViewHere()
  }, [guideSectionId, activeSectionId, openGuideViewHere])


  const askedTitleRef = useRef<{ noteId: string; title: string } | null>(null)
  const updateActiveNoteTitlePreview = useCallback((nextText: string) => {
    const activeNoteId = getActiveSection()?.activeNoteId
    if (!activeNoteId) return

    const nextTitle = deriveNoteTitleFromText(nextText)
    // Both the list as last rendered and the title last asked for: an edit
    // may follow another before React has rendered the first one's title.
    const asked = askedTitleRef.current
    if (noteById(notesRef.current, activeNoteId)?.title === nextTitle
      && (asked?.noteId !== activeNoteId || asked.title === nextTitle)) return
    askedTitleRef.current = { noteId: activeNoteId, title: nextTitle }

    setNotes((previous) => {
      const index = previous.findIndex((note) => note.id === activeNoteId)
      if (index < 0) return previous

      const existing = previous[index]
      if (existing.title === nextTitle) {
        return previous
      }

      const next = [...previous]
      next[index] = {
        ...existing,
        title: nextTitle,
      }
      return next
    })
  }, [getActiveSection, setNotes])
  updateActiveNoteTitlePreviewRef.current = updateActiveNoteTitlePreview

  /**
   * "Set aside": stop showing the undocked note and bring the slot's own
   * section straight back. Cheap because the section never left -- undocked is
   * presentation only, so this is clearing a marker, not reloading anything.
   *
   * Deletes the note ONLY when it is still exactly the template the shortcut
   * created (the interrupted-before-typing case, where nothing is lost and
   * keeping it would leave a blank note in the sidebar forever). Anything the
   * user actually wrote is kept and stays reachable from the sidebar --
   * setting aside is never a way to discard writing.
   */
  const handleSetAsideUndockedNote = useCallback(async () => {
    const pending = undockedNote
    if (!pending) return
    setSlotOverlay(null)
    persistMenuStateNow({ slotOverlay: null })

    const handle = sectionRegistryRef.current.get(pending.sectionId)
    // Discard only when the note is genuinely still the untouched template,
    // and decide that from the DATABASE rather than any renderer cache.
    // Both in-memory sources can be stale in ways that agree with each other
    // -- the editor buffer misses text that arrived by another route, and the
    // notes list misses anything not yet refreshed -- and when they agree
    // wrongly the note gets deleted with the user's writing in it. Caught
    // exactly that way in testing. One IPC read at a rare gesture is nothing;
    // deleting someone's note is not.
    const template = NEW_NOTE_TEMPLATE.trim()
    await handle?.flushPendingSaveNow?.().catch(() => undefined)
    const persisted = await window.thockdownNotes?.loadNote({ id: pending.noteId }).catch(() => null)
    const liveText = handle?.readEditorText() ?? null
    const isUntouched = persisted !== null
      && persisted !== undefined
      && (persisted.text ?? '').trim() === template
      && (liveText === null || liveText.trim() === template)

    if (pending.previousNoteId) await handle?.activateNote(pending.previousNoteId).catch(() => undefined)
    else await handle?.clearActiveNote().catch(() => undefined)

    if (isUntouched) {
      await window.thockdownNotes?.deleteNote({ id: pending.noteId }).catch((error) => {
        console.error('Failed to discard an untouched undocked note', error)
      })
      await refreshNotes()
    }
    // One record now, so there is no other half to read and pass through:
    // clearing the overlay cannot revert a sibling field, because there is
    // no sibling field.
  }, [undockedNote, refreshNotes, persistMenuStateNow])

  /**
   * handleSwapSection is declared much further down this file, so depending on
   * it directly here is a temporal-dead-zone trap -- and a plain dependency
   * array would silently pin the call to a stale closure instead (the same
   * hazard persistMenuStateNowRef exists for; see CLAUDE.md).
   */
  const handleSwapSectionRef = useRef<((outgoingSectionId: string, incomingSectionId: string) => Promise<void>) | null>(null)

  /**
   * Files the undocked note into an existing section chosen from the picker.
   *
   * Order matters and is not arbitrary: the note is pinned into the TARGET
   * section and recorded as its active note BEFORE the swap, because
   * handleSwapSection opens whatever the incoming section last showed. Doing
   * it the other way round swaps first and lands the reader on that section's
   * previous note, silently dropping the thing they were just writing.
   */
  const handleDockUndockedNoteIntoSection = useCallback(async (candidateSectionId: string) => {
    const pending = undockedNote
    if (!pending) return

    await window.thockdownTabs?.addTab(candidateSectionId, pending.noteId).catch((error) => {
      console.error('Failed to pin an undocked note into its chosen section', error)
    })
    await window.thockdownSections?.setActiveNote(candidateSectionId, pending.noteId).catch(() => undefined)
    setSlotOverlay(null)
    persistMenuStateNow({ slotOverlay: null })
    await handleSwapSectionRef.current?.(pending.sectionId, candidateSectionId)
  }, [persistMenuStateNow, undockedNote])

  const createNote = useCallback(async (initialText = NEW_NOTE_TEMPLATE) => {
    if (!window.thockdownNotes) return
    if (!persistenceReady) return
    if (noteTransitionLockRef.current) return

    const section = getActiveSection()
    if (section?.isPreviewMode) {
      // A brand-new note always lands in edit mode. On a forced-preview note
      // (a timeless note) `isPreviewMode` is true regardless of the section's
      // own persisted mode, so toggling is not available -- drive the
      // underlying flag to edit directly instead of skipping, which used to
      // leave the new note sitting in preview.
      if (section.isForcedPreviewNote) section.setIsPreviewMode(false)
      else section.toggleRenderViewMode()
    }

    noteTransitionLockRef.current = true
    try {
      await section?.flushPendingSaveNow()
      const created = await window.thockdownNotes.createNote({ initialText })
      await refreshNotes(created.id)
      const previousNoteId = section?.activeNoteId ?? null
      await getActiveSection()?.activateNote(created.id, initialText.length)
      // Born undocked: this path never pins, so the note is genuinely absent
      // from every section's tab list rather than hidden from one.
      if (activeSectionId) {
        const overlay: SlotOverlay = {
          kind: 'undocked',
          sectionId: activeSectionId,
          previousNoteId,
          noteId: created.id,
        }
        setSlotOverlay(overlay)
        persistMenuStateNow({ slotOverlay: overlay })
      }
      setSidebarMode('date')
    } catch (error) {
      console.error('Failed to create note', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [activeSectionId, getActiveSection, noteTransitionLockRef, persistenceReady, persistMenuStateNow, refreshNotes])

  const createNoteFromClipboardTitle = useCallback(async () => {
    let title: string

    try {
      const clipboardText = await navigator.clipboard.readText()
      title = sanitizeClipboardTitle(clipboardText)
    } catch {
      title = FALLBACK_NEW_NOTE_TITLE
    }

    await createNote(`# ${title}\n\n`)
  }, [createNote])

  const importExternalFileAsTempNote = useCallback(async (filePath: string, targetSectionId?: string) => {
    const externalApi = window.thockdownExternalFiles
    const notesApi = window.thockdownNotes
    if (!externalApi || !notesApi) return
    if (!persistenceReady) return

    // Asked for by the system or a drop, not aimed at what is on screen: it waits its turn.
    await noteTransitionLockRef.acquire()
    try {
      // Falls back to the active section when the caller has no specific
      // drop target (opening via OS "Open With" / pending-files-at-launch,
      // neither of which has a section to target).
      const targetSection = targetSectionId
        ? getActiveSectionHandle(sectionRegistryRef, targetSectionId)
        : getActiveSection()
      if (targetSectionId) {
        markSectionActive(targetSectionId)
      }
      await targetSection?.flushPendingSaveNow()

      const existingTempId = await notesApi.getNoteIdByExternalPath({ externalPath: filePath })
      if (existingTempId) {
        console.debug('[external-note] external file already tracked, activating existing temp note', { filePath, noteId: existingTempId })
        await refreshNotes(existingTempId)
        await targetSection?.activateNote(existingTempId)
        setSidebarMode('external')
        return
      }

      const [fileName, diskSnapshot] = await Promise.all([
        externalApi.getFileBasename(filePath),
        externalApi.readFileSnapshot(filePath),
      ])

      if (diskSnapshot === null) {
        reportActionFailure('not opened', { reason: 'it cannot be read' }, fileName)
        return
      }

      const content = diskSnapshot.content

      const initialTitle = titleFromFileBasename(fileName)
      const created = await notesApi.createNote({ initialText: content, externalPath: filePath, title: initialTitle })
      const noteId = created.id
      console.debug('[external-note] created temp note for external file', { noteId, filePath })

      // No saveNote here. createNote already stored this text through the
      // same main-process normalisation saveNote would apply, and set the
      // note clean and in sync; a second call wrote the whole file again
      // (and re-indexed it) for nothing.
      const normalizedContent = sanitizeDocumentText(content)
      // The note's baseline: what the FILE held, stamped with the file's own
      // modified time rather than the moment of import. Marked isFromDisk so
      // it is identifiable outright -- everything that later asks "has this
      // note changed since it came off disk" compares against this row, and
      // the previous approach (scan for a snapshot that isn't manual) picked a
      // different row as soon as an ordinary save added a second automatic one.
      await notesApi.saveNoteSnapshot({
        id: noteId,
        content: normalizedContent,
        isManual: true,
        isFromDisk: true,
        timestamp: new Date(diskSnapshot.modifiedAtMs).toISOString(),
      })
      console.debug('[external-note] saved from-disk baseline snapshot', {
        noteId, filePath, contentLength: normalizedContent.length, modifiedAtMs: diskSnapshot.modifiedAtMs,
      })
      await notesApi.updateExternalNoteState({ id: noteId, hasUnsavedChanges: false, syncMode: true })
      console.debug('[external-note] updated temp note sync state for imported external file', { noteId, hasUnsavedChanges: false, syncMode: true })
      await refreshNotes(noteId)
      await targetSection?.activateNote(noteId)
      // The one list that shows it.
      setSidebarMode('external')
    } catch (error) {
      reportActionFailure('not opened', error, filePath.split(/[\\/]/).pop())
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [getActiveSection, markSectionActive, noteTransitionLockRef, persistenceReady, refreshNotes])

  const enqueueExternalFileImport = useCallback((filePath: string, targetSectionId?: string) => {
    const normalizedPath = filePath.trim()
    if (!normalizedPath) return
    const pending = pendingExternalImportPathsRef.current
    if (pending.has(normalizedPath)) return
    pending.add(normalizedPath)

    const queue = externalOpenQueueRef.current
    externalOpenQueueRef.current = queue
      .then(async () => {
        try {
          await importExternalFileAsTempNote(normalizedPath, targetSectionId)
        } finally {
          pendingExternalImportPathsRef.current.delete(normalizedPath)
        }
      })
      .catch((error) => {
        console.error('External file import queue error', error)
        pendingExternalImportPathsRef.current.delete(normalizedPath)
      })
  }, [importExternalFileAsTempNote])

  const handleAppDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer?.types ?? [])
    const isFileDrag = types.includes('Files')
    if (!isFileDrag) {
      return
    }

    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }, [])

  // Bound in the CAPTURE phase on the app root, so a file drop is claimed on
  // the way down, before it reaches any editor. CM6's built-in drop handler
  // (@codemirror/view's handlers.drop) reads every dropped file as text and
  // inserts it at the drop point; bound as a bubble handler, this ran only
  // after that insertion had already altered the note under the cursor, and
  // the import then opened the same content a second time as a new note.
  // Non-file drops return untouched and carry on to their own handlers.
  // Declared further down; the drop handler reaches them through refs.
  const isImageLibraryShownRef = useRef(false)
  const handleViewModeButtonClickRef = useRef<(mode: SidebarMode) => void>(() => {})
  const handleAppDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer?.types ?? [])
    const isFileDrop = types.includes('Files')
    if (!isFileDrop) {
      return
    }

    // Files and folders dropped on the Images view are images for the vault,
    // which it turns to so the reader sees them arrive.
    if (isImageLibraryShownRef.current && (event.target as HTMLElement | null)?.closest('.sidebar-content')) {
      event.preventDefault()
      event.stopPropagation()
      handleViewModeButtonClickRef.current('archive')
      void importDroppedImageFiles(Array.from(event.dataTransfer.files ?? []))
      return
    }

    // Files and folders dropped on the Music Library are songs for one of its
    // sets (which one, musicLibraryView.ts decides), never notes to open.
    if (sidebarMode === 'songs' && (event.target as HTMLElement | null)?.closest('.sidebar-content')) {
      event.preventDefault()
      event.stopPropagation()
      void addDroppedFilesToMusicLibrary(Array.from(event.dataTransfer.files ?? []), event.target as Element | null)
      return
    }

    // Image files dropped onto a note's text are the editor's: it stores
    // them and references them where they landed (CM6Editor's drop handler,
    // and in the render view useImagePreviewGestures).
    // Dropped anywhere else they do nothing, rather than opening as a note.
    const files = Array.from(event.dataTransfer.files ?? [])
    if (files.length > 0 && files.every(isImageFile)) {
      if ((event.target as HTMLElement | null)?.closest('.cm-editor, .markdown-preview')) return
      event.preventDefault()
      event.stopPropagation()
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const file = event.dataTransfer.files?.[0]
    const filePath = file ? window.thockdownExternalFiles?.getPathForFile(file) : undefined
    if (!filePath) {
      return
    }

    // Which section's slot the file was actually dropped over -- this
    // handler is bound once on the app root (so it still fires when
    // dropped between/outside slots), so the target has to be resolved
    // from the DOM rather than assumed to be the active section.
    const targetSlot = (event.target as HTMLElement | null)?.closest<HTMLElement>('.editor-section-slot[data-section-id]')
    const targetSectionId = targetSlot?.dataset.sectionId

    enqueueExternalFileImport(filePath, targetSectionId)
  }, [enqueueExternalFileImport, sidebarMode])

  /**
   * Whether an external note differs from what was last recorded on disk.
   *
   * One mechanism, not three. This used to be backed by a second, independent
   * opinion: a `SAVE_DEBOUNCE_MS` effect that ran a full-document SHA-256 of
   * the note after every edit, compared it to a hash of the baseline, and
   * called `setNotes` with the answer.
   *
   * It was redundant. `useEditorSectionMount`'s own external branch already
   * maintains `hasUnsavedChanges` from exactly the same comparison, made
   * against the same baseline, synchronously on the edit itself -- and it does
   * it with a string comparison, which is effectively free here because an
   * edit almost always changes the document's LENGTH and V8 settles unequal
   * lengths without looking at the characters. Hashing 1.5M characters to
   * learn the same boolean is work nobody asked for.
   *
   * It was also harmful. Every one of those hashes ended in a `setNotes`,
   * whose re-render is one more chance to carry a stale text back into the
   * editor -- the failure this whole round has been chasing. Removing it is
   * both the cheaper and the safer answer.
   */
  const getCurrentExternalNoteModifiedState = useCallback((note: NoteSummary): boolean => {
    if (!isExternalNote(note)) return false

    // DERIVED, not tracked. For the note currently open, "does this differ
    // from the file" is answered by comparing the live document against the
    // baseline -- the content of the note's latest isFromDisk snapshot, held
    // in externalNoteOriginalTextByIdRef from activation.
    //
    // It used to be tracked instead: the editor's own keystroke path compared
    // the same two strings, then pushed the answer through React state and an
    // IPC round trip whose reply pushed it again. That is what made an
    // external note behave differently from an ordinary one while typing, and
    // the extra renders it produced are what let a stale text reach the editor
    // -- dropped keystrokes and a caret left behind, none of which happen once
    // the external tag is removed.
    //
    // The comparison itself is cheap where it now sits: an edit almost always
    // changes the document's LENGTH, and V8 settles unequal-length strings
    // without reading their characters.
    //
    // The section is looked up when this runs, not taken as a dependency.
    // This is only ever called while App renders the sidebar list, and App
    // re-renders on every commit of the section's text, so the answer is
    // always current. Depending on the section's handle instead recreated
    // this callback on every keystroke, and a memoized callback recreated
    // at a different rate from its neighbours in App's scope is what links
    // stale render scopes into an unbounded chain (see
    // editorSection/useDisplayedNoteText.ts) -- measured, this one made the
    // chain 300 links deep in 50 cycles of typing.
    const section = getActiveSection()
    if (note.id === section?.activeNoteId) {
      const baseline = externalNoteOriginalTextByIdRef.current.get(note.id)
      if (baseline === undefined) return Boolean(note.hasUnsavedChanges)
      return section.readEditorText() !== baseline
    }

    // A note that is not open has no live document to compare; its persisted
    // flag is the last thing a save or close recorded about it.
    return Boolean(note.hasUnsavedChanges)
  }, [getActiveSection, externalNoteOriginalTextByIdRef])

  const updateNoteAssignedId = useCallback((noteId: string, assignedId: string) => {
    setNotes((previous) => previous.map((note) => (note.id === noteId ? { ...note, assignedId } : note)))
  }, [setNotes])

  // Session-only memory (never persisted) of the last anchor set via the
  // toolbar button or Shift+Ctrl+L, anywhere in the app -- not scoped to any
  // one section or note, since the whole point is linking to it later from
  // wherever. A plain ref, not state: only ever read imperatively at
  // link-insertion time, never rendered.
  const lastAnchorRef = useRef<{ noteId: string; chapterId: string; anchorId: string }>({ noteId: '', chapterId: '', anchorId: '' })

  const recordLastAnchor = useCallback((payload: { noteId: string; chapterId: string; anchorId: string }) => {
    lastAnchorRef.current = payload
  }, [])

  const getLinkTargetPrefill = useCallback(() => {
    const { noteId, chapterId, anchorId } = lastAnchorRef.current
    return `$${noteId}§${chapterId}#${anchorId}`
  }, [])

  const handleViewModeButtonClick = useCallback((mode: SidebarMode) => {
    const section = getActiveSection()
    // The click that ends the Trash button's completed hold (which emptied
    // the trash) selects nothing.
    if (mode === 'trash' && section?.consumeTrashViewHoldClick()) return

    if (mode === sidebarMode) {
      return
    }

    if (mode === 'trash') {
      runSidebarMenuTransition('trash')
      return
    }

    if (mode === 'find') {
      runSidebarMenuTransition('find')
      requestAnimationFrame(() => {
        sidebarSearchInputRef.current?.focus()
        sidebarSearchInputRef.current?.select()
      })
      return
    }

    runSidebarMenuTransition(mode)
  }, [
    getActiveSection,
    runSidebarMenuTransition,
    sidebarMode,
  ])
  handleViewModeButtonClickRef.current = handleViewModeButtonClick

  useEffect(() => {
    let disposed = false

    const bootstrap = async () => {
      // The bridge is installed before any page script runs (the preload in
      // Electron, `installBrowserMockBridges` before render in the browser),
      // and main registers every IPC handler before it creates the window.
      // So the bridge is either here now or never will be, and a call that
      // fails is a real failure rather than a startup race worth retrying.
      const thockdownNotes = window.thockdownNotes
      if (!thockdownNotes) {
        return
      }

      setPersistenceReady(false)

      {
        try {
          let listed = await thockdownNotes.listNotes()
          if (disposed) return

          if (listed.length === 0) {
            await thockdownNotes.createNote({ initialText: NEW_NOTE_TEMPLATE })
            listed = await thockdownNotes.listNotes()
            if (listed.length === 0) {
              throw new Error('Notes list remained empty after creating bootstrap note')
            }
          }

          const appState = window.thockdownState ? await window.thockdownState.loadAppState() : { selectedNoteId: null }
          if (disposed) return

          const restoredMusicSets = window.thockdownAudioPlayer
            ? await window.thockdownAudioPlayer.getMusicSets()
            : FACTORY_MUSIC_SETS.map((set) => ({ ...set }))
          if (disposed) return
          setMusicSets(restoredMusicSets)

          let restoredOverlay: SlotOverlay | null = null

          if (appState.menu) {
            const loadedSidebarViewState: SidebarViewStateByMode = {
              date: sanitizeSidebarViewState(appState.menu.sidebarViewState?.date),
              category: sanitizeSidebarViewState(appState.menu.sidebarViewState?.category),
              archive: sanitizeSidebarViewState(appState.menu.sidebarViewState?.archive),
              trash: sanitizeSidebarViewState(appState.menu.sidebarViewState?.trash),
              external: sanitizeSidebarViewState(appState.menu.sidebarViewState?.external),
              dashboard: sanitizeSidebarViewState(appState.menu.sidebarViewState?.dashboard),
              schedules: sanitizeSidebarViewState(appState.menu.sidebarViewState?.schedules),
              soundstages: sanitizeSidebarViewState(appState.menu.sidebarViewState?.soundstages),
              layouts: sanitizeSidebarViewState(appState.menu.sidebarViewState?.layouts),
              keystrokeSounds: sanitizeSidebarViewState(appState.menu.sidebarViewState?.keystrokeSounds),
              visualizer: sanitizeSidebarViewState(appState.menu.sidebarViewState?.visualizer),
              songs: sanitizeSidebarViewState(appState.menu.sidebarViewState?.songs),
              soundscapes: sanitizeSidebarViewState(appState.menu.sidebarViewState?.soundscapes),
              find: sanitizeSidebarViewState(appState.menu.sidebarViewState?.find),
              options: sanitizeSidebarViewState(appState.menu.sidebarViewState?.options),
            }
            // Sanitized again on this side deliberately: the browser-mode
            // mock bridge clones saved state verbatim and never runs
            // electron/stateService.ts's sanitizeMenu at all (CLAUDE.md),
            // so this is the only structural check a dev:browser session
            // ever gets -- and a malformed run must degrade to "no saved
            // adventure", not to a crash on launch.
            const restoredSave = sanitizeGameSave(appState.menu.adventure)
            setAdventureSave(restoredSave)
            // The adventure's overlay comes back whether or not a save did:
            // with no save, the game opens on its welcome screen, which is a
            // perfectly legible thing to find in a slot.
            restoredOverlay = appState.menu.slotOverlay ?? null
            setSlotOverlay(restoredOverlay)
            if (restoredOverlay?.kind === 'adventure') pendingAdventureSlotRef.current = restoredOverlay.sectionId

            setSidebarViewStateByMode(loadedSidebarViewState)
            setSidebarMode(appState.menu.sidebarMode)
            setSelectedMonths(new Set(appState.menu.selectedMonths))
            setSelectedYears(new Set(appState.menu.selectedYears))
            setSearchQuery(appState.menu.searchQuery)
            setOptionsSearchQuery(appState.menu.optionsSearchQuery ?? '')
            setOptionsSection(sanitizeOptionsSection(appState.menu.optionsSection))
            setMusicSetListGrouping(sanitizeMusicSetListGrouping(appState.menu.musicSetListGrouping))
            selectMusicLibrarySet(appState.menu.musicLibrarySlot ?? null)
            setSidebarSections(sanitizeSidebarSections(appState.menu.sidebarSections))
            setRestoredDocumentFindCaseSensitive(appState.menu.documentFindCaseSensitive ?? false)
            setRestoredDocumentFindWholeWord(appState.menu.documentFindWholeWord ?? false)
            getActiveSection()?.setIsPreviewMode(appState.menu.isPreviewMode ?? false)
            setViewStyle(appState.menu.viewStyle ?? 'calibrilight')
            setViewSpacing(resolvePersistedLineHeightMultiplier(appState.menu.viewSpacing, DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER))
            setViewLetterSpacingEm(resolvePersistedViewLetterSpacingEm(appState.menu.viewLetterSpacingEm, DEFAULT_VIEW_LETTER_SPACING_EM))
            setEditorStyle(appState.menu.editorStyle ?? DEFAULT_EDITOR_STYLE)
            setEditorSpacing(resolvePersistedLineHeightMultiplier(appState.menu.editorSpacing, DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER))
            {
              setVisualizerFont(sanitizeVisualizerFont(appState.menu.visualizerFont) ?? DEFAULT_VISUALIZER_FONT)
            }
            setVisualizerState({
              base: appState.menu.visualizer ?? DEFAULT_VISUALIZER,
              presets: sanitizeVisualizerPresetPreferences(appState.menu.visualizerPresets),
            })
            setEditorGlyphPaddingPx(
              clamp(
                roundEditorGlyphPaddingPx(appState.menu.editorGlyphPaddingPx ?? DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX),
                EDITOR_GLYPH_PADDING_MIN_PX,
                EDITOR_GLYPH_PADDING_MAX_PX,
              ),
            )
            setUiFontStyle(appState.menu.uiFontStyle ?? DEFAULT_UI_FONT_KEY)
            // Both size modes' font sizes at once, straight into the pair --
            // not through the mode-aware setters, which would write them all
            // into whichever mode is current before isDoubleSizeMode (restored
            // below) has landed.
            setFontSizesByMode(resolvePersistedFontSizesByMode(appState.menu))
            setBorderRadiusRegularPx(
              clamp(
                Math.round(appState.menu.borderRadiusRegularPx ?? DEFAULT_BORDER_RADIUS_REGULAR_PX),
                BORDER_RADIUS_REGULAR_MIN_PX,
                BORDER_RADIUS_REGULAR_MAX_PX,
              ),
            )
            setSpacingRegularPx(
              clamp(
                Math.round(appState.menu.spacingRegularPx ?? DEFAULT_SPACING_REGULAR_PX),
                SPACING_REGULAR_MIN_PX,
                SPACING_REGULAR_MAX_PX,
              ),
            )
            setBorderAlphaPercent(
              clamp(
                Math.round(appState.menu.borderAlphaPercent ?? DEFAULT_BORDER_ALPHA_PERCENT),
                BORDER_ALPHA_PERCENT_MIN,
                BORDER_ALPHA_PERCENT_MAX,
              ),
            )
            setBoxShadowAlphaPercent(
              clamp(
                Math.round(appState.menu.boxShadowAlphaPercent ?? DEFAULT_BOX_SHADOW_ALPHA_PERCENT),
                BOX_SHADOW_ALPHA_PERCENT_MIN,
                BOX_SHADOW_ALPHA_PERCENT_MAX,
              ),
            )
            setRenderScrollDynamic(
              clamp(
                appState.menu.renderScrollDynamic
                  ?? appState.menu.renderScrollEaseMultiplier
                  ?? deriveRenderScrollDynamicFromResponsiveness(
                    appState.menu.renderScrollResponsiveness
                    ?? appState.menu.renderScrollDistanceTimeInfluence
                    ?? getRenderScrollResponsiveness(),
                  ),
                0.1,
                5,
              ),
            )
            setRenderScrollTotalTimeSec(appState.menu.renderScrollTotalTimeSec ?? getRenderScrollTotalTimeSec())
                  setRenderScrollMaxSpeedPxPerSec(appState.menu.renderScrollMaxSpeedPxPerSec ?? getRenderScrollMaxSpeedPxPerSec())
            setRenderScrollSkew(appState.menu.renderScrollSkew ?? getRenderScrollSkew())
            // Clamped on the way in, the way renderScrollDynamic is: the
            // module-level setters clamp anyway, so a stored value from
            // outside the current bounds would otherwise leave the SLIDER
            // showing a number the scrolling does not actually use -- and
            // a control disagreeing with its own effect is worse than a
            // setting quietly moving to the nearest one that exists.
            setWheelSpinThresholdMsState(clamp(
              appState.menu.wheelSpinThresholdMs ?? getWheelSpinThresholdMs(),
              WHEEL_SPIN_THRESHOLD_OFF,
              WHEEL_SPIN_THRESHOLD_MAX_MS,
            ))
            setWheelSpinDampenDivisorState(clamp(
              appState.menu.wheelSpinDampenDivisor ?? getWheelSpinDampenDivisor(),
              WHEEL_SPIN_DAMPEN_ENDLESS,
              WHEEL_SPIN_DAMPEN_DIVISOR_MAX,
            ))
            setWheelSpinCutoffMsState(clamp(
              appState.menu.wheelSpinCutoffMs ?? getWheelSpinCutoffMs(),
              WHEEL_SPIN_CUTOFF_MIN_MS,
              WHEEL_SPIN_CUTOFF_MAX_MS,
            ))
            setWheelStepRowsState(clamp(
              appState.menu.wheelStepRows ?? getWheelStepRows(),
              WHEEL_STEP_ROWS_MIN,
              WHEEL_STEP_ROWS_MAX,
            ))
            setWheelStepLinesState(clamp(
              appState.menu.wheelStepLines ?? getWheelStepLines(),
              WHEEL_STEP_LINES_MIN,
              WHEEL_STEP_LINES_MAX,
            ))
            setGlazeSettings(sanitizeGlazeSettings(appState.menu.glaze, DEFAULT_GLAZE_SETTINGS))
            setBoxBevel(sanitizeBoxBevel(appState.menu.boxBevel))
            setUiMode(appState.menu.uiMode === 'dark' ? 'dark' : 'light')
            applyDarkModePreset(appState.menu.darkMode ?? 'none')
            setFilterInvert(appState.menu.filterInvert ?? 0)
            setFilterSepia(appState.menu.filterSepia ?? 0)
            setFilterHueRotate(appState.menu.filterHueRotate ?? 0)
            setFilterBrightness(appState.menu.filterBrightness ?? 1)
            setFilterContrast(appState.menu.filterContrast ?? 1)
            setFilterSaturate(appState.menu.filterSaturate ?? 0.5)
            setFilterColorize(appState.menu.filterColorize ?? 0)
            setFilterColorizeHue(appState.menu.filterColorizeHue ?? 0)
            setKeystrokeSoundPreferences(sanitizeKeystrokeSoundPreferences(appState.menu.keystrokeSoundPresets))
            setRemoteImagesAllowed(appState.menu.allowRemoteImages === true)
            setSidebarShowsImages(appState.menu.sidebarShowsImages === true)
            setImportRenamesExisting(appState.menu.importRenamesExisting === true)
            if (typeof appState.menu.musicVolume === 'number') setMusicVolume(appState.menu.musicVolume)
            if (typeof appState.menu.musicReverbAmount === 'number') setMusicReverbAmount(appState.menu.musicReverbAmount)
            if (typeof appState.menu.musicReverbRoom === 'number') setMusicReverbRoom(appState.menu.musicReverbRoom)
            if (typeof appState.menu.musicReverbFoliage === 'number') setMusicReverbFoliage(clamp(appState.menu.musicReverbFoliage, 0, 1))
            setMusicStereoWidth(sanitizeStereoWidth(appState.menu.musicStereoWidth))
            setMusicMuted(appState.menu.musicMuted ?? false)
            setMusicReverbBypassed(appState.menu.musicReverbBypassed ?? false)
            setSoundscapeChannel(appState.menu.soundscapeChannel ?? true)
            setTimer(sanitizeTimer(appState.menu.soundkeeperTimer))
            if (appState.menu.soundkeeperSchedule) setSchedule(appState.menu.soundkeeperSchedule)
            // Restored from the previous session: it rises from silence, as the music does.
            soundscapeEngine.fadeInNextStart(RESTORE_FADE_IN_SEC)
            setSoundscapePreferences(sanitizeSoundscapePreferences(appState.menu.soundscapes))
            if (Array.isArray(appState.menu.musicActiveSlots)) {
              const existingSlots = new Set(restoredMusicSets.map((set) => set.slot))
              setMusicActiveSlots((appState.menu.musicActiveSlots as number[]).filter((slot) => existingSlots.has(slot)))
            }
            if (appState.menu.musicPoolFilter) setMusicPoolFilter(sanitizePoolFilter(appState.menu.musicPoolFilter))
            if (appState.menu.musicPoolTags) setMusicPoolTags(sanitizePoolTags(appState.menu.musicPoolTags))
            setMusicLibraryChoice(sanitizeLibraryChoice(appState.menu.musicLibraryChoice))
            setPlayPresetSlots(slotsOf(appState.menu.soundkeeperPlayPresets))
            if (typeof appState.menu.audioOutputDeviceId === 'string') setAudioOutputDeviceId(appState.menu.audioOutputDeviceId)
            if (appState.menu.musicPlayMode) setMusicPlayModeState(sanitizePlayMode(appState.menu.musicPlayMode))
            setMusicPlayOrder(sanitizePlayOrder(appState.menu.musicPlayOrder ?? appState.menu.musicPlayMode))
            setMusicChannel(appState.menu.musicChannel ?? true)
            setSoundstagePreferences(sanitizeSoundstagePreferences(appState.menu.musicSoundstages))
            setMusicEqCurve(sanitizeEqCurve(appState.menu.musicEqCurve))
            if (typeof appState.menu.musicLastSongId === 'number') {
              const positionSec = appState.menu.musicLastPositionSec ?? 0
              const wasPlaying = appState.menu.musicWasPlaying ?? false
              setMusicRestoreSongId(appState.menu.musicLastSongId)
              setMusicRestorePositionSec(positionSec)
              setMusicRestoreWasPlaying(wasPlaying)
              // Prime the ref immediately so a save triggered before AudioControls
              // mounts/restores doesn't clobber the persisted values with defaults.
              musicPlaybackRef.current = { songId: appState.menu.musicLastSongId, positionSec, wasPlaying }
            }
            setHighlightColors({
              caret: appState.menu.highlightCaretColor ?? DEFAULT_HIGHLIGHT_COLORS.caret,
              search: appState.menu.highlightSearchColor ?? DEFAULT_HIGHLIGHT_COLORS.search,
              selectionEdit:
                appState.menu.highlightSelectionEditColor
                ?? appState.menu.highlightSelectionColor
                ?? DEFAULT_HIGHLIGHT_COLORS.selectionEdit,
              selectionRender:
                appState.menu.highlightSelectionRenderColor
                ?? appState.menu.highlightSelectionColor
                ?? DEFAULT_HIGHLIGHT_COLORS.selectionRender,
              textBase: appState.menu.highlightTextBaseColor ?? DEFAULT_HIGHLIGHT_COLORS.textBase,
              textEmbossEdit:
                appState.menu.highlightTextEmbossEditColor
                ?? appState.menu.highlightTextEmbossColor
                ?? DEFAULT_HIGHLIGHT_COLORS.textEmbossEdit,
              textEmbossRender:
                appState.menu.highlightTextEmbossRenderColor
                ?? appState.menu.highlightTextEmbossColor
                ?? DEFAULT_HIGHLIGHT_COLORS.textEmbossRender,
              textEmbossUi:
                appState.menu.highlightTextEmbossUiColor
                ?? appState.menu.highlightTextEmbossColor
                ?? DEFAULT_HIGHLIGHT_COLORS.textEmbossUi,
              background: appState.menu.highlightBackgroundColor ?? DEFAULT_HIGHLIGHT_COLORS.background,
              topBackground: appState.menu.highlightTopBackgroundColor ?? DEFAULT_HIGHLIGHT_COLORS.topBackground,
              bottomBackground: appState.menu.highlightBottomBackgroundColor ?? DEFAULT_HIGHLIGHT_COLORS.bottomBackground,
              gridOutline: appState.menu.highlightGridOutlineColor ?? DEFAULT_HIGHLIGHT_COLORS.gridOutline,
              grid: appState.menu.highlightGridColor ?? DEFAULT_HIGHLIGHT_COLORS.grid,
              gutterBackground: appState.menu.highlightGutterBackgroundColor ?? DEFAULT_HIGHLIGHT_COLORS.gutterBackground,
              immersiveScrollThumb: appState.menu.highlightImmersiveScrollThumbColor ?? DEFAULT_HIGHLIGHT_COLORS.immersiveScrollThumb,
              flowTrail: appState.menu.highlightFlowTrailColor ?? DEFAULT_HIGHLIGHT_COLORS.flowTrail,
              spellCheck: appState.menu.highlightSpellCheckColor ?? DEFAULT_HIGHLIGHT_COLORS.spellCheck,
              reviewLine: appState.menu.highlightReviewColor ?? DEFAULT_HIGHLIGHT_COLORS.reviewLine,
              warningLine: appState.menu.highlightWarningColor ?? DEFAULT_HIGHLIGHT_COLORS.warningLine,
              lineNumber: appState.menu.highlightLineNumberColor ?? DEFAULT_HIGHLIGHT_COLORS.lineNumber,
              base: appState.menu.highlightBaseColor ?? DEFAULT_HIGHLIGHT_COLORS.base,
              inputFields: appState.menu.highlightInputFieldsColor ?? DEFAULT_HIGHLIGHT_COLORS.inputFields,
              appButtons: appState.menu.highlightAppButtonsColor ?? DEFAULT_HIGHLIGHT_COLORS.appButtons,
              markdownHeadline: appState.menu.highlightMarkdownHeadlineColor ?? DEFAULT_HIGHLIGHT_COLORS.markdownHeadline,
              markdownList: appState.menu.highlightMarkdownListColor ?? DEFAULT_HIGHLIGHT_COLORS.markdownList,
              markdownBlockquote: appState.menu.highlightMarkdownBlockquoteColor ?? DEFAULT_HIGHLIGHT_COLORS.markdownBlockquote,
              markdownCode: appState.menu.highlightMarkdownCodeColor ?? DEFAULT_HIGHLIGHT_COLORS.markdownCode,
              markdownChecked: appState.menu.highlightMarkdownCheckedColor ?? DEFAULT_HIGHLIGHT_COLORS.markdownChecked,
              markdownUnchecked: appState.menu.highlightMarkdownUncheckedColor ?? DEFAULT_HIGHLIGHT_COLORS.markdownUnchecked,
            })
            setEditorTextColors({
              editorEditText: appState.menu.editorEditTextColor ?? DEFAULT_EDITOR_TEXT_COLORS.editorEditText,
              editorRenderText: appState.menu.editorRenderTextColor ?? DEFAULT_EDITOR_TEXT_COLORS.editorRenderText,
            })
            // Global texture enable is intentionally fixed on; per-surface alpha controls visibility.
            setTextureMaterials(cloneTextureMaterials(appState.menu.textureMaterials ?? DEFAULT_TEXTURE_MATERIALS))
            setFeatures(sanitizeFeatureToggles(appState.menu))
            setSpellCheckDictionaries(appState.menu.spellCheckDictionaries ?? [...DEFAULT_SPELL_CHECK_DICTIONARIES])
            setTypingTrailSettings(sanitizeTypingTrailSettings(appState.menu.typingTrail))
            setSpeedReadingSettings(sanitizeSpeedReadingSettings(appState.menu.speedReading))
            setBeatSettings(sanitizeBeatSettings(appState.menu.beat))
            setFlashMatching(sanitizeFlashMatching(appState.menu.flashMatching))
            setFlashShapePreferences(sanitizeFlashShapePreferences(appState.menu.flashingPresets))
            setTooltipSettings(sanitizeTooltipSettings(appState.menu.tooltips))
            setRestoredTabBarMode(appState.menu.chapterBarMode ?? 'tabs')

            // Restore persisted sidebar visibility
            setIsSidebarVisible(appState.menu.isSidebarVisible ?? true)
            // Restore persisted double-size mode. Main process already applied
            // the zoom/minimum-size at boot from its own copy of this same
            // saved state (see electron/main.ts's createWindow) -- this just
            // syncs the renderer's own toggle/button state to match.
            // A window restored maximized on a display too small for double
            // size has already been turned to regular by the main process;
            // the mode follows, and that is saved. (Where availability
            // arrives after this, its own handler turns the mode off.)
            {
              const savedDoubleSize = appState.menu.isDoubleSizeMode ?? false
              const restoredDoubleSize = savedDoubleSize && isDoubleSizeAvailableRef.current
              isDoubleSizeModeRef.current = restoredDoubleSize
              setIsDoubleSizeMode(restoredDoubleSize)
              if (restoredDoubleSize !== savedDoubleSize) persistMenuStateNowRef.current({ isDoubleSizeMode: false })
            }
            const restoredReviewGutterVisibleBySection = appState.menu.reviewGutterVisibleBySection ?? {}
            setReviewGutterVisibleBySection(restoredReviewGutterVisibleBySection)
            // Legacy migration: states saved before the line-number/review-flag
            // split have no reviewFlagsVisibleBySection field at all -- seed it
            // from the old combined gutter value so upgrading doesn't silently
            // hide flags that were visible before. Once the user toggles
            // anything post-upgrade, the field gets persisted for real and this
            // fallback no longer applies.
            setReviewFlagsVisibleBySection(appState.menu.reviewFlagsVisibleBySection ?? restoredReviewGutterVisibleBySection)
            setEmptySceneStepBySection(appState.menu.emptySceneStepBySection ?? {})

            // Cursor appearance (color/size/speed) now lives in the active
            // UiLayoutLoadout, restored when that loadout is applied below.
            setCurrentPage(loadedSidebarViewState[appState.menu.sidebarMode].page)
            setCategoryUnfoldedPrimary(loadedSidebarViewState.category.unfoldedPrimary)
            setCategoryUnfoldedSecondary(loadedSidebarViewState.category.unfoldedSecondary)
            setArchiveUnfoldedPrimary(loadedSidebarViewState.archive.unfoldedPrimary)
            setArchiveUnfoldedSecondary(loadedSidebarViewState.archive.unfoldedSecondary)
            pendingSidebarScrollRestoreRef.current = {
              mode: appState.menu.sidebarMode,
              scrollTop: loadedSidebarViewState[appState.menu.sidebarMode].scrollTop,
            }

            setExportFolder(appState.menu.exportFolder ?? null)
          } else {
            setExportFolder(null)
          }

          const preferredId = appState.selectedNoteId
          const selectedSummary = (
            preferredId
              ? listed.find((note) => note.id === preferredId)
              : undefined
          ) ?? listed[0]

          if (disposed) return

          setNotes((previous) => mergeNoteSummaries(previous, listed))

          // Resolve which sections actually occupy a slot right now (sorted
          // left-to-right); fall back to the single default section if the
          // bridge isn't available or nothing is placed yet, so there's
          // never a moment with zero sections rendered.
          const rawSections = (await window.thockdownSections?.listSections()) ?? []
          const placedSections = rawSections
            .filter((entry) => entry.position !== null)
            .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          const resolvedSections = placedSections.length > 0
            ? placedSections
            : [{ id: DEFAULT_EDITOR_SECTION_ID, name: null, position: 0, widthFraction: null, fixedWidthPx: null, lastActiveNoteId: null, noteSlotInitialized: false }]
          if (disposed) return

          // Each section resolves its own initial note from its own
          // lastActiveNoteId; the leftmost section falls back to the
          // legacy app-wide selectedNoteId (pre-split-view installs, or a
          // fresh one, have no per-section memory yet), every other section
          // falls back to the first note in the list. That fallback only
          // applies to a section that's never had setActiveNote called on it
          // at all (noteSlotInitialized false) -- a section whose note was
          // explicitly cleared (e.g. via the section picker's "load empty"
          // option) has lastActiveNoteId: null too, but must stay empty
          // rather than being silently refilled on every restart.
          resolvedSections.forEach((entry, index) => {
            // The adventure's slot comes back EMPTY, the way it was left --
            // restoring its remembered note here would put a note under the
            // game, which is precisely what the view exists to avoid.
            if (restoredOverlay?.kind === 'adventure' && entry.id === restoredOverlay.sectionId) return
            const persistedNoteId = (
              entry.lastActiveNoteId && listed.some((note) => note.id === entry.lastActiveNoteId)
            ) ? entry.lastActiveNoteId : null
            if (persistedNoteId) {
              initialNoteIdBySectionIdRef.current.set(entry.id, persistedNoteId)
              return
            }
            if (entry.noteSlotInitialized) return
            const fallbackNoteId = index === 0 ? selectedSummary.id : listed[0].id
            initialNoteIdBySectionIdRef.current.set(entry.id, fallbackNoteId)
          })
          setEditorSections(resolvedSections)
          setActiveSectionId((previous) => {
            const preferredSectionId = restoredOverlay?.sectionId ?? previous
            return resolvedSections.some((entry) => entry.id === preferredSectionId)
              ? preferredSectionId
              : (resolvedSections.some((entry) => entry.id === previous) ? previous : resolvedSections[0].id)
          })

          // Restore the fixed/flexible pin state persisted for the placed
          // sections. Marking hydration complete (even when nothing is
          // pinned) is what arms the persist-on-change effect below.
          const restoredFixedWidths = new Map<string, number>()
          for (const entry of resolvedSections) {
            if (entry.position === null) continue
            if (typeof entry.fixedWidthPx === 'number' && entry.fixedWidthPx > 0) {
              restoredFixedWidths.set(entry.id, entry.fixedWidthPx)
            }
          }
          if (restoredFixedWidths.size > 0) {
            setFixedWidthPxForSections(restoredFixedWidths)
          }
          fixedWidthsHydratedRef.current = true

          if (window.thockdownChapters) chapterLists.connect(window.thockdownChapters)
          setPersistenceReady(true)
          setBootstrapError(null)
          return
        } catch (error) {
          console.error('Failed to initialize note lifecycle', error)
          if (!disposed) {
            setBootstrapError(error instanceof Error ? error.message : String(error))
          }
        }
      }
    }

    void bootstrap()

    return () => {
      disposed = true
      const section = getActiveSection()
      section?.cancelPendingEditUiStatePersist()
      section?.cancelPendingSave()
      if (appStateSaveTimerRef.current !== null) {
        window.clearTimeout(appStateSaveTimerRef.current)
        appStateSaveTimerRef.current = null
      }
    }
    // Deliberately mount-once: this bootstraps the app exactly one time.
    // getActiveSection changes identity on every active-section switch (it
    // depends on activeSectionId) -- adding it here would re-run the entire
    // bootstrap (re-fetch notes, re-init sections, etc.) on every note
    // switch. applyDarkModePreset is only called from within bootstrap()
    // itself using the freshly-loaded appState, not a value that needs to
    // stay in sync with later renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Drains initialNoteIdBySectionIdRef (populated by the bootstrap effect
  // above) once each section it names has actually mounted and registered
  // -- registerSectionHandle runs synchronously during a section's own
  // render, so by the time this effect fires after that commit, a
  // newly-listed section is already in the registry. Re-checks whenever
  // editorSections changes, so it naturally covers a section created later
  // (the "+" button) the same way it covers bootstrap's initial list.
  useEffect(() => {
    for (const entry of editorSections) {
      const pendingNoteId = initialNoteIdBySectionIdRef.current.get(entry.id)
      if (!pendingNoteId) continue
      const handle = getActiveSectionHandle(sectionRegistryRef, entry.id)
      if (!handle) continue
      initialNoteIdBySectionIdRef.current.delete(entry.id)
      if (handle.activeNoteId !== null) continue
      void handle.activateNote(pendingNoteId)
    }
  }, [editorSections])

  /**
   * The restored overlay's slot, drained ONCE -- the same one-shot pattern
   * as initialNoteIdBySectionIdRef above, and deliberately not a standing
   * effect that keeps forcing the slot to match the record.
   *
   * A standing one is what the old design had, and it is the App-to-section
   * half of the two-way reconciliation this work removed: with the record
   * as a dependency it would re-fire on any unrelated section change and
   * drag a reader who had navigated away back into a view they had left.
   *
   * Only the ADVENTURE needs draining at all. A restored guide or undocked
   * note is simply the note its section already persisted as its own active
   * note, so it comes back by the ordinary route with nothing special done
   * for it -- which is what deriving those two from the slot bought.
   */
  useEffect(() => {
    if (!persistenceReady) return
    const pending = pendingAdventureSlotRef.current
    if (!pending) return
    const handle = getActiveSectionHandle(sectionRegistryRef, pending)
    if (!handle) return
    pendingAdventureSlotRef.current = null
    markSectionActive(pending)
    if (handle.activeNoteId !== null) void handle.clearActiveNote()
  }, [editorSections, markSectionActive, persistenceReady])

  // Same drain pattern as above, for pendingChapterBarModeBySectionIdRef.
  useEffect(() => {
    for (const entry of editorSections) {
      const pendingMode = pendingChapterBarModeBySectionIdRef.current.get(entry.id)
      if (!pendingMode) continue
      const handle = getActiveSectionHandle(sectionRegistryRef, entry.id)
      if (!handle) continue
      pendingChapterBarModeBySectionIdRef.current.delete(entry.id)
      handle.setChapterBarMode(pendingMode)
    }
  }, [editorSections])

  const applyResolvedSections = useCallback((resolved: EditorSectionEntry[]) => {
    const placed = resolved
      .filter((entry) => entry.position !== null)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    const nextSections = placed.length > 0
      ? placed
      : [{ id: DEFAULT_EDITOR_SECTION_ID, name: null, position: 0, widthFraction: null, fixedWidthPx: null, lastActiveNoteId: null, noteSlotInitialized: false }]
    setEditorSections(nextSections)
    return nextSections
  }, [])

  // Sections the user has "pinned" by shrinking them via a divider drag:
  // id -> the pixel width they were pinned at. Fixed sections hold that width
  // while flexible ones absorb window resizes; growing a fixed section via a
  // divider drag makes it flexible again (removed from this map). The map is
  // kept even while a shrunken window forces fixed sections below their
  // pinned width (computeSlotWidthsPx handles that), so re-growing the
  // window restores the pins exactly. Hydrated from the sections table
  // during bootstrap and re-persisted whenever it changes (effect below).
  const [fixedWidthPxBySectionId, setFixedWidthPxForSections] = useState<ReadonlyMap<string, number>>(new Map())

  /**
   * Re-reads every pin from what the store just reported, keying it to
   * whichever section now occupies each slot.
   *
   * Pins are *slot* geometry (docs/user-workflow-design.md §1.4) but this map
   * is keyed by section id, because that's what the width algorithms and the
   * DOM work in. That mismatch is only ever visible when a section changes
   * slots -- a swap, or the reorder that follows one -- and the fix is to let
   * the store, which stores pins per slot and already reports each section
   * its slot's pin, be the one to say who is pinned now. The alternative,
   * hand-carrying pins from the outgoing section to the incoming one at every
   * such site, is exactly what used to be here, and missing it made the slot
   * silently flexible: it visibly resized the moment another section was
   * loaded into it.
   */
  const syncFixedWidthsFromEntries = useCallback((entries: EditorSectionEntry[]) => {
    setFixedWidthPxForSections((previous) => {
      const next = new Map<string, number>()
      for (const entry of entries) {
        if (entry.position === null) continue
        if (typeof entry.fixedWidthPx === 'number' && entry.fixedWidthPx > 0) {
          next.set(entry.id, entry.fixedWidthPx)
        }
      }
      const unchanged = next.size === previous.size
        && [...next].every(([id, pinnedPx]) => previous.get(id) === pinnedPx)
      return unchanged ? previous : next
    })
  }, [])
  // Blocks the persist effect from writing (and clobbering the stored pins
  // with the empty pre-bootstrap map) before hydration has happened.
  const fixedWidthsHydratedRef = useRef(false)

  // Section id -> the slot position it currently occupies. Geometry persists
  // per slot (docs/user-workflow-design.md §1.4), while the renderer's own
  // width bookkeeping is keyed by section id because that's what it renders
  // and measures by -- this is the translation between the two, kept in a ref
  // so the persist callbacks below don't take a new identity on every
  // sections change.
  const slotPositionBySectionIdRef = useRef<ReadonlyMap<string, number>>(new Map())
  useEffect(() => {
    slotPositionBySectionIdRef.current = new Map(
      editorSections
        .filter((entry) => entry.position !== null)
        .map((entry) => [entry.id, entry.position as number]),
    )
  }, [editorSections])

  useEffect(() => {
    if (!fixedWidthsHydratedRef.current) return
    const sectionsApi = window.thockdownSections
    if (!sectionsApi?.updateSlotFixedWidths) return
    // Explicit nulls for unpinned slots so clearing a pin (growing the pane
    // back via a divider drag) also clears it in the store. Parked sections
    // occupy no slot and so contribute no geometry at all.
    void sectionsApi.updateSlotFixedWidths(editorSections
      .filter((entry) => entry.position !== null)
      .map((entry) => ({
        position: entry.position as number,
        fixedWidthPx: fixedWidthPxBySectionId.get(entry.id) ?? null,
      }))).catch((error) => {
      console.error('Failed to persist slot fixed widths', error)
    })
  }, [fixedWidthPxBySectionId, editorSections])

  // After a structural change (create/close), any fixed section whose width
  // the recomputation moved keeps its fixed status at the new width.
  const syncFixedWidthsToComputed = useCallback((widths: SlotWidthPx[], removedIds: string[] = []) => {
    setFixedWidthPxForSections((previous) => {
      let changed = false
      const next = new Map(previous)
      for (const id of removedIds) {
        if (next.delete(id)) changed = true
      }
      for (const { id, widthPx } of widths) {
        const pinnedPx = next.get(id)
        if (pinnedPx !== undefined && Math.abs(pinnedPx - widthPx) > 0.5) {
          next.set(id, widthPx)
          changed = true
        }
      }
      return changed ? next : previous
    })
  }, [])

  const measureSlotWidthsPx = useCallback((): SlotWidthPx[] => (
    editorSections.map((entry) => {
      const el = sectionSlotElByIdRef.current.get(entry.id)
      return { id: entry.id, widthPx: el ? el.getBoundingClientRect().width : 0 }
    })
  ), [editorSections])

  // Translates the renderer's section-keyed width list into the slot-keyed
  // updates the store takes. Parked sections drop out: they occupy no slot,
  // so they contribute no geometry.
  const toSlotWidthUpdates = useCallback((widths: Array<{ id: string; widthFraction: number | null }>) => {
    const positionById = slotPositionBySectionIdRef.current
    return widths.flatMap(({ id, widthFraction }) => {
      const position = positionById.get(id)
      return position === undefined ? [] : [{ position, widthFraction }]
    })
  }, [])

  /** `sections` is what the store just reported, for which slot each section is in: a slot was opened or closed, and the renderer has yet to draw it. */
  const persistSlotWidthsPx = useCallback(async (sections: readonly EditorSectionEntry[], widthsPx: SlotWidthPx[]) => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return null
    const totalWidthPx = widthsPx.reduce((sum, entry) => sum + entry.widthPx, 0)
    const positionById = new Map(sections.map((entry) => [entry.id, entry.position]))
    const widths = widthsPx.flatMap((entry) => {
      const position = positionById.get(entry.id) ?? null
      if (position === null) return []
      return [{
        position,
        widthFraction: totalWidthPx > 0 ? entry.widthPx / totalWidthPx : null,
      }]
    })
    return sectionsApi.updateSlotWidths(widths)
  }, [])

  // Always creates a new section immediately to the right of the one the
  // "+" button was clicked on, per the handover doc's split-view design.
  // Sizing policy: halve the flexible section adjacent to the new slot
  // (source first, then the source's old right neighbor); when neither
  // adjacent section is flexible, fund the new slot in equal parts from all
  // flexible sections wherever they sit; only when nothing flexible can fund
  // it do fixed sections get raided (legacy proportional split, and their
  // pinned widths are updated to match). See slotWidths.ts.
  const handleCreateSlot = useCallback(async (afterPosition: number, sourceSectionId: string) => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return

    const currentWidthsPx = measureSlotWidthsPx()
    const { updatedWidths, newSlotWidthPx } = computeSlotWidthsForNewSlotFlexAware(
      currentWidthsPx,
      sourceSectionId,
      new Set(fixedWidthPxBySectionId.keys()),
      SLOT_MIN_WIDTH_PX,
      GRID_DIVIDER_PX,
    )
    syncFixedWidthsToComputed(updatedWidths)

    const updated = await sectionsApi.createSection(null, afterPosition)
    const createdEntry = updated.find((entry) => entry.position === afterPosition + 1)
    const widthsWithNew = createdEntry
      ? [...updatedWidths, { id: createdEntry.id, widthPx: newSlotWidthPx }]
      : updatedWidths

    // Overlay the computed fractions synchronously so the very first render
    // of the new slot already has its exact width -- waiting for the persist
    // round-trip would flash a frame where the new slot has no fraction at all.
    const totalWidthPx = widthsWithNew.reduce((sum, entry) => sum + entry.widthPx, 0)
    const fractionById = new Map(widthsWithNew.map((entry) => [
      entry.id,
      totalWidthPx > 0 ? entry.widthPx / totalWidthPx : null,
    ]))
    const nextSections = applyResolvedSections(updated.map((entry) => (
      fractionById.has(entry.id)
        ? { ...entry, widthFraction: fractionById.get(entry.id) ?? entry.widthFraction }
        : entry
    )))
    const created = nextSections.find((entry) => entry.position === afterPosition + 1)
    if (created) {
      markSectionActive(created.id)
    }

    const finalized = await persistSlotWidthsPx(updated, widthsWithNew)
    if (finalized) {
      applyResolvedSections(finalized)
    }
  }, [applyResolvedSections, fixedWidthPxBySectionId, markSectionActive, measureSlotWidthsPx, persistSlotWidthsPx, syncFixedWidthsToComputed])

  // Closes a section's slot -- deletes it outright if unnamed (the only
  // kind the "+" button creates today), parks it if named. Reassigns
  // activeSectionId to a sane neighbor if the closed section was active.
  // Sizing policy: the freed width goes to an adjacent flexible section
  // (left first, then right); if neither neighbor is flexible it's split
  // equally across all flexible sections; only when everything is fixed does
  // a fixed neighbor absorb it (and its pinned width is updated to match).
  // Persists a review-gutter-visibility change through persistMenuStateNow
  // (see its own doc comment -- this hand-rolled buildMenuStateSnapshot/
  // saveAppState call used to be the norm other toggles copied, which is
  // exactly how this bug spread). Takes both maps explicitly rather than
  // reading state directly, since every caller below already has the
  // just-computed next value for (at least) one of the two and the current
  // value of the other in scope.
  const persistReviewGutterVisibility = useCallback((
    nextLineNumbers: Record<string, boolean>,
    nextReviewFlags: Record<string, boolean>,
  ) => {
    persistMenuStateNow({
      reviewGutterVisibleBySection: nextLineNumbers,
      reviewFlagsVisibleBySection: nextReviewFlags,
    })
  }, [persistMenuStateNow])

  // Left click on the toggle button: both columns move together, driven by
  // the line-number column's CURRENT visibility -- not by independently
  // flipping each column's own state, which would incorrectly turn flags
  // back on if a prior right click had turned them off while line numbers
  // stayed on. "Off" -> both on; "on" -> both off.
  const handleToggleReviewGutter = useCallback((sectionId: string) => {
    setReviewGutterVisibleBySection((previousLineNumbers) => {
      const nextValue = !previousLineNumbers[sectionId]
      const nextLineNumbers = { ...previousLineNumbers, [sectionId]: nextValue }
      setReviewFlagsVisibleBySection((previousFlags) => {
        const nextFlags = { ...previousFlags, [sectionId]: nextValue }
        persistReviewGutterVisibility(nextLineNumbers, nextFlags)
        return nextFlags
      })
      return nextLineNumbers
    })
  }, [persistReviewGutterVisibility])

  // Right click on the toggle button: flips the review-flag column alone,
  // leaving line-number visibility untouched.
  const handleToggleReviewFlags = useCallback((sectionId: string) => {
    setReviewFlagsVisibleBySection((previousFlags) => {
      const nextFlags = { ...previousFlags, [sectionId]: !previousFlags[sectionId] }
      setReviewGutterVisibleBySection((previousLineNumbers) => {
        persistReviewGutterVisibility(previousLineNumbers, nextFlags)
        return previousLineNumbers
      })
      return nextFlags
    })
  }, [persistReviewGutterVisibility])

  // A slot's gutter toggles are a property of "this occupied slot," not of
  // any section identity that might outlive it (see
  // reviewGutterVisibleBySection's own doc comment) -- called from every
  // path that closes a slot, whether the section itself is deleted
  // (unnamed) or merely parked (named). Prunes both maps: the two columns
  // toggle independently, so a slot can have an entry in one but not the
  // other (e.g. review flags were right-clicked on before line numbers were
  // ever toggled).
  /**
   * Exchanges two sections' gutter toggles. Used when two occupied slots
   * trade occupants: the toggles belong to the slots, so each one's settings
   * have to move onto whichever section id now sits there -- pruning would
   * throw away toggles for two slots that both still exist.
   */
  const exchangeReviewGutterVisibility = useCallback((aSectionId: string, bSectionId: string) => {
    const swapKeys = <T,>(previous: Record<string, T>): Record<string, T> => {
      const hasA = aSectionId in previous
      const hasB = bSectionId in previous
      if (!hasA && !hasB) return previous
      const next = { ...previous }
      delete next[aSectionId]
      delete next[bSectionId]
      if (hasA) next[bSectionId] = previous[aSectionId]
      if (hasB) next[aSectionId] = previous[bSectionId]
      return next
    }
    setReviewGutterVisibleBySection((previousLineNumbers) => {
      const nextLineNumbers = swapKeys(previousLineNumbers)
      setReviewFlagsVisibleBySection((previousFlags) => {
        const nextFlags = swapKeys(previousFlags)
        if (nextLineNumbers !== previousLineNumbers || nextFlags !== previousFlags) {
          persistReviewGutterVisibility(nextLineNumbers, nextFlags)
        }
        return nextFlags
      })
      return nextLineNumbers
    })
  }, [persistReviewGutterVisibility])

  const pruneReviewGutterVisibility = useCallback((sectionId: string) => {
    setReviewGutterVisibleBySection((previousLineNumbers) => {
      const hasLineNumbers = sectionId in previousLineNumbers
      const nextLineNumbers = hasLineNumbers ? { ...previousLineNumbers } : previousLineNumbers
      if (hasLineNumbers) delete nextLineNumbers[sectionId]
      setReviewFlagsVisibleBySection((previousFlags) => {
        const hasFlags = sectionId in previousFlags
        const nextFlags = hasFlags ? { ...previousFlags } : previousFlags
        if (hasFlags) delete nextFlags[sectionId]
        if (hasLineNumbers || hasFlags) persistReviewGutterVisibility(nextLineNumbers, nextFlags)
        return nextFlags
      })
      return nextLineNumbers
    })
  }, [persistReviewGutterVisibility])

  const removeSlot = useCallback(async (sectionId: string, how: 'closeSlot' | 'removeSection') => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return

    // Closing parks the section's note (its editor content is about to be
    // unmounted) -- persist its cursor/scroll position now, same checkpoint
    // as beforeunload, so it survives being swapped back in later.
    void sectionRegistryRef.current.get(sectionId)?.persistActiveNoteEditModeStateNow()

    const currentWidthsPx = measureSlotWidthsPx()
    const updatedWidths = computeSlotWidthsForCloseFlexAware(
      currentWidthsPx,
      sectionId,
      new Set(fixedWidthPxBySectionId.keys()),
    )
    syncFixedWidthsToComputed(updatedWidths, [sectionId])

    const updated = await sectionsApi[how](sectionId)
    sectionRegistryRef.current.delete(sectionId)
    pruneReviewGutterVisibility(sectionId)

    // Same synchronous overlay as creation: the left neighbor inherits the
    // closed slot's width on the very first post-close render.
    const totalWidthPx = updatedWidths.reduce((sum, entry) => sum + entry.widthPx, 0)
    const fractionById = new Map(updatedWidths.map((entry) => [
      entry.id,
      totalWidthPx > 0 ? entry.widthPx / totalWidthPx : null,
    ]))
    const nextSections = applyResolvedSections(updated.map((entry) => (
      fractionById.has(entry.id)
        ? { ...entry, widthFraction: fractionById.get(entry.id) ?? entry.widthFraction }
        : entry
    )))
    setActiveSectionId((previous) => (previous === sectionId ? nextSections[0].id : previous))

    const finalized = await persistSlotWidthsPx(updated, updatedWidths)
    if (finalized) {
      applyResolvedSections(finalized)
    }
  }, [applyResolvedSections, fixedWidthPxBySectionId, measureSlotWidthsPx, persistSlotWidthsPx, pruneReviewGutterVisibility, syncFixedWidthsToComputed])
  const handleCloseSlot = useCallback((sectionId: string) => removeSlot(sectionId, 'closeSlot'), [removeSlot])

  const handleCloseSlotLeft = useCallback(async (promotedSectionId: string, leftSectionId: string) => {
    setActiveSectionId(promotedSectionId)
    await handleCloseSlot(leftSectionId)
  }, [handleCloseSlot])

  const handleRenameSection = useCallback(async (sectionId: string, name: string | null) => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return
    const updated = await sectionsApi.renameSection(sectionId, name)
    applyResolvedSections(updated)
  }, [applyResolvedSections])

  // Permanently deletes a named section -- its row and any pinned tabs --
  // triggered by the section picker's right-click-then-left-click confirm
  // gesture. Unlike closeSlot (which only parks a named section so it can be
  // swapped back in later), this actually removes it for good. A section
  // shown in a slot right now closes that slot; for a parked one, the usual
  // case, the widths stay as they are.
  const handleDeleteSection = useCallback((sectionId: string) => removeSlot(sectionId, 'removeSection'), [removeSlot])

  // Fetched fresh each time the identity tab's right-click menu opens,
  // rather than kept as ongoing state -- named-but-parked sections (not in
  // editorSections, which only holds placed ones) only matter at the
  // moment the menu is actually open.
  const handleFetchSwapCandidates = useCallback(async (sectionId: string) => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return []
    const all = await sectionsApi.listSections()
    return all
      .filter((entry): entry is EditorSectionEntry & { name: string } => entry.name !== null && entry.id !== sectionId)
      .map((entry) => ({ id: entry.id, name: entry.name }))
  }, [])

  // Sizing policy for swap: dimensions belong to the *slot*, not whichever
  // section happens to be showing in it. Swapping never creates or removes
  // a slot -- it only ever changes what's on screen -- so no width
  // recalculation happens here at all, just reassigning each slot's
  // existing widthFraction to whatever now occupies it.
  const handleSwapSection = useCallback(async (outgoingSectionId: string, incomingSectionId: string) => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return

    const incomingEntryBefore = editorSections.find((entry) => entry.id === incomingSectionId)
    const outgoingEntryBefore = editorSections.find((entry) => entry.id === outgoingSectionId)
    const incomingPreviousPosition = incomingEntryBefore?.position ?? null

    // outgoingSectionId's editor is about to unload its note -- persist its
    // cursor/scroll position first, same checkpoint as handleCloseSlot.
    void sectionRegistryRef.current.get(outgoingSectionId)?.persistActiveNoteEditModeStateNow()

    // Both sections are on screen: this is a real, two-way exchange. They
    // trade slots, so nothing is closed, parked, deleted, or backfilled with
    // a blank -- the section that was displaced goes where the incoming one
    // came from, instead of the user losing it and finding an empty pane
    // there. Expressed as a plain reorder, which moves sections between slots
    // and leaves both slots' geometry exactly where it is (§1.4).
    if (incomingPreviousPosition !== null && incomingPreviousPosition !== outgoingEntryBefore?.position) {
      void sectionRegistryRef.current.get(incomingSectionId)?.persistActiveNoteEditModeStateNow()

      const visibleOrderedIds = editorSections
        .filter((entry) => entry.position !== null)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((entry) => entry.id)
      const exchangedOrder = visibleOrderedIds.map((id) => {
        if (id === outgoingSectionId) return incomingSectionId
        if (id === incomingSectionId) return outgoingSectionId
        return id
      })
      const exchanged = await sectionsApi.reorderSections(exchangedOrder)

      // Gutter toggles belong to the slots, so they trade places too.
      exchangeReviewGutterVisibility(outgoingSectionId, incomingSectionId)
      // Both panes were already showing their tab bars; keep them that way
      // rather than letting either remount back to 'tags'.
      pendingChapterBarModeBySectionIdRef.current.set(incomingSectionId, 'tabs')
      pendingChapterBarModeBySectionIdRef.current.set(outgoingSectionId, 'tabs')

      applyResolvedSections(exchanged)
      syncFixedWidthsFromEntries(exchanged)
      setActiveSectionId((previous) => (previous === outgoingSectionId ? incomingSectionId : previous))
      return
    }

    // Otherwise the incoming section is parked (occupying no slot), so there
    // is nothing to trade with: the outgoing section is closed exactly as
    // closeSlot would, and the incoming one takes over its slot.
    let updated = await sectionsApi.swapIntoSlot(outgoingSectionId, incomingSectionId)
    sectionRegistryRef.current.delete(outgoingSectionId)
    // outgoingSectionId's slot is closed the same way handleCloseSlot's
    // is (see swapIntoSlot's own doc comment) -- same prune. incomingSectionId
    // is a fresh occupant of a slot it wasn't showing in before, so it
    // correctly has no entry yet either (default off, per spec).
    pruneReviewGutterVisibility(outgoingSectionId)

    // No width bookkeeping here: geometry lives on the slots, which this
    // leaves untouched, so the destination pane keeps its exact shape while
    // its occupant changes. (This used to be ~30 lines hand-copying
    // widthFraction and pins from section to section -- the cost of storing a
    // slot's geometry on whatever happened to be sitting in it.)
    //
    // Renumber defensively: positions should already be contiguous on this
    // path, since a parked section leaves no gap behind, but re-deriving the
    // visible order costs nothing and keeps one guarantee in one place.
    const visibleOrderedIds = updated
      .filter((entry) => entry.position !== null)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((entry) => entry.id)
    updated = await sectionsApi.reorderSections(visibleOrderedIds)

    const incomingEntry = updated.find((entry) => entry.id === incomingSectionId)
    if (incomingEntry?.lastActiveNoteId && notesRef.current.some((note) => note.id === incomingEntry.lastActiveNoteId)) {
      initialNoteIdBySectionIdRef.current.set(incomingSectionId, incomingEntry.lastActiveNoteId)
    }
    // Swapping is only reachable via the tab-bar-mode section picker, so the
    // incoming section should keep showing the tab bar too, rather than its
    // own fresh EditorSection instance defaulting back to 'tags'.
    pendingChapterBarModeBySectionIdRef.current.set(incomingSectionId, 'tabs')
    applyResolvedSections(updated)
    // Sections just changed slots, so re-key the pins off what the store
    // reports rather than leaving them on the sections that moved away.
    syncFixedWidthsFromEntries(updated)
    setActiveSectionId((previous) => (previous === outgoingSectionId ? incomingSectionId : previous))
  }, [applyResolvedSections, editorSections, exchangeReviewGutterVisibility, pruneReviewGutterVisibility, syncFixedWidthsFromEntries])

  useEffect(() => {
    handleSwapSectionRef.current = handleSwapSection
  }, [handleSwapSection])

  // "Clear this section" from the section picker's leading pill. This must
  // NOT touch the section's own data (name, pinned tabs, last-active note) --
  // those belong to the section, not the slot, and clearing is meant to be
  // reversible via the picker later. So instead of resetting the section's
  // content, this closes its slot exactly like handleCloseSlot (parks it
  // if named, deletes it if unnamed) and immediately backfills the vacated
  // slot with a brand-new blank section, inheriting the outgoing section's
  // widthFraction/pin so the slot's size never visibly changes -- same
  // backfill trick handleSwapSection uses for a slot an incoming section
  // vacates, just applied to the outgoing slot instead of skipping resize
  // entirely like a normal close does.
  const handleClearSection = useCallback(async (sectionId: string) => {
    const sectionsApi = window.thockdownSections
    if (!sectionsApi) return

    const outgoingEntryBefore = editorSections.find((entry) => entry.id === sectionId)
    const outgoingPosition = outgoingEntryBefore?.position ?? null
    const outgoingWidthFraction = outgoingEntryBefore?.widthFraction ?? null
    const outgoingFixedWidthPx = outgoingEntryBefore?.fixedWidthPx ?? null

    // Same checkpoint as handleCloseSlot: this slot's editor is unloading
    // its note before the fresh blank section backfills it.
    void sectionRegistryRef.current.get(sectionId)?.persistActiveNoteEditModeStateNow()

    await sectionsApi.closeSlot(sectionId)
    sectionRegistryRef.current.delete(sectionId)
    pruneReviewGutterVisibility(sectionId)

    let updated = await sectionsApi.createSection(null, (outgoingPosition ?? 1) - 1)
    const created = updated.find((entry) => entry.position === outgoingPosition)

    // Unlike a swap (where the slot survives untouched and geometry needs no
    // help), clearing genuinely closes the slot and reopens one at the same
    // position, so the fresh slot starts width-less. Restoring the captured
    // fraction onto that position is what keeps the pane from visibly
    // resizing -- a slot-to-slot handoff at one position, not a width copied
    // between sections.
    if (created && outgoingPosition !== null) {
      updated = await sectionsApi.updateSlotWidths([
        { position: outgoingPosition, widthFraction: outgoingWidthFraction },
      ])
      if (outgoingFixedWidthPx !== null) {
        updated = await sectionsApi.updateSlotFixedWidths([
          { position: outgoingPosition, fixedWidthPx: outgoingFixedWidthPx },
        ])
      }
    }

    // Clearing is only reachable via the tab-bar-mode section picker, so the
    // backfilled section should keep showing the tab bar too, rather than
    // its own fresh EditorSection instance defaulting back to 'tags'.
    if (created) {
      pendingChapterBarModeBySectionIdRef.current.set(created.id, 'tabs')
    }

    // Reached from an undocked note, the picker's create button means "make a
    // section for THIS note": the fresh section this just produced is where it
    // goes, so pin it there and open it, rather than leaving the reader in an
    // empty new section with their note nowhere.
    if (created && undockedNote?.sectionId === sectionId) {
      const undockedNoteId = undockedNote.noteId
      await window.thockdownTabs?.addTab(created.id, undockedNoteId).catch((error) => {
        console.error('Failed to pin an undocked note into its new section', error)
      })
      await window.thockdownSections?.setActiveNote(created.id, undockedNoteId).catch(() => undefined)
      initialNoteIdBySectionIdRef.current.set(created.id, undockedNoteId)
      setSlotOverlay(null)
    }

    applyResolvedSections(updated)
    // A brand-new section now occupies the slot; take its pin from the store.
    syncFixedWidthsFromEntries(updated)
    if (created) {
      setActiveSectionId((previous) => (previous === sectionId ? created.id : previous))
    }
  }, [applyResolvedSections, editorSections, pruneReviewGutterVisibility, syncFixedWidthsFromEntries, undockedNote])

  const sectionSlotElByIdRef = useRef<Map<string, HTMLDivElement>>(new Map())

  // Deterministic slot sizing: each slot's exact pixel width is derived from
  // the row's width (see computeSlotWidthsPx), rather than letting flex-grow
  // weights improvise. This is what makes window shrinks reflow sections
  // (down to their minimum, never clipping) and makes create/close/drag
  // arithmetic land exactly as computed.
  //
  // The row width is DERIVED (editorSectionsRowWidthPx: the grid's explicit
  // pixel columns, computed from state), never measured off the row. It used
  // to be read back by a ResizeObserver, but the grid template that sizes the
  // row is our own output, recomputed in the same render as the sidebar's
  // visibility -- so the measurement always arrived a render late, and
  // toggling the sidebar painted one frame of slots at their old widths in
  // the row's new position. Derived, the grid and the slots change together.
  // In immersive mode the active slot is the only one laid out: it takes the
  // whole row, and the others stay mounted but hidden (is-immersive-hidden),
  // so their editors, scroll positions and widths come back exactly as left.
  const slotLayoutSections = useMemo(
    () => (isImmersiveMode ? editorSections.filter((entry) => entry.id === activeSectionId) : editorSections),
    [isImmersiveMode, editorSections, activeSectionId],
  )
  const sectionSlotWidthsPx = useMemo(() => computeSlotWidthsPx(
    slotLayoutSections.map((entry) => ({
      id: entry.id,
      widthFraction: entry.widthFraction,
      fixedWidthPx: fixedWidthPxBySectionId.get(entry.id) ?? null,
    })),
    editorSectionsRowWidthPx,
    GRID_DIVIDER_PX,
    SLOT_MIN_WIDTH_PX,
  ), [slotLayoutSections, editorSectionsRowWidthPx, fixedWidthPxBySectionId])

  // Drag-resizes exactly the two sections on either side of the divider that
  // was grabbed. Slots render with an exact pixel flex-basis (grow/shrink 0,
  // derived from computeSlotWidthsPx), so during a drag only the two dragged
  // neighbors' bases need direct DOM writes as the mouse moves -- the same
  // style properties React itself renders, so no React/DOM style desync can
  // survive the drag. Not routed through React state per mousemove (kept as
  // direct DOM writes) so dragging stays smooth; on release the final widths
  // are committed to React state synchronously (so the very next render
  // reproduces them exactly) and persisted as fractions. Releasing also
  // updates the fixed/flexible model: the shrunken side pins at its dragged
  // width, the grown side (re)joins the flexible pool.
  const handleDividerPointerDown = useCallback((leftSectionId: string, rightSectionId: string) => (
    event: PointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0) return
    const leftEl = sectionSlotElByIdRef.current.get(leftSectionId)
    const rightEl = sectionSlotElByIdRef.current.get(rightSectionId)
    if (!leftEl || !rightEl) return

    const pinnedWidthsPx = editorSections.map((entry) => {
      const el = sectionSlotElByIdRef.current.get(entry.id)
      return { entry, el, widthPx: el ? el.getBoundingClientRect().width : 0 }
    })
    pinnedWidthsPx.forEach(({ el, widthPx }) => {
      if (el) {
        el.style.flexGrow = '0'
        el.style.flexShrink = '0'
        el.style.flexBasis = `${widthPx}px`
      }
    })

    const startLeftWidthPx = leftEl.getBoundingClientRect().width
    const startRightWidthPx = rightEl.getBoundingClientRect().width
    const combinedWidthPx = startLeftWidthPx + startRightWidthPx
    const startClientX = event.clientX
    // A finger resizes once it has held the divider (pointerDrag.ts's
    // armTouchPickup, the rule every finger drag shares); before that its
    // travel is nobody's.
    const touchPickup = event.pointerType === 'touch' ? armTouchPickup() : null

    const handleMouseMove = (moveEvent: globalThis.PointerEvent) => {
      if (touchPickup && !touchPickup.isPickedUp()) return
      const deltaX = moveEvent.clientX - startClientX
      const nextLeftWidthPx = clamp(startLeftWidthPx + deltaX, SLOT_MIN_WIDTH_PX, combinedWidthPx - SLOT_MIN_WIDTH_PX)
      const nextRightWidthPx = combinedWidthPx - nextLeftWidthPx
      leftEl.style.flexBasis = `${nextLeftWidthPx}px`
      rightEl.style.flexBasis = `${nextRightWidthPx}px`
    }

    const handleMouseUp = () => {
      touchPickup?.release()
      window.removeEventListener('pointermove', handleMouseMove)
      window.removeEventListener('pointerup', handleMouseUp)
      window.removeEventListener('pointercancel', handleMouseUp)

      const finalWidthsPx = pinnedWidthsPx.map(({ entry, el }) => ({
        id: entry.id,
        widthPx: el ? el.getBoundingClientRect().width : 0,
      }))
      const totalWidthPx = finalWidthsPx.reduce((sum, { widthPx }) => sum + widthPx, 0) || 1
      const widths = finalWidthsPx.map(({ id, widthPx }) => ({
        id,
        widthFraction: widthPx / totalWidthPx,
      }))

      // The drag transfers width between exactly two sections: the one the
      // user shrank becomes "fixed" at its new width (window resizes leave it
      // alone), the one that grew becomes flexible again. An unchanged drag
      // (released where it started) alters neither.
      const finalWidthById = new Map(finalWidthsPx.map(({ id, widthPx }) => [id, widthPx]))
      setFixedWidthPxForSections((previous) => {
        const next = new Map(previous)
        const classify = (id: string, startPx: number) => {
          const finalPx = finalWidthById.get(id)
          if (finalPx === undefined) return
          if (finalPx < startPx - 0.5) {
            next.set(id, finalPx)
          } else if (finalPx > startPx + 0.5) {
            next.delete(id)
          }
        }
        classify(leftSectionId, startLeftWidthPx)
        classify(rightSectionId, startRightWidthPx)
        return next
      })

      // Commit the dragged fractions to state immediately: any re-render
      // between mouseup and the async persist resolving must reproduce the
      // dragged widths, not snap back to the pre-drag fractions.
      const fractionById = new Map(widths.map(({ id, widthFraction }) => [id, widthFraction]))
      setEditorSections((previous) => previous.map((entry) => (
        fractionById.has(entry.id)
          ? { ...entry, widthFraction: fractionById.get(entry.id) ?? entry.widthFraction }
          : entry
      )))

      void window.thockdownSections?.updateSlotWidths(toSlotWidthUpdates(widths)).then((updated) => {
        applyResolvedSections(updated)
      })
    }

    window.addEventListener('pointermove', handleMouseMove)
    window.addEventListener('pointerup', handleMouseUp)
    window.addEventListener('pointercancel', handleMouseUp)
  }, [applyResolvedSections, editorSections, toSlotWidthUpdates])

  // Right-click a divider to instantly equalize its two flanking sections'
  // widths, rather than dragging to eyeball it. Shares its commit shape with
  // handleDividerPointerDown's release (final width -> widthFraction, then
  // classify each side fixed/flexible by comparing against its start width)
  // so an equalizing click behaves exactly like a drag dropped dead center.
  const handleDividerContextMenu = useCallback((leftSectionId: string, rightSectionId: string) => (
    event: MouseEvent<HTMLDivElement>,
  ) => {
    event.preventDefault()

    const widthsPx = editorSections.map((entry) => {
      const el = sectionSlotElByIdRef.current.get(entry.id)
      return { id: entry.id, widthPx: el ? el.getBoundingClientRect().width : 0 }
    })
    const startLeftWidthPx = widthsPx.find((entry) => entry.id === leftSectionId)?.widthPx ?? 0
    const startRightWidthPx = widthsPx.find((entry) => entry.id === rightSectionId)?.widthPx ?? 0
    const combinedWidthPx = startLeftWidthPx + startRightWidthPx
    if (combinedWidthPx <= 0) return

    const nextLeftWidthPx = clamp(combinedWidthPx / 2, SLOT_MIN_WIDTH_PX, combinedWidthPx - SLOT_MIN_WIDTH_PX)
    const nextRightWidthPx = combinedWidthPx - nextLeftWidthPx

    const finalWidthsPx = widthsPx.map((entry) => {
      if (entry.id === leftSectionId) return { id: entry.id, widthPx: nextLeftWidthPx }
      if (entry.id === rightSectionId) return { id: entry.id, widthPx: nextRightWidthPx }
      return entry
    })
    const totalWidthPx = finalWidthsPx.reduce((sum, { widthPx }) => sum + widthPx, 0) || 1
    const widths = finalWidthsPx.map(({ id, widthPx }) => ({ id, widthFraction: widthPx / totalWidthPx }))

    const finalWidthById = new Map(finalWidthsPx.map(({ id, widthPx }) => [id, widthPx]))
    setFixedWidthPxForSections((previous) => {
      const next = new Map(previous)
      const classify = (id: string, startPx: number) => {
        const finalPx = finalWidthById.get(id)
        if (finalPx === undefined) return
        if (finalPx < startPx - 0.5) {
          next.set(id, finalPx)
        } else if (finalPx > startPx + 0.5) {
          next.delete(id)
        }
      }
      classify(leftSectionId, startLeftWidthPx)
      classify(rightSectionId, startRightWidthPx)
      return next
    })

    // Only the two flanking sections' fractions actually change value here
    // (redistributing between just them, off an unchanged total) -- touching
    // just their entries, not the rest, keeps every other section's object
    // reference stable so it doesn't re-render along with them.
    const leftWidthFraction = nextLeftWidthPx / totalWidthPx
    const rightWidthFraction = nextRightWidthPx / totalWidthPx
    setEditorSections((previous) => previous.map((entry) => {
      if (entry.id === leftSectionId) return { ...entry, widthFraction: leftWidthFraction }
      if (entry.id === rightSectionId) return { ...entry, widthFraction: rightWidthFraction }
      return entry
    }))

    void window.thockdownSections?.updateSlotWidths(toSlotWidthUpdates(widths)).then((updated) => {
      applyResolvedSections(updated)
    })
  }, [applyResolvedSections, editorSections, toSlotWidthUpdates])

  useEffect(() => {
    // Belt-and-suspenders fallback for contexts where the eager prime in
    // TypingSoundManager.setTypingSoundEnabled couldn't run (resume()
    // rejected) -- resume the AudioContext on the earliest real user gesture
    // (window focus, first pointer press) rather than waiting for the first
    // keystroke. primeAudioContext() no-ops while key sounds are off and once
    // the context is already running, so this is safe to fire alongside it.
    const primeAudio = () => {
      typingSoundManager.primeAudioContext()
    }
    window.addEventListener('pointerdown', primeAudio, { once: true })
    window.addEventListener('focus', primeAudio, { once: true })
    return () => {
      window.removeEventListener('pointerdown', primeAudio)
      window.removeEventListener('focus', primeAudio)
    }
  }, [])

  // The keystroke sound engine reads every setting at the press, so pushing
  // them all on any change costs a few assignments (the reverb setters return
  // early when their value did not move).
  useEffect(() => {
    for (const id of KEYSTROKE_CHANNEL_IDS) typingSoundManager.setChannel(id, keystrokeSound.channels[id])
    typingSoundManager.setVolume(volumeGain(keystrokeSound.volume))
    typingSoundManager.setTypingSoundVariance(keystrokeSound.variance)
    typingSoundManager.setTypingSoundPitch(keystrokeSound.pitch)
    typingSoundManager.setReverbStrength(keystrokeSound.reverb)
    typingSoundManager.setReverbSpace(keystrokeSound.room)
    typingSoundManager.setSpatialAmount(keystrokeSound.spatial)
  }, [keystrokeSound])

  // Sounding keys needs the keystroke-sounds feature (shared/features.ts) and
  // something to hear. Off either way, the manager suspends its AudioContext;
  // it loads and primes it the first time it is on.
  const keySoundsAudible = features.keySounds && keystrokeSound.volume > 0
    && KEYSTROKE_CHANNEL_IDS.some((id) => keystrokeSound.channels[id].on && keystrokeSound.channels[id].volume > 0)
  useEffect(() => {
    typingSoundManager.setTypingSoundEnabled(keySoundsAudible)
  }, [keySoundsAudible])

  // The music's room foliage, stereo width and EQ curve: Options > Music.
  // Volume, reverb and room size are written by the music bar (AudioControls),
  // which applies its mute and bypass flags to them.
  // SOUNDSTAGES (shared/soundstages.ts): the live settings ARE the stage;
  // which stage is active is derived from them, never stored.
  const liveSoundstage = useMemo<SoundstageSettings>(() => ({
    eq: musicEqCurve,
    width: musicStereoWidth,
    reverb: musicReverbAmount,
    size: musicReverbRoom,
    room: musicReverbFoliage,
  }), [musicEqCurve, musicStereoWidth, musicReverbAmount, musicReverbRoom, musicReverbFoliage])
  // What the music PLAYS through: the live stage, or while a schedule entry
  // is heard, that entry's stage by id in its current settings (Neutral when
  // it was deleted), as the phone does (docs/soundkeeper-session.md). The
  // live settings stay as they were and are back when the run ends.
  const entryStages = useMemo(() => new Map(presetsOf(SOUNDSTAGE_KIND, soundstagePreferences)
    .map(preset => [preset.id, preset.settings])), [soundstagePreferences])
  const stageForEntry = (entry: ScheduleEntry) => entryStages.get(entry.stageId) ?? NEUTRAL_SOUNDSTAGE
  useSchedulePreview(audition, audition ? stageForEntry(audition) : NEUTRAL_SOUNDSTAGE, musicPlayMode)
  const playedSoundstage = runEntry ? stageForEntry(runEntry) : liveSoundstage
  // A change of ENTRY brings its stage in over the LONG crossfade (a time
  // constant of a quarter of it reaches ~98% by its end); an edit glides short.
  const stageGlideRef = useRef<{ id: string | null; glideSec: number | undefined }>({ id: null, glideSec: undefined })
  if (stageGlideRef.current.id !== (runEntry?.id ?? null)) {
    stageGlideRef.current = { id: runEntry?.id ?? null, glideSec: runEntry !== null ? FADE_LONG_SEC / 4 : undefined }
  }
  useEffect(() => {
    musicPlayerService.setConfig({ reverbFoliage: playedSoundstage.room, stereoWidth: playedSoundstage.width }, stageGlideRef.current.glideSec)
  }, [playedSoundstage.room, playedSoundstage.width])
  useEffect(() => {
    musicPlayerService.setEqCurve(playedSoundstage.eq, stageGlideRef.current.glideSec)
  }, [playedSoundstage.eq])
  useEffect(() => { stageGlideRef.current.glideSec = undefined }, [playedSoundstage])
  // The live settings ARE the active stage's settings: an EDIT of them is
  // written into the active stage (`editActivePreset`). SELECTING a stage is
  // not an edit: its settings arrive over several state updates, none of
  // them an edit, until the live settings equal it, and it is told apart by
  // what it set out to play (`soundstageSelectionRef`, written by
  // applySoundstage). The first run after the app state is restored is the
  // restore: the active stage is the truth, so live settings that disagree
  // with it are set to it.
  const liveSoundstageRef = useRef(liveSoundstage)
  liveSoundstageRef.current = liveSoundstage
  const soundstagePreferencesRef = useRef(soundstagePreferences)
  soundstagePreferencesRef.current = soundstagePreferences
  const soundstageSelectionRef = useRef<SoundstageSettings | null>(null)
  const soundstageRestoredRef = useRef(false)
  /** Play a stage's settings, all at once. Reverb and size go through the music bar's own rule (a bypassed reverb turns back on). */
  const applySoundstage = useCallback((settings: SoundstageSettings) => {
    soundstageSelectionRef.current = sameSoundstage(settings, liveSoundstageRef.current) ? null : settings
    setMusicEqCurve(settings.eq.map((point) => ({ ...point })))
    setMusicStereoWidth(settings.width)
    setMusicReverbFoliage(settings.room)
    readNowPlaying().setLevel('reverb', settings.reverb)
    readNowPlaying().setLevel('room', settings.size)
  }, [])
  useEffect(() => {
    if (!persistenceReady) return
    if (!soundstageRestoredRef.current) {
      soundstageRestoredRef.current = true
      const restored = activeSoundstage(soundstagePreferencesRef.current).settings
      if (!sameSoundstage(restored, liveSoundstage)) applySoundstage(restored)
      return
    }
    const selection = soundstageSelectionRef.current
    if (selection) {
      if (sameSoundstage(selection, liveSoundstage)) soundstageSelectionRef.current = null
      return
    }
    setSoundstagePreferences((previous) => (
      sameSoundstage(activeSoundstage(previous).settings, liveSoundstage)
        ? previous
        : { ...previous, ...editActivePreset(SOUNDSTAGE_KIND, previous, liveSoundstage) }
    ))
  }, [liveSoundstage, persistenceReady, applySoundstage])
  /**
   * Every change to the soundstage list goes through here: the list changes,
   * and when the active stage or its settings changed, they are played.
   */
  const changeSoundstages = useCallback((next: SoundstagePreferences) => {
    const following = withActiveSoundstage(next, next)
    soundstagePreferencesRef.current = following
    setSoundstagePreferences(following)
    const settings = activeSoundstage(following).settings
    if (!sameSoundstage(settings, liveSoundstageRef.current)) applySoundstage(settings)
  }, [applySoundstage])
  const changeSoundstageList = useCallback((list: PresetList<SoundstageSettings>) => {
    changeSoundstages({ ...soundstagePreferencesRef.current, ...list })
  }, [changeSoundstages])
  // Keystroke sounds: an edit (a slider or a channel in Options) is written
  // into the active preset, whose settings are the live ones.
  const editKeystrokeSound = useCallback((patch: Partial<KeystrokeSoundSettings>) => {
    setKeystrokeSoundPreferences((previous) => editActivePreset(KEYSTROKE_SOUND_KIND, previous, { ...activePreset(KEYSTROKE_SOUND_KIND, previous).settings, ...patch }))
  }, [])
  // The visualizer's solid and the music bar's stage row reach the stages
  // through these controls, whose stepping rule the phone shares
  // (soundstageControls.ts).
  useEffect(() => {
    publishSoundstageControls(soundstageControlsFor(soundstagePreferences, (update) => changeSoundstages(update(soundstagePreferencesRef.current))))
  }, [soundstagePreferences, changeSoundstages])

  // The dashboard dock's soundstage grid (Dashboard.tsx): the factory
  // soundstages. Picking one keeps the grid, so they can be compared.
  const dashboardStageChoices = useMemo((): DockChoice[] => presetsOf(SOUNDSTAGE_KIND, soundstagePreferences)
    .filter((stage) => isFactorySoundstageId(stage.id))
    .map((stage) => ({
      id: stage.id,
      label: stage.name,
      active: soundstagePreferences.activeId === stage.id,
      face: <PresetMark preset={stage} />,
      onPick: () => changeSoundstages({ ...soundstagePreferencesRef.current, ...selectPreset(SOUNDSTAGE_KIND, soundstagePreferencesRef.current, stage.id) }),
    })), [soundstagePreferences, changeSoundstages])

  // The dashboard dock's PLAY PRESETS (desktopPlayPresets.ts): six slots in
  // the app state, matched against the listener's own settings (never a
  // scheduled run's, which owns the sound without changing them).
  const currentPlayPresetSettings = useCallback((): PlayPresetSettings => snapshotOf({
    activeSetIds: musicActiveSlots,
    filter: musicPoolFilter,
    tagFilters: musicPoolTags,
    libraryChoice: musicLibraryChoice,
    playMode: musicPlayMode,
    stage: soundstagePreferences.activeId,
    scene: soundscapePreferences.activePresetId,
    musicVolume,
    soundscapeVolume: soundscapePreferences.masterVolume,
    musicOn: musicChannel,
    sceneOn: soundscapeChannel,
  }), [musicActiveSlots, musicPoolFilter, musicPoolTags, musicLibraryChoice, musicPlayMode, soundstagePreferences.activeId, soundscapePreferences.activePresetId, musicVolume, soundscapePreferences.masterVolume, musicChannel, soundscapeChannel])
  const currentPlayPresetSettingsRef = useRef(currentPlayPresetSettings)
  currentPlayPresetSettingsRef.current = currentPlayPresetSettings
  const playPresetSlotsRef = useRef(playPresetSlots)
  playPresetSlotsRef.current = playPresetSlots
  const musicSetsRef = useRef(musicSets)
  musicSetsRef.current = musicSets
  /**
   * A preset recalled, as ONE CHANGE (SoundkeeperApplication.applyPreset on
   * the phone): every setting is set in this one synchronous handler, so
   * React renders them together and the pool is asked for once, with the
   * whole selection. The selection is set as a whole, as the phone's
   * CatalogDocument.select does, so no per-control rule (a set choice
   * clearing the tags) runs on the way. The soundstage goes through the
   * selection path, never as an edit of the active stage; the soundscape
   * through the dashboard's pick, which takes the one in force as no change.
   * A set, soundstage or soundscape that no longer exists is left out, and
   * the current one kept. Nothing starts: a paused mix stays paused.
   */
  const applyPlayPreset = useCallback((settings: PlayPresetSettings) => {
    const sets = new Set(musicSetsRef.current.map((set) => set.slot))
    const percent = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value / 100)) : fallback)
    // The music's channel through the player's own switch, which pauses the
    // music when it goes out (the App state alone would leave it playing);
    // switching it in starts nothing. It calls back synchronously, so it is
    // part of this batch.
    readNowPlaying().setMusicChannel(settings.musicOn !== false)
    setSoundscapeChannel(settings.sceneOn !== false)
    // What the preset leaves as it is keeps its identity, so nothing that
    // follows these values re-runs for a change that did not happen.
    const slots = (Array.isArray(settings.activeSetIds) ? settings.activeSetIds : []).filter((slot) => sets.has(slot))
    setMusicActiveSlots((current) => (current.length === slots.length && current.every((slot) => slots.includes(slot)) ? current : slots))
    const filter = sanitizePoolFilter(settings.filter)
    setMusicPoolFilter((current) => (samePoolFilter(current, filter) ? current : filter))
    const tags = sanitizePoolTags(settings.tagFilters ?? [])
    setMusicPoolTags((current) => (current.length === tags.length && current.every((tag, index) => tag.kind === tags[index]!.kind && tag.name === tags[index]!.name) ? current : tags))
    const choice = sanitizeLibraryChoice(settings.libraryChoice ?? null)
    setMusicLibraryChoice((current) => (sameLibraryChoice(current, choice) ? current : choice))
    setMusicPlayMode(sanitizePlayMode(settings.playMode))
    const stages = soundstagePreferencesRef.current
    if (presetsOf(SOUNDSTAGE_KIND, stages).some((stage) => stage.id === settings.stage)) {
      changeSoundstages({ ...stages, ...selectPreset(SOUNDSTAGE_KIND, stages, settings.stage) })
    }
    setSoundscapePreferences((current) => {
      const scene = soundscapePresets(current).find((preset) => preset.id === settings.scene)
      const picked = scene && scene.id !== current.activePresetId ? applySoundscapePreset(current, scene, current.enabled) : current
      return { ...picked, masterVolume: percent(settings.ambience, current.masterVolume) }
    })
    // A preset is heard as it was saved: recalling one unmutes the music, as setting its volume does.
    setMusicVolume((current) => percent(settings.music, current))
    setMusicMuted(false)
  }, [changeSoundstages, setMusicPlayMode])
  const applyPlayPresetRef = useRef(applyPlayPreset)
  applyPlayPresetRef.current = applyPlayPreset
  const dashboardPlayPresets = useMemo(() => desktopPlayPresets({
    readSlots: () => playPresetSlotsRef.current,
    writeSlots: (slots) => {
      playPresetSlotsRef.current = slots
      setPlayPresetSlots(slots)
    },
    current: () => currentPlayPresetSettingsRef.current(),
    apply: (settings) => applyPlayPresetRef.current(settings),
    newId: () => newPresetId('play-preset'),
  }), [])
  const dashboardPlayPresetRow = useMemo((): PlayPresetRow => ({
    port: dashboardPlayPresets,
    stages: presetsOf(SOUNDSTAGE_KIND, soundstagePreferences),
    soundscapes: soundscapePresets(soundscapePreferences),
  }), [dashboardPlayPresets, soundstagePreferences, soundscapePreferences])


  const handleExportPdf = useCallback(async (scope: ExportScope) => {
    const activeNoteId = getActiveSection()?.activeNoteId
    if (!activeNoteId || isExportingPdf) return
    setIsExportingPdf(true)

    try {
      const folderPath = exportFolder ?? await chooseExportFolder()
      if (!folderPath) return

      const exported = await buildExportMarkdown(scope)
      if (!exported) return
      const htmlContent = await buildExportHtmlContent(exported.text, exported.title)
      const result = await window.thockdownExport?.exportPdf(folderPath, `${exported.title}.pdf`, htmlContent)

      if (!result?.ok) {
        reportActionFailure('PDF not exported', result?.error)
      }
    } catch (error) {
      reportActionFailure('PDF not exported', error)
    } finally {
      setIsExportingPdf(false)
    }
  }, [getActiveSection, exportFolder, isExportingPdf, chooseExportFolder, buildExportMarkdown, buildExportHtmlContent])

  const handleExportMd = useCallback(async (scope: ExportScope) => {
    const activeNoteId = getActiveSection()?.activeNoteId
    if (!activeNoteId || isExportingMd) return
    setIsExportingMd(true)

    try {
      const folderPath = exportFolder ?? await chooseExportFolder()
      if (!folderPath) return

      const exported = await buildExportMarkdown(scope)
      if (!exported) return
      const result = await window.thockdownExport?.exportMarkdown(folderPath, `${exported.title}.md`, exported.text)

      if (!result?.ok) {
        reportActionFailure('Markdown not exported', result?.error)
      }
    } catch (error) {
      reportActionFailure('Markdown not exported', error)
    } finally {
      setIsExportingMd(false)
    }
  }, [getActiveSection, exportFolder, isExportingMd, chooseExportFolder, buildExportMarkdown])

  // Every change to anything the app state holds is saved a moment after it
  // settles, so the saved state is never more than that behind the screen
  // (a power cut, a killed process). `buildMenuStateSnapshot` is rebuilt
  // exactly when one of the values it reads changes, which is what makes it
  // the trigger.
  useEffect(() => {
    queueAppStateSave(activeSection?.activeNoteId ?? null)
  }, [activeSection?.activeNoteId, buildMenuStateSnapshot, queueAppStateSave])

  useEffect(() => {
    if (!persistenceReady) return

    const externalApi = window.thockdownExternalFiles
    if (!externalApi || !window.thockdownNotes) return

    let disposed = false

    const processPending = async () => {
      const pendingPaths = await externalApi.getPendingFilePaths()
      if (disposed) return
      for (const filePath of pendingPaths) {
        enqueueExternalFileImport(filePath)
      }
    }

    void processPending()

    const unsubscribe = externalApi.onOpenFile((filePath) => {
      if (disposed) return
      enqueueExternalFileImport(filePath)
    })

    return () => {
      disposed = true
      unsubscribe()
    }
  }, [enqueueExternalFileImport, persistenceReady])

  // Measures only -- see appShellMeasuredWidthPx for why the sidebar-dependent
  // clamp lives in render instead. The shell is rendered unconditionally, so
  // attaching once at mount is enough.
  useEffect(() => {
    const shellElement = appShellRef.current
    if (!shellElement) return

    setAppShellMeasuredWidthPx(Math.round(shellElement.clientWidth))

    // Committed with flushSync: a ResizeObserver delivers after layout and
    // BEFORE paint, but an ordinary update from it is rendered after that
    // paint, so every slot was laid out from the old width for one frame. A
    // page zoom change (double size) halves or doubles the width in CSS px
    // at once, and that frame showed the slots at half the row or spilling
    // past it. Committed here, the frame that has the new width paints the
    // slots sized to it. Same-width notifications set an equal value and
    // React bails out.
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const width = Math.round(entry.contentRect.width)
      flushSync(() => setAppShellMeasuredWidthPx(width))
    })

    observer.observe(shellElement)
    return () => observer.disconnect()
  }, [])

  const sortedNotes = useMemo(() => {
    return [...notes].sort((a, b) => b.updatedAtMs - a.updatedAtMs)
  }, [notes])

  const searchedNotes = useMemo(() => {
    // The User Guide's whole family (parent + auto-TOC + real chapters) is
    // excluded here, upstream of every sidebar view (Date/Category/Archive/
    // Trash/Find all derive from this), rather than at each of their own
    // filters individually -- unlike a chapterOnly note, this family should
    // never resurface under any circumstance (not even an active search or
    // Trash's own blanket chapter inclusion), since it's only ever reachable
    // through the dedicated help button. It still stays in the raw
    // `notes`/`notesRef` array the guide's own cross-links resolve against --
    // only filtered out of the menu-facing lists here.
    return sortedNotes
      .filter((note) => !HELP_GUIDE_NOTE_IDS.has(note.id))
      .filter((note) => matchesNoteSearchQuery(
        {
          title: note.title,
          fileName: note.fileName,
          tags: note.tags,
          contentText: readNoteContent(note.id),
        },
        searchQuery,
      ))
  }, [readNoteContent, searchQuery, sortedNotes])

  const isFindMode = sidebarMode === 'find'
  const isSongsSearchMode = sidebarMode === 'songs'
  // While an entry's icon is being picked (packages/interaction/iconPicker/iconPick.ts),
  // its view's filter field filters the icons, with a query of the picker's
  // own: the view's filter is left as it was and is simply back when the
  // picker closes.
  const iconPick = useSyncExternalStore(subscribeIconPick, readIconPick)
  const iconPickView = iconPick === null ? null : ICON_PICK_VIEW[iconPick.target.kind]
  const isIconPickMode = iconPickView !== null && iconPickView === sidebarMode
  // A dictionary opened from Options > Spell Checking is shown in the
  // Options view in place of the options (sidebar/dictionaryView.ts); leaving
  // Options closes it.
  const openDictionaryId = useSyncExternalStore(subscribeOpenDictionary, readOpenDictionary)
  const isDictionaryShown = sidebarMode === 'options' && openDictionaryId !== null
  useEffect(() => {
    if (sidebarMode !== 'options' && openDictionaryId !== null) closeDictionary()
  }, [sidebarMode, openDictionaryId])
  useEffect(() => { if (openDictionaryId === null) setDictionarySearchQuery('') }, [openDictionaryId])
  const isDictionarySearchMode = isDictionaryShown && !isIconPickMode
  const isOptionsSearchMode = sidebarMode === 'options' && !isIconPickMode && !isDictionaryShown
  const iconPickQuery = isIconPickMode && iconPick ? iconPick.query : ''
  // A pick belongs to its entry's view: leaving the view by any route ends
  // the pick, so an open pick always means the picker is on screen (Escape
  // relies on it).
  useEffect(() => {
    if (iconPickView !== null && iconPickView !== sidebarMode) closeIconPick()
  }, [sidebarMode, iconPickView])
  const isSoundscapesSearchMode = sidebarMode === 'soundscapes'
  // On the Dashboard the search field IS the pool filter (poolFilterDraft.ts): followed as typed, handed to playback when left.
  const isDashboardSearchMode = sidebarMode === 'dashboard'
  const shownPoolFilter = useSyncExternalStore(subscribePoolFilterDraft, readShownPoolFilter)
  const isReplaceMode = isFindMode && Boolean(activeSection?.isDocumentReplaceMode)
  // Which of the search bar's two fields holds the keyboard: their action
  // buttons (FieldActionButton) submit while it does and clear while it
  // does not.
  const [focusedSidebarField, setFocusedSidebarField] = useState<'search' | 'replace' | null>(null)
  // The find and replace terms live in the active slot and reach App a render
  // late; the two fields show their own drafts while typed in (useFieldDraft).
  const [findFieldValue, setFindFieldDraft] = useFieldDraft(activeSection?.documentFindQuery ?? '', isFindMode && focusedSidebarField === 'search')
  const [replaceFieldValue, setReplaceFieldDraft] = useFieldDraft(activeSection?.documentReplaceQuery ?? '', focusedSidebarField === 'replace')
  const sidebarSearchValue = isFindMode ? findFieldValue : isIconPickMode ? iconPickQuery : isDictionarySearchMode ? dictionarySearchQuery : isOptionsSearchMode ? optionsSearchQuery : isSongsSearchMode ? songsSearchQuery : isSoundscapesSearchMode ? soundscapesSearchQuery : isDashboardSearchMode ? shownPoolFilter.query : searchQuery

  /**
   * SUBMITTING a search-bar field, by the Enter key or by its action button:
   * the one definition, so the two cannot differ. Enter in the field the
   * panel is waiting on -- the find field in Find, the replace field in Find
   * & Replace -- marks the first hit, which is a card press on hit 1 and goes
   * the same way in both views. The field is then left NOW, in either view:
   * scheduling the editor's focus alone left the keyboard in the field
   * whenever that schedule declined (the reader view, a slot with no note).
   * Blurred, the focus reconciler hands the keyboard to the active slot's
   * surface; the editor's own schedule still follows for the edit view.
   */
  const submitSidebarField = useCallback((field: 'search' | 'replace') => {
    const section = getActiveSection()
    const input = field === 'replace' ? documentReplaceInputRef.current : sidebarSearchInputRef.current
    const firstHit = (field === 'search' && isFindMode && !isReplaceMode) || (field === 'replace' && isReplaceMode)
      ? section?.documentFindHits[0]
      : undefined
    if (firstHit) {
      section?.handleJumpToDocumentFindHit(firstHit)
      setFindPage(1)
    }
    // Enter APPLIES the song filter; the blur below then has no edit left to drop.
    if (field === 'search' && isDashboardSearchMode) applyPoolFilterDraft()
    if (input && document.activeElement === input) input.blur()
    section?.scheduleFocusEditorInEditMode()
  }, [getActiveSection, isDashboardSearchMode, isFindMode, isReplaceMode])

  /** CLEARING a search-bar field from its action button: the keyboard stays where it is. */
  const clearSidebarField = useCallback((field: 'search' | 'replace') => {
    const section = getActiveSection()
    if (field === 'replace') section?.setDocumentReplaceQuery('')
    else if (isFindMode) section?.setDocumentFindQuery('')
    else if (isIconPickMode) setIconPickQuery('')
    else if (isDictionarySearchMode) setDictionarySearchQuery('')
    else if (isOptionsSearchMode) setOptionsSearchQuery('')
    else if (isSongsSearchMode) setSongsSearchQuery('')
    else if (isSoundscapesSearchMode) setSoundscapesSearchQuery('')
    else if (isDashboardSearchMode) clearPoolFilter()
    else setSearchQuery('')
  }, [getActiveSection, isDashboardSearchMode, isDictionarySearchMode, isFindMode, isIconPickMode, isOptionsSearchMode, isSongsSearchMode, isSoundscapesSearchMode])

  // Ctrl+F / Ctrl+H ask for the find panel's keyboard before the panel they
  // asked for is necessarily on screen: the replace row appears only once the
  // active slot has reported its replace mode back, a render after the
  // keypress. The request is parked here and taken by the first commit that
  // shows the panel it names -- immediately, when that is already the case.
  // Ctrl+H focuses the replace field when the find field already holds a
  // search (what is left to type is the replacement), the find field otherwise.
  const pendingFindFocusRef = useRef<'find' | 'replace' | null>(null)
  const takePendingFindFocus = useCallback(() => {
    const pending = pendingFindFocusRef.current
    if (!pending || !isFindMode || isReplaceMode !== (pending === 'replace')) return
    const findInput = sidebarSearchInputRef.current
    if (!findInput) return
    pendingFindFocusRef.current = null
    const replaceInput = documentReplaceInputRef.current
    const focusTarget = pending === 'replace' && findInput.value && replaceInput ? replaceInput : findInput
    focusTarget.focus()
    focusTarget.select()
  }, [isFindMode, isReplaceMode])
  useLayoutEffect(takePendingFindFocus)
  const hasMonthFilter = selectedMonths.size > 0
  const hasYearFilter = selectedYears.size > 0
  const hasDateFilter = hasMonthFilter || hasYearFilter

  const matchesSelectedDateFilter = useCallback((timestampMs: number) => {
    const date = new Date(timestampMs)
    const noteMonth = date.getMonth() + 1
    const noteYear = date.getFullYear()
    const oldestYear = new Date().getFullYear() - 4

    const monthMatch = !hasMonthFilter || selectedMonths.has(noteMonth)

    let yearMatch = !hasYearFilter
    if (hasYearFilter) {
      if (selectedYears.has(noteYear)) {
        yearMatch = true
      } else if (selectedYears.has('older') && noteYear < oldestYear) {
        yearMatch = true
      }
    }

    return monthMatch && yearMatch
  }, [hasMonthFilter, hasYearFilter, selectedMonths, selectedYears])

  const filterNotesBySelectedDate = useCallback((source: NoteSummary[]) => {
    if (!hasDateFilter) {
      return source
    }

    return source.filter((note) => matchesSelectedDateFilter(note.updatedAtMs))
  }, [hasDateFilter, matchesSelectedDateFilter])

  const isSidebarSearchActive = isNoteSearchQueryActive(searchQuery)

  const notesById = notesByIdOf(notes)

  const dateEligibleNotes = useMemo(() => {
    return searchedNotes.filter((note) => {
      if (isDeletedNote(note)) return false
      if (isArchivedNote(note)) return false
      // An external note is listed in the External section alone.
      if (isExternalNote(note)) return false
      // Chapters only ever exist to be shown through their parent's chapter
      // bar -- excluded from 'date'. The one exception is an active search: a chapter whose own
      // content/title matched is surfaced like any other note (see
      // NoteListItem's chapterParentTitle, shown alongside -- not in place
      // of -- the chapter's own title). A deleted chapter is a second,
      // separate exception, handled entirely by trashEligibleNotes below
      // (deleted notes are already filtered out above this check, so this
      // branch never even sees one).
      if (isChapterOnlyNote(note) && !isSidebarSearchActive) return false
      return true
    })
  }, [isSidebarSearchActive, searchedNotes])

  const categoryEligibleNotes = useMemo(() => {
    // The category tree groups by tag, and a chapter has no tags of its own
    // (see isChapterOnlyNote's other callers) -- surfacing it here would
    // just dump it into an untagged bucket with the wrong title. Chapters
    // stay search-only, in the flat 'date' list.
    const categoryNotes = dateEligibleNotes.filter((note) => !isChapterOnlyNote(note))
    return filterNotesBySelectedDate(categoryNotes)
  }, [dateEligibleNotes, filterNotesBySelectedDate])

  // A non-self-archived parent's own archived chapters -- detached (see
  // detachChapter), so they carry no `chapters`-table row and would
  // otherwise be unreachable anywhere. Keyed by parentNoteId
  // (detachedChapterParentId), sorted alphabetically by title; this is the
  // Archive tree's fold-out contents, not restore-order, so exact DB
  // position doesn't matter here the way it does for the chapter bar's own
  // virtual merge (useNoteChapters.ts, which reads position from the real
  // IPC call instead). Built from searchedNotes, same as every other
  // view-eligible list, so an active search also filters which archived
  // chapters a fold-out shows.
  const archivedChaptersByParentId = useMemo(() => {
    const map = new Map<string, NoteSummary[]>()
    for (const note of searchedNotes) {
      if (!note.chapterOnly || !isArchivedNote(note) || !note.detachedChapterParentId) continue
      const bucket = map.get(note.detachedChapterParentId)
      if (bucket) {
        bucket.push(note)
      } else {
        map.set(note.detachedChapterParentId, [note])
      }
    }
    for (const bucket of map.values()) {
      bucket.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
    }
    return map
  }, [searchedNotes])

  const archiveEligibleNotes = useMemo(() => {
    // Unlike categoryEligibleNotes, this also includes a parent that isn't
    // itself archived but has at least one archived chapter -- its own
    // fold-out row in the Archive tree (see CategoryTreeView), toggled
    // open/closed rather than opened in the editor. A tagless chapter
    // itself still never lands here directly -- same "no sensible bucket"
    // reasoning as categoryEligibleNotes -- it only ever surfaces as a
    // fold-out child of its qualifying parent.
    const archiveNotes = searchedNotes.filter((note) => (
      (isArchivedNote(note) || archivedChaptersByParentId.has(note.id))
      && !isDeletedNote(note) && !isExternalNote(note) && !isChapterOnlyNote(note)
    ))
    return filterNotesBySelectedDate(archiveNotes)
  }, [filterNotesBySelectedDate, searchedNotes, archivedChaptersByParentId])

  const trashEligibleNotes = useMemo(() => {
    // Unlike every other menu view, a deleted chapter *does* show here --
    // a chapter can now carry its own 'archived'/'deleted' protected tag
    // (see ChapterBar.tsx's archive/delete split pill), and a deleted
    // chapter needs to be discoverable somewhere other than its parent's
    // chapter bar. Trash is a flat, ungrouped list (unlike archive/
    // category's tag-tree view, which has no sensible bucket for a
    // tagless chapter -- deliberately not extended the same way), so a
    // chapter row fits here naturally. See NoteListItem's chapterParentTitle
    // for how it's labeled to stay legible out of its normal context.
    return searchedNotes.filter((note) => isDeletedNote(note) && !isExternalNote(note))
  }, [searchedNotes])

  const dateFilteredNotes = useMemo(() => {
    return filterNotesBySelectedDate(dateEligibleNotes).sort(compareNewestFirst)
  }, [dateEligibleNotes, filterNotesBySelectedDate])

  // Every note opened from a file outside the app that is not in the trash,
  // newest first, under the same search and month/year filters as Date.
  const externalFilteredNotes = useMemo(() => {
    const externalNotes = searchedNotes.filter((note) => isExternalNote(note) && !isDeletedNote(note))
    return filterNotesBySelectedDate(externalNotes).sort(compareNewestFirst)
  }, [filterNotesBySelectedDate, searchedNotes])

  const trashFilteredNotes = useMemo(() => {
    return trashEligibleNotes
  }, [trashEligibleNotes])

  const categoryTree = useMemo<PrimaryGroup[]>(() => {
    return buildHierarchyGroups(categoryEligibleNotes)
  }, [categoryEligibleNotes])

  const archiveTree = useMemo<PrimaryGroup[]>(() => {
    return buildHierarchyGroups(archiveEligibleNotes)
  }, [archiveEligibleNotes])



  const visibleNotes = useMemo(() => {
    if (sidebarMode === 'date') {
      return dateFilteredNotes
    }

    if (sidebarMode === 'trash') {
      return trashFilteredNotes
    }

    if (sidebarMode === 'external') {
      return externalFilteredNotes
    }

    return []
  }, [dateFilteredNotes, externalFilteredNotes, sidebarMode, trashFilteredNotes])

  const totalPagedNotes = isPagedNoteSection(sidebarMode) ? visibleNotes.length : 0


  const totalPages = Math.max(1, Math.ceil(totalPagedNotes / NOTES_PER_PAGE))
  const effectiveCurrentPage = Math.min(Math.max(1, currentPage), totalPages)
  // The image the active slot shows, so its card reads as selected.
  const activeOccupancy = activeSectionId ? liveOccupancyBySectionId[activeSectionId] : undefined
  const shownImageId = activeOccupancy?.kind === 'image' ? activeOccupancy.imageId : null
  // The Images view is up: its four sections list stored images.
  const isImageLibraryShown = sidebarShowsImages && isSidebarListSection(sidebarMode)
  isImageLibraryShownRef.current = isImageLibraryShown
  // The view the view bar marks as selected: a list section belongs to Notes
  // or to Images, and every other mode is a view of its own.
  const sidebarView = isSidebarListSection(sidebarMode) ? sidebarListViewOf(sidebarShowsImages) : sidebarMode
  const isSidebarTreeMode = sidebarMode === 'category' || sidebarMode === 'archive'
  // Options and the Music Library are panels: the sidebar's content box
  // scrolls them itself. Every other mode is a list in a scroll box of its
  // own inside the content box (`setSidebarTreeScrollerEl`). Either way the
  // sidebar's own scrollbar beside the box is what shows and moves it.
  const isPanelMode = isSidebarPanelMode(sidebarMode)
  // Whether the two pages controls are needed at all: only the Date, Trash
  // and External sections of the Notes view are paged.
  // The list turns to the page of the marked hit, however it was marked.
  const markedFindHitPosition = isFindMode ? (activeSection?.markedFindHitPosition ?? null) : null
  useEffect(() => {
    if (markedFindHitPosition !== null) setFindPage(Math.floor(markedFindHitPosition / FIND_HITS_PER_PAGE) + 1)
  }, [markedFindHitPosition])
  // A new search term starts on its first page. A change of matching alone
  // (case, whole word, find vs. replace) keeps the mark where it was, and the
  // page follows the mark above.
  const findPageResetKey = `${activeSectionId}|${activeSection?.documentFindQuery ?? ''}`
  useEffect(() => {
    setFindPage(1)
  }, [findPageResetKey])
  // The find view pages its hits as the note sections page their notes, with
  // the same control: whichever list is up drives it.
  const findHitCount = isFindMode ? (activeSection?.documentFindHits.length ?? 0) : 0
  const findTotalPages = Math.max(1, Math.ceil(findHitCount / FIND_HITS_PER_PAGE))
  const effectiveFindPage = Math.min(Math.max(1, findPage), findTotalPages)
  const showPagination = !isImageLibraryShown && isPagedNoteSection(sidebarMode) && totalPages > 1
  // The page the find list is on, written on its scrollbar's thumb: its
  // pager's readout is the hits'. (The notes list's pager shows its page.)
  const sidebarThumbPage = isFindMode && findTotalPages > 1 ? effectiveFindPage : null
  const isMusicLibraryDocked = sidebarMode === 'songs'
  const isColorPickerDocked = sidebarMode === 'layouts' && isColorsSectionOpen

  // The sidebar's scroll box: the list's own scroller in a list view, the
  // panel otherwise. Its rail is remounted when the box is replaced, because
  // the shared scroller binds its listeners to the box it mounted with.
  const sidebarScroller = sidebarTreeScrollerEl || sidebarContentEl
  const sidebarScrollerKey = useMemo(() => scrollerIdentity(sidebarScroller), [sidebarScroller])

  const pagedVisibleNotes = useMemo(() => {
    if (!isPagedNoteSection(sidebarMode)) {
      return visibleNotes
    }

    const startIndex = (effectiveCurrentPage - 1) * NOTES_PER_PAGE
    return visibleNotes.slice(startIndex, startIndex + NOTES_PER_PAGE)
  }, [effectiveCurrentPage, sidebarMode, visibleNotes])

  // A new page starts at its top. A mode transition and a jump to the active
  // note both set the scroll position after this, in a later frame.
  useLayoutEffect(() => {
    if (!isPagedNoteSection(sidebarMode)) return
    if (sidebarTreeScrollerEl) sidebarTreeScrollerEl.scrollTop = 0
    // Keyed on the page alone: entering the section keeps its saved position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCurrentPage])

  useEffect(() => {
    const pending = pendingSidebarScrollRestoreRef.current
    if (!pending || pending.mode !== sidebarMode) {
      return
    }

    let cancelled = false

    const apply = () => {
      if (cancelled) return

      // No scroller yet: the restore stays pending, and this effect runs
      // again when one mounts (the tree scroller is a callback-ref state that
      // `getSidebarScrollerForMode` depends on; the list's arrives with the
      // notes it lists).
      const scroller = getSidebarScrollerForMode(sidebarMode)
      if (!scroller) return

      scroller.scrollTop = pending.scrollTop
      pendingSidebarScrollRestoreRef.current = null
    }

    requestAnimationFrame(apply)
    return () => {
      cancelled = true
    }
  }, [
    archiveTree,
    categoryTree,
    activeSection?.documentFindHits.length,
    getSidebarScrollerForMode,
    pagedVisibleNotes.length,
    sidebarMode,
  ])

  // The note the image views follow: the active slot's, or -- while that
  // slot shows an image rather than a note -- the last note it showed, so
  // opening an image from Images in Order does not empty the list.
  // Remembered only for that: a slot showing neither a note nor an image
  // lists nothing, so the list can never describe a note no slot holds.
  const [lastImageViewsNoteId, setLastImageViewsNoteId] = useState<string | null>(null)
  const activeSectionNoteId = activeSection?.activeNoteId ?? null
  useEffect(() => {
    if (activeSectionNoteId) setLastImageViewsNoteId(activeSectionNoteId)
  }, [activeSectionNoteId])
  const imageViewsNoteId = activeSectionNoteId ?? (shownImageId ? lastImageViewsNoteId : null)
  const imageViewsFollowLiveText = activeSectionNoteId !== null && activeSectionNoteId === imageViewsNoteId
  const imageViewsNote = useMemo<FollowedNote | null>(() => (imageViewsNoteId === null ? null : {
    noteId: imageViewsNoteId,
    readSection: imageViewsFollowLiveText ? getActiveSection : null,
    subscribe: subscribeActiveSection,
  }), [getActiveSection, imageViewsFollowLiveText, imageViewsNoteId, subscribeActiveSection])
  // The note views' cards act on the note in the active slot, and only on
  // the text they were listed from: a use whose `![` is no longer where it
  // was belongs to a list one keystroke stale, and is left alone.
  const liveImageUseText = useCallback((use: NoteImageUse) => {
    const section = getActiveSection()
    if (!section?.activeNoteId || section.activeNoteId !== imageViewsNoteId || section.previewedSnapshotId !== null) return null
    const text = section.readEditorText()
    return text.startsWith('![', use.from) ? { section, text } : null
  }, [getActiveSection, imageViewsNoteId])
  // Goes to an image's block: the caret into it in the edit view, the block
  // to the top in the render view.
  const revealImageUse = useCallback((use: NoteImageUse) => {
    const live = liveImageUseText(use)
    if (!live) return
    const { section, text } = live
    const line = resolveSourceLineForOffset(text, use.from)
    if (section.isPreviewMode) {
      section.previewScrollToSourceLineRef.current?.(line, { behavior: 'smooth' })
      return
    }
    const adapter = section.adapterRef.current
    if (!adapter) return
    const visible = adapter.readVisibleSourceLineRange()
    const caret = use.from + 2
    adapter.applySnapshot({
      selection: { anchor: caret, focus: caret, start: caret, end: caret, isCollapsed: true },
      selectionScrollBehavior: visible && line >= visible.fromLine && line <= visible.toLine ? 'preserve-scroll' : 'center-caged',
    })
  }, [liveImageUseText])
  // Takes an image out of the note, with its line when it stood alone on one.
  const removeImageUse = useCallback((use: NoteImageUse) => {
    const live = liveImageUseText(use)
    const adapter = live?.section.adapterRef.current
    if (!live || !adapter) return
    const { text } = live
    const lineFrom = text.lastIndexOf('\n', use.from - 1) + 1
    const lineEnd = text.indexOf('\n', use.to)
    const lineTo = lineEnd === -1 ? text.length : lineEnd
    const alone = text.slice(lineFrom, use.from).trim() === '' && text.slice(use.to, lineTo).trim() === ''
    const range = !alone ? { from: use.from, to: use.to }
      : lineEnd !== -1 ? { from: lineFrom, to: lineEnd + 1 }
      : { from: Math.max(0, lineFrom - 1), to: lineTo }
    adapter.applyEdit([{ ...range, insert: '' }], text)
  }, [liveImageUseText])
  // Stores an external image and points this use at it (the image button's
  // rewrite, editor/ImageStorageRewrite.ts, for one image).
  const storeImageUse = useCallback(async (use: NoteImageUse) => {
    const live = liveImageUseText(use)
    if (!live || use.id !== null) return
    const parsed = parseImageMarkdown(live.text.slice(use.from, use.to))
    if (!parsed) return
    const image = { from: use.from, to: use.to, url: use.src, title: parsed.title }
    const results = await storeImageSources(imageSourcesToStore([image]))
    const edit = rewriteToStored(live.text, [image], results)
    const adapter = live.section.adapterRef.current
    if (!edit || !adapter || live.section.readEditorText() !== live.text) return
    adapter.applyEdit([edit], live.text)
  }, [liveImageUseText])
  // The view bar's Notes and Images buttons, and the toolbar's image button.
  // Each of the two views comes back on the section it was last left on.
  // Pressing the view already on screen does nothing.
  const showSidebarListView = useCallback((view: SidebarListView) => {
    const showsImages = view === 'images'
    if (isSidebarListSection(sidebarMode) && showsImages === sidebarShowsImages) {
      return
    }
    const section = sidebarSections[view]
    setSidebarShowsImages(showsImages)
    // One persist for both changes (see persistMenuStateOnce). The two views
    // share their section modes, so going from one view's section to the
    // other view's same section is no mode transition at all.
    if (section !== sidebarMode) {
      runSidebarMenuTransition(section, { sidebarShowsImages: showsImages })
    } else {
      setSidebarSections((previous) => rememberSidebarSection(previous, sidebarMode, sidebarShowsImages))
      persistMenuStateNowRef.current({ sidebarShowsImages: showsImages })
    }
  }, [runSidebarMenuTransition, sidebarMode, sidebarSections, sidebarShowsImages])
  const showImageLibrary = useCallback(() => showSidebarListView('images'), [showSidebarListView])

  // A page of the Date section is fifty memoized cards: the row actions are
  // stable so that a render of the app that changes nothing about a card
  // does not redraw it.
  const noteRowActions = useMemo<NoteRowActions>(() => ({
    save: (noteId) => { void getActiveSection()?.handleSaveButtonClick(noteId) },
    close: (noteId) => { getActiveSection()?.handleCloseButtonClick(noteId) },
    archive: (noteId) => { void getActiveSection()?.handleArchiveClick(noteId) },
    trash: (noteId) => { void getActiveSection()?.handleTrashClick(noteId) },
    restore: (noteId) => { void getActiveSection()?.restoreNote(noteId) },
  }), [getActiveSection])

  // The Notes and Images sections in the section row (sectionRow). The Notes
  // view's Trash button is also where the trash is emptied: a held left press.
  // External is greyed out while no note is open from a file (the search and
  // date filters aside, which only narrow what it lists), and a sidebar on
  // it when the last one closes moves to Date.
  const hasExternalNotes = useMemo(() => notes.some((note) => isExternalNote(note) && !isDeletedNote(note)), [notes])
  const listSectionEntries = useMemo(() => (sidebarShowsImages
    ? LIST_SECTION_ENTRIES.images
    : LIST_SECTION_ENTRIES.notes.map((entry) => (entry?.id === 'external' && !hasExternalNotes ? { ...entry, disabled: true } : entry))
  ), [hasExternalNotes, sidebarShowsImages])
  useEffect(() => {
    if (sidebarMode === 'external' && !hasExternalNotes) runSidebarMenuTransition('date')
  }, [hasExternalNotes, runSidebarMenuTransition, sidebarMode])

  // The Soundkeeper view's button always opens the Dashboard on the pool's
  // song list (Joe 2026-12-11), as the phone's Back returns to it.
  const openSoundkeeperHome = useCallback(() => {
    showDashboardPage('songs')
    handleViewModeButtonClick('dashboard')
  }, [handleViewModeButtonClick])
  // The SECTION ROW: one row of six section buttons between the view buttons
  // and the content, outside the content's scroll box so it stays in view.
  // Each view fills it with its own sections; a view without sections keeps
  // the row, its six cells hidden, so the content below never moves.
  const sectionRow = (
    <div className="preset-section sidebar-section-bar sidebar-section-row">
      {isSidebarListSection(sidebarMode) ? (
        <SectionSelector
          sections={listSectionEntries}
          selected={sidebarMode}
          onSelect={handleViewModeButtonClick}
          ariaLabel={sidebarShowsImages ? 'Image sections' : 'Note sections'}
          buttonProps={sidebarShowsImages ? undefined : (section) => (section === 'trash' ? {
            'data-tooltip': 'Trash',
            onPointerDown: (event) => getActiveSection()?.handleTrashViewButtonPointerDown(event),
            onPointerUp: () => getActiveSection()?.clearTrashButtonHold(),
            onPointerCancel: () => getActiveSection()?.clearTrashButtonHold(),
            onPointerLeave: onPressLeave(() => getActiveSection()?.leaveTrashViewButton()),
          } : undefined)}
        />
      ) : isSoundkeeperSection(sidebarMode) ? (
        <SectionSelector
          sections={SOUNDKEEPER_SECTION_ENTRIES}
          selected={sidebarMode}
          onSelect={(tab) => { if (isSoundkeeperSection(tab)) handleViewModeButtonClick(tab) }}
          ariaLabel="Soundkeeper sections"
        />
      ) : sidebarMode === 'find' ? (
        // Find's buttons, six cells: whole word and case first, replace mode's
        // two actions in cells four and five while it is on, the mode toggle last.
        <div className="options-loadout-grid" role="group" aria-label="Find options">
          <button
            type="button"
            className={`btn-icon options-chip options-loadout-btn${activeSection?.isDocumentFindWholeWord ? ' is-active' : ''}`}
            aria-pressed={Boolean(activeSection?.isDocumentFindWholeWord)}
            aria-label="Whole word"
            data-tooltip="Match whole words only"
            onClick={() => getActiveSection()?.setIsDocumentFindWholeWord((previous: boolean) => !previous)}
          >
            <span className="fa-solid fa-arrows-left-right-to-line" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`btn-icon options-chip options-loadout-btn find-dock-case${activeSection?.isDocumentFindCaseSensitive ? ' is-active' : ''}`}
            aria-pressed={Boolean(activeSection?.isDocumentFindCaseSensitive)}
            aria-label={isReplaceMode ? 'Keep case' : 'Match case'}
            data-tooltip={isReplaceMode ? 'Keep the case of what is replaced' : 'Match case'}
            onClick={() => getActiveSection()?.setIsDocumentFindCaseSensitive((previous: boolean) => !previous)}
          >
            Aa
          </button>
          <SectionRowGap />
          {isReplaceMode ? (
            <>
              <button
                type="button"
                className="btn-icon options-chip options-loadout-btn"
                aria-label="Replace"
                data-tooltip="Replace the marked occurrence"
                onClick={() => getActiveSection()?.replaceSelectedDocumentFindHit()}
              >
                <span className="fa-solid fa-arrow-turn-down find-dock-replace-icon" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn-icon options-chip options-loadout-btn"
                aria-label="Replace all"
                data-tooltip={encodeTooltip({ intention: 'Replace every occurrence', shortcut: 'replaceAll' })}
                onClick={() => getActiveSection()?.replaceAllDocumentFindHits()}
              >
                <span className="fa-solid fa-arrows-turn-right" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <SectionRowGap />
              <SectionRowGap />
            </>
          )}
          <button
            type="button"
            className={`btn-icon options-chip options-loadout-btn${isReplaceMode ? ' is-active' : ''}`}
            aria-pressed={isReplaceMode}
            aria-label="Find and replace"
            data-tooltip={isReplaceMode ? 'Back to find only' : encodeTooltip({ intention: 'Find and replace', shortcut: 'findReplace' })}
            onClick={() => getActiveSection()?.setIsDocumentReplaceMode(!isReplaceMode)}
          >
            <span className="fa-solid fa-arrow-down-up-across-line find-dock-mode-icon" aria-hidden="true" />
          </button>
        </div>
      ) : sidebarMode === 'layouts' ? (
        // The factory layouts and the plus; the reader's own are in the view below (SidebarOptionsPanel).
        <LayoutPresetGrid
          scope="factory"
          entries={factoryPresetEntriesForCurrentMode}
          activeId={activeEntryForCurrentMode?.id ?? null}
          onSelect={(id) => void selectLoadoutPreset(id)}
          customCount={customSlotEntriesForCurrentMode.length}
          onCreate={() => void createLoadout()}
          onCustomPointerDown={handleCustomLoadoutSlotRightPointerDown}
          onCustomHoldCancel={cancelCustomLoadoutExportHold}
          onCustomContextMenu={handleCustomLoadoutSlotContextMenu}
          trailing={(
            // The switch to the other mode, showing what it switches TO (the toolbar's F3 action).
            <button
              type="button"
              className="btn-icon options-chip options-loadout-btn"
              data-tooltip={uiMode === 'dark' ? 'Light mode' : 'Dark mode'}
              aria-label={uiMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={toggleUiMode}
            >
              <span className={`fa-solid ${uiMode === 'dark' ? 'fa-sun' : 'fa-moon'}`} aria-hidden="true" />
            </button>
          )}
        />
      ) : sidebarMode === 'keystrokeSounds' ? (
        // The factory presets and the plus; the reader's own are in the view below (SidebarOptionsPanel).
        <PresetGrid
          kind={KEYSTROKE_SOUND_KIND}
          list={keystrokeSoundPreferences}
          onChange={chooseKeystrokeSound}
          idPrefix="keys"
          label="Keystroke sounds"
          plural="a keystroke sound"
          scope="factory"
          showsActive={features.keySounds}
          trailing={(
            // Mute, one choice among the presets: it is the Keystroke sounds
            // feature (shared/features.ts) off, and choosing a preset
            // turns it back on (chooseKeystrokeSound).
            <button
              type="button"
              className={`btn-icon options-chip options-loadout-btn${features.keySounds ? '' : ' is-active'}`}
              data-tooltip="Mute"
              aria-label="Mute keystroke sounds"
              aria-pressed={!features.keySounds}
              onClick={() => setFeatures((previous) => ({ ...previous, keySounds: false }))}
            >
              <span className="fa-solid fa-ban" aria-hidden="true" />
            </button>
          )}
        />
      ) : sidebarMode === 'options' ? (
        <OptionsSectionBar selected={optionsSection} onSelect={setOptionsSection} />
      ) : (
        <SectionSelector sections={HIDDEN_SECTION_ROW} selected={null} onSelect={() => {}} ariaLabel="No sections" />
      )}
    </div>
  )

  const handleFindViewButtonContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    getActiveSection()?.replaceAllDocumentFindHits()
  }, [getActiveSection])

  const handleMonthToggle = useCallback((month: number, event: MouseEvent<HTMLButtonElement>) => {
    handleMultiSelect(month, event, selectedMonths, FILTER_MONTHS, setSelectedMonths)
  }, [selectedMonths])

  const handleYearToggle = useCallback((year: number | 'older', event: MouseEvent<HTMLButtonElement>) => {
    handleMultiSelect(year, event, selectedYears, FILTER_YEARS, setSelectedYears)
  }, [selectedYears])

  const handleMonthRowContextMenu = useCallback((event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    setSelectedMonths(new Set())
  }, [])

  const handleYearRowContextMenu = useCallback((event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    setSelectedYears(new Set())
  }, [])

  const handleCategoryCollapseChange = useCallback((next: { unfoldedPrimary: string[]; unfoldedSecondary: string[] }) => {
    setCategoryUnfoldedPrimary((previous) => (
      areStringArraysEqual(previous, next.unfoldedPrimary) ? previous : next.unfoldedPrimary
    ))
    setCategoryUnfoldedSecondary((previous) => (
      areStringArraysEqual(previous, next.unfoldedSecondary) ? previous : next.unfoldedSecondary
    ))
    setSidebarViewStateByMode((previous) => ({
      ...previous,
      category: {
        ...previous.category,
        unfoldedPrimary: areStringArraysEqual(previous.category.unfoldedPrimary, next.unfoldedPrimary)
          ? previous.category.unfoldedPrimary
          : next.unfoldedPrimary,
        unfoldedSecondary: areStringArraysEqual(previous.category.unfoldedSecondary, next.unfoldedSecondary)
          ? previous.category.unfoldedSecondary
          : next.unfoldedSecondary,
      },
    }))
  }, [])

  const handleArchiveCollapseChange = useCallback((next: { unfoldedPrimary: string[]; unfoldedSecondary: string[] }) => {
    setArchiveUnfoldedPrimary((previous) => (
      areStringArraysEqual(previous, next.unfoldedPrimary) ? previous : next.unfoldedPrimary
    ))
    setArchiveUnfoldedSecondary((previous) => (
      areStringArraysEqual(previous, next.unfoldedSecondary) ? previous : next.unfoldedSecondary
    ))
    setSidebarViewStateByMode((previous) => ({
      ...previous,
      archive: {
        ...previous.archive,
        unfoldedPrimary: areStringArraysEqual(previous.archive.unfoldedPrimary, next.unfoldedPrimary)
          ? previous.archive.unfoldedPrimary
          : next.unfoldedPrimary,
        unfoldedSecondary: areStringArraysEqual(previous.archive.unfoldedSecondary, next.unfoldedSecondary)
          ? previous.archive.unfoldedSecondary
          : next.unfoldedSecondary,
      },
    }))
  }, [])

  useEffect(() => {
    setCurrentPage(1)
  }, [selectedMonths, selectedYears, searchQuery])


  useLayoutEffect(() => {
    // Only the Notes view's paged sections hold the note cards this
    // floor is about -- in Options or Find, `.sidebar-content` is holding
    // something else entirely and would measure nonsense. Elsewhere the last
    // good measurement stands (or the arithmetic, if there hasn't been one yet).
    if (!isPagedNoteSection(sidebarMode) || isImageLibraryShown) return
    const contentEl = sidebarContentEl
    const sidebarEl = contentEl?.closest('.notes-sidebar') as HTMLElement | null
    if (!contentEl || !sidebarEl) return

    const measure = () => {
      const contentRectPx = contentEl.getBoundingClientRect().height
      const windowHeightPx = window.innerHeight
      const listEl = sidebarEl.querySelector('.notes-list')
      const cardEl = listEl?.querySelector('.note-list-item')
      if (!contentRectPx || !windowHeightPx || !listEl || !cardEl) return

      // How tall the list's box has to be to show
      // SIDEBAR_MIN_VISIBLE_NOTE_CARDS cards without scrolling: the cards,
      // the gaps between them and the list's own padding. The section
      // selector above the cards scrolls with them and is not counted: the
      // floor is about the cards.
      const listStyles = window.getComputedStyle(listEl)
      const rowHeightPx = Math.round(cardEl.getBoundingClientRect().height)
      const rowGapPx = Math.round(parseFloat(listStyles.rowGap))
      const listPaddingPx = Math.round(parseFloat(listStyles.paddingTop))
        + Math.round(parseFloat(listStyles.paddingBottom))
      if (!rowHeightPx || !Number.isFinite(rowGapPx) || !Number.isFinite(listPaddingPx)) return

      const minClientHeightPx = SIDEBAR_MIN_VISIBLE_NOTE_CARDS * (rowHeightPx + rowGapPx)
        - rowGapPx
        + listPaddingPx

      // clientHeight is a rounded integer of the *padding* box, so the border
      // box has to carry the borders on top -- and only needs to reach half a
      // pixel below the target for the rounding to land on it.
      const contentStyles = window.getComputedStyle(contentEl)
      const contentBordersPx = parseFloat(contentStyles.borderTopWidth) + parseFloat(contentStyles.borderBottomWidth)
      const minContentRectPx = minClientHeightPx - 0.5 + SUB_PIXEL_QUANTUM_PX
        + (Number.isFinite(contentBordersPx) ? contentBordersPx : 0)

      // Everything the window pays for that isn't the card area, measured as a
      // difference so there's nothing left to model: the sidebar's chrome above
      // and below the list, plus anything between window and sidebar.
      let outsideContentPx = windowHeightPx - contentRectPx
      // The pagination bar is only in the DOM once the list runs to more than
      // one page. Its row (and the gap it brings as another sidebar child) is
      // reserved when it isn't, so the floor does not move when a list
      // crosses a page's worth of notes.
      if (!sidebarEl.querySelector('.sidebar-pagination')) {
        outsideContentPx += SIDEBAR_MINI_CONTROL_HEIGHT_PX + spacingRegularPx
      }
      // Likewise the date-filter rail, which collapses to a zero-height
      // placeholder outside the Date/Trash views this floor is measured for.
      const railEl = sidebarEl.querySelector('.date-filter-rail')
      if (!railEl || railEl.classList.contains('date-filter-rail-placeholder')) {
        outsideContentPx += 2 * SIDEBAR_MINI_CONTROL_HEIGHT_PX + spacingRegularPx * 1.5 // top gap + row gap (--spacing-small)
      }

      const requiredPx = outsideContentPx + minContentRectPx
      setMeasuredMinHeightPx((previous) => (
        previous !== null && Math.abs(previous - requiredPx) < 0.01 ? previous : requiredPx
      ))
    }

    measure()
    // Both boxes: the sidebar's own height follows the window, while the
    // content box also changes when the pagination bar or the rail appears.
    const observer = new ResizeObserver(measure)
    observer.observe(sidebarEl)
    observer.observe(contentEl)
    return () => observer.disconnect()
    // totalPagedNotes is in here so the card measurement re-runs once notes
    // actually populate the list -- the observers above only fire on box
    // changes, and filling an already-sized list isn't one.
  // Keyed on the element: immersive mode unmounts the sidebar and restores
  // it without any setting changing.
  }, [isImageLibraryShown, sidebarContentEl, sidebarMode, spacingRegularPx, totalPagedNotes])

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  useEffect(() => {
    if (!isGlazeLinearSeedEditing) {
      setGlazeLinearSeedInput(String(glazeSettings.linearSeed))
    }
  }, [glazeSettings.linearSeed, isGlazeLinearSeedEditing])

  useEffect(() => {
    if (!isGlazeRadialSeedEditing) {
      setGlazeRadialSeedInput(String(glazeSettings.radialSeed))
    }
  }, [glazeSettings.radialSeed, isGlazeRadialSeedEditing])

  const commitGlazeLinearSeedEdit = useCallback(() => {
    const parsed = Number.parseInt(glazeLinearSeedInput.trim(), 10)
    const safeSeed = Number.isFinite(parsed)
      ? clamp(parsed, 0, 1000000)
      : clamp(glazeSettings.linearSeed, 0, 1000000)

    setGlazeSettings((current) => ({
      ...current,
      linearSeed: safeSeed,
    }))
    setGlazeLinearSeedInput(String(safeSeed))
    setIsGlazeLinearSeedEditing(false)
  }, [glazeLinearSeedInput, glazeSettings.linearSeed])

  const commitGlazeRadialSeedEdit = useCallback(() => {
    const parsed = Number.parseInt(glazeRadialSeedInput.trim(), 10)
    const safeSeed = Number.isFinite(parsed)
      ? clamp(parsed, 0, 1000000)
      : clamp(glazeSettings.radialSeed, 0, 1000000)

    setGlazeSettings((current) => ({
      ...current,
      radialSeed: safeSeed,
    }))
    setGlazeRadialSeedInput(String(safeSeed))
    setIsGlazeRadialSeedEditing(false)
  }, [glazeRadialSeedInput, glazeSettings.radialSeed])


  const cancelGlazeLinearSeedEdit = useCallback(() => {
    setGlazeLinearSeedInput(String(glazeSettings.linearSeed))
    setIsGlazeLinearSeedEditing(false)
  }, [glazeSettings.linearSeed])

  const cancelGlazeRadialSeedEdit = useCallback(() => {
    setGlazeRadialSeedInput(String(glazeSettings.radialSeed))
    setIsGlazeRadialSeedEditing(false)
  }, [glazeSettings.radialSeed])

  const randomizeGlazeLinearSeed = useCallback(() => {
    if (isGlazeLinearSeedEditing) return

    const nextSeed = Math.floor(Math.random() * 1000001)
    setGlazeSettings((current) => ({
      ...current,
      linearSeed: nextSeed,
    }))
  }, [isGlazeLinearSeedEditing])

  const randomizeGlazeRadialSeed = useCallback(() => {
    if (isGlazeRadialSeedEditing) return

    const nextSeed = Math.floor(Math.random() * 1000001)
    setGlazeSettings((current) => ({
      ...current,
      radialSeed: nextSeed,
    }))
  }, [isGlazeRadialSeedEditing])

  const startGlazeLinearSeedEdit = useCallback(() => {
    setGlazeLinearSeedInput(String(glazeSettings.linearSeed))
    setIsGlazeLinearSeedEditing(true)
  }, [glazeSettings.linearSeed])

  const startGlazeRadialSeedEdit = useCallback(() => {
    setGlazeRadialSeedInput(String(glazeSettings.radialSeed))
    setIsGlazeRadialSeedEditing(true)
  }, [glazeSettings.radialSeed])

  useEffect(() => {
    if (!isGlazeLinearSeedEditing) return
    window.requestAnimationFrame(() => {
      glazeLinearSeedInputRef.current?.focus()
      glazeLinearSeedInputRef.current?.select()
    })
  }, [isGlazeLinearSeedEditing])

  useEffect(() => {
    if (!isGlazeRadialSeedEditing) return
    window.requestAnimationFrame(() => {
      glazeRadialSeedInputRef.current?.focus()
      glazeRadialSeedInputRef.current?.select()
    })
  }, [isGlazeRadialSeedEditing])

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      // Before the defaultPrevented bail-out: a fresh press starts clean even
      // when something else (CM6's own Escape binding) claims its keydown.
      if (event.key === 'Escape' && !event.repeat) {
        const target = event.target instanceof Element ? event.target : null
        // A field's Escape was marked in the capture phase (below); keep it.
        escapeConsumedByFieldRef.current = isTextEntryElement(target) && !target?.closest('.editor-stage')
      }
      // In the visualizer every Escape is spent there (a pool filter field
      // claims its own before this listener sees it), so its release never
      // also switches the hidden note's view.
      if (isVisualizerMode && event.key === 'Escape') escapeConsumedByFieldRef.current = true
      // Escape closes an icon pick and does nothing else: its release must
      // not also switch the note's view, nor its hold raise the ring.
      if (event.key === 'Escape' && readIconPick() !== null) {
        escapeConsumedByFieldRef.current = true
        event.preventDefault()
        if (!event.repeat) closeIconPick()
        return
      }
      // Escape outside a field closes an open dictionary, back to the options, likewise.
      if (event.key === 'Escape' && readOpenDictionary() !== null && !escapeConsumedByFieldRef.current) {
        escapeConsumedByFieldRef.current = true
        event.preventDefault()
        if (!event.repeat) closeDictionary()
        return
      }
      if (event.defaultPrevented) return

      // F5 enters and leaves the visualizer from anywhere, a filter field
      // included. A held key toggles once, not per repeat.
      if (matchShortcut(event, 'visualizer')) {
        event.preventDefault()
        if (!event.repeat) toggleVisualizerMode()
        return
      }

      // Escape in the visualizer never leaves it (F5 does): in a filter
      // field it empties and leaves the field (its own handler,
      // PoolFilter.tsx), anywhere else it shows or hides the panels.
      if (isVisualizerMode && event.key === 'Escape') {
        event.preventDefault()
        if (!event.repeat) setPanelsShown(!readPanelsShown())
        return
      }

      // In the visualizer the scene holds the keyboard and the note under it
      // is hidden. Tab and Shift+Tab step through the layout presets while
      // the panels are hidden, and to the song filter while they are
      // shown; Enter switches between light and dark.
      // A letter that is no shortcut is filter text and goes to the filter
      // field; when it brings the panels up, it starts a new search with the
      // old query emptied first. Space and the arrow keys belong to the music
      // controls. Repeats are ignored where a held key should act once. A
      // pool filter field keeps its own keys.
      if (isVisualizerMode && !isTextEntryElement(event.target instanceof Element ? event.target : null)) {
        const filterFields = readPoolFilterFields()
        const altGraph = event.getModifierState('AltGraph')
        const isFilterText = event.key.length === 1 && event.key !== ' '
          && (!event.ctrlKey || altGraph) && !event.metaKey && (!event.altKey || altGraph)
        if (isFilterText && filterFields) {
          event.preventDefault()
          const fresh = !readPanelsShown()
          setPanelsShown(true)
          filterFields.type('query', event.key, fresh)
          return
        }
        // Layouts and light / dark are F3 and F4 here as everywhere; Tab
        // only enters the song filter while the panels are up.
        if (matchShortcut(event, 'visualizerFilterField') && readPanelsShown() && filterFields) {
          event.preventDefault()
          filterFields.focus('query')
          return
        }
      }

      const target = event.target instanceof HTMLElement ? event.target : null
      const isEditorTarget = Boolean(target?.closest('.editor-stage'))
      const isSearchField = target === sidebarSearchInputRef.current
      const isReplaceField = target === documentReplaceInputRef.current
      const isTagField = target === getActiveSection()?.tagInputRef.current
      const isPagerField = Boolean(target?.closest('.pager-field'))
      const isGlazeLinearSeedField = target === glazeLinearSeedInputRef.current
      const isGlazeRadialSeedField = target === glazeRadialSeedInputRef.current
      const isEditorControlField = isSearchField || isReplaceField || isTagField || isPagerField || isGlazeLinearSeedField || isGlazeRadialSeedField

      // THE FIND/REPLACE PAIR IS THE ONE PLACE TAB STEPS SIDEWAYS, and it
      // now does so by NAME rather than by riding the browser's tab order.
      // It rode it before -- declining to handle the press and letting the
      // native order happen to land on the next field -- which worked only
      // while those two inputs stayed adjacent in the DOM, and stopped being
      // expressible at all once Tab had an owner of last resort (see the
      // effect above; an unclaimed Tab is now returned to the editor).
      // Shift+Tab steps back, which the native order gave for free and which
      // therefore has to be said out loud too.
      const tabStep = event.key === 'Tab' && isReplaceMode
        ? (isSearchField && !event.shiftKey ? documentReplaceInputRef.current
          : isReplaceField && event.shiftKey ? sidebarSearchInputRef.current
          : null)
        : null
      if (tabStep) {
        event.preventDefault()
        event.stopImmediatePropagation()
        tabStep.focus()
        tabStep.select()
        return
      }

      // Ctrl+Enter in the replace field is Replace all, so a replace can be
      // done start to finish from the keyboard; the field's own Enter below
      // would otherwise take it.
      if (isReplaceField && isReplaceMode && matchShortcut(event, 'replaceAll')) {
        event.preventDefault()
        event.stopImmediatePropagation()
        getActiveSection()?.replaceAllDocumentFindHits()
        return
      }

      if (isEditorControlField && ['Escape', 'Enter', 'Tab'].includes(event.key)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.key === 'Escape') escapeConsumedByFieldRef.current = true
        if (event.key === 'Enter' && (isSearchField || isReplaceField)) {
          submitSidebarField(isReplaceField ? 'replace' : 'search')
          return
        }
        // Leave the field NOW (see submitSidebarField for why the editor's
        // scheduled focus alone is not enough).
        if (document.activeElement === target) target?.blur()
        getActiveSection()?.scheduleFocusEditorInEditMode()
        return
      }

      if (isFindMode && matchShortcut(event, 'replaceAll')) {
        event.preventDefault()
        getActiveSection()?.replaceAllDocumentFindHits()
        return
      }

      // Immersive mode, from anywhere: Ctrl+Shift+Space, and the same key to
      // leave. A held key toggles once, not per repeat.
      // F2 double size, F3 light / dark, F4 the next layout of this mode
      // (its presets, then its custom slots, as the visualizer's Space
      // steps), F8 the adventure (the User Guide control's right click).
      // Repeats ignored, so a held key acts once.
      const toggleChord: Array<[ShortcutId, () => void]> = [
        ['doubleSize', handleToggleDoubleSizeMode],
        ['lightDark', toggleUiMode],
        ['nextLayout', () => stepLayoutPreset(1)],
        ['adventure', () => { void handleHelpGuideContextMenu() }],
      ]
      for (const [id, run] of toggleChord) {
        if (matchShortcut(event, id)) {
          event.preventDefault()
          if (!event.repeat) run()
          return
        }
      }

      if (matchShortcut(event, 'immersive')) {
        event.preventDefault()
        if (event.repeat) return
        setImmersiveMode(!isImmersiveMode)
        return
      }

      // Ctrl+F (find) and Ctrl+H (find & replace) open the sidebar on that
      // panel -- showing it if hidden -- and focus the find field. Pressed
      // again from inside the sidebar while it already shows that same panel,
      // they close it and hand focus back to the editor. Only from inside the
      // sidebar: from the editor, the shortcut always means "take me to the
      // find field", even when the panel is already open.
      const findShortcut = matchShortcut(event, 'find') ? 'find'
        : matchShortcut(event, 'findReplace') ? 'replace'
        : null
      if (findShortcut) {
        event.preventDefault()
        const wantsReplace = findShortcut === 'replace'
        const isSidebarFocused = Boolean(target?.closest('.notes-sidebar'))
        if (isSidebarShown && isFindMode && isReplaceMode === wantsReplace && isSidebarFocused) {
          toggleSidebarVisible()
          getActiveSection()?.scheduleFocusEditorInEditMode()
          return
        }
        getActiveSection()?.setIsDocumentReplaceMode(wantsReplace)
        showSidebarInMode('find')
        pendingFindFocusRef.current = findShortcut
        takePendingFindFocus()
        return
      }

      // Ctrl+Space shows or hides the sidebar from anywhere -- fields and the
      // editor included. Closing it with focus inside hands focus back to the
      // editor, as Ctrl+F's close does; otherwise focus would fall to <body>
      // along with the sidebar's DOM. A held key toggles once, not per repeat.
      if (matchShortcut(event, 'toggleSidebar')) {
        event.preventDefault()
        if (event.repeat) return
        const wasSidebarFocused = Boolean(target?.closest('.notes-sidebar'))
        toggleSidebarVisible()
        if (isSidebarShown && wasSidebarFocused) {
          getActiveSection()?.scheduleFocusEditorInEditMode()
        }
        return
      }

      if (matchShortcut(event, 'newNoteFromClipboard')) {
        event.preventDefault()
        void createNoteFromClipboardTitle()
        return
      }

      if (matchShortcut(event, 'newNote')) {
        event.preventDefault()
        void createNote()
        return
      }

      // Alt (not Ctrl/Cmd) so this never collides with the editor's own
      // word-jump caret navigation -- see CM6Editor.tsx's
      // CM6_DEFAULT_KEYMAP_WITHOUT_ALT_ARROW doc comment for why plain
      // Ctrl/Cmd-ArrowLeft/Right had to stay free for that instead. Tab no
      // longer cycles sections at all (it's an ordinary in-editor
      // indent/focus key elsewhere in the app, and stealing it globally was
      // one interference too many); Left/Right are the only way to switch.
      if (!isEditorControlField && matchShortcut(event, 'switchSlot')) {
        const activeIndex = editorSections.findIndex((entry) => entry.id === activeSectionId)
        if (activeIndex !== -1) {
          const sectionCount = editorSections.length
          const targetIndex = event.key === 'ArrowLeft'
            ? Math.max(0, activeIndex - 1)
            : Math.min(sectionCount - 1, activeIndex + 1)

          event.preventDefault()
          const targetSectionId = editorSections[targetIndex].id
          markSectionActive(targetSectionId)
          // Not when the quick-actions panel is open: it moves itself into
          // the newly active section and refocuses its own top cell (see
          // EscapeHoldPanel.tsx), and this scheduled focus call -- deferred
          // via setTimeout+rAF, so it lands a moment later -- would
          // otherwise steal focus back into the editor out from under it,
          // leaving the ring up but unfocused (see EscapeHoldPanel.tsx's
          // handleRingFocusOut, which only recovers focus that went nowhere
          // -- focus stolen INTO the editor is a real destination and would
          // not be given back).
          if (!isEscapeRingUp) {
            sectionRegistryRef.current.get(targetSectionId)?.scheduleFocusEditorInEditMode()
          }
          return
        }
      }

      const section = getActiveSection()
      if (!isEditorControlField && !section?.isPreviewMode && section?.activeNoteId
        && matchShortcut(event, 'jumpVertical')) {
        event.preventDefault()
        const adapter = section.adapterRef.current
        const targetOffset = event.key === 'ArrowUp' ? 0 : section.readEditorText().length
        adapter?.applySnapshot({
          selection: {
            anchor: targetOffset,
            focus: targetOffset,
            start: targetOffset,
            end: targetOffset,
            isCollapsed: true,
          },
          selectionScrollBehavior: 'center-caged',
        })
        return
      }

      // F9 switches the active slot's speed reading mode on and off: on, it
      // reads from the caret in the edit view and from what is on screen in
      // the render view (speedReading/useSpeedReading.ts).
      if (!isEditorControlField && section?.activeNoteId
        && matchShortcut(event, 'speedReading')) {
        event.preventDefault()
        if (!event.repeat) section.toggleSpeedReading()
        return
      }

      if (isEditorTarget && section?.activeNoteId) {
        const editorShortcuts: Array<[ShortcutId, () => void]> = [
          ['bold', () => section.applyTextDecoration('bold')],
          ['italic', () => section.applyTextDecoration('italic')],
          ['strikethrough', () => section.applyTextDecoration('strikethrough')],
          ['heading', () => section.toggleCurrentLineHeading()],
          ['link', () => section.applyLink()],
          ['anchor', () => section.applyAnchor()],
          ['numberedList', () => section.toggleNumberedList()],
          ['bulletedList', () => section.toggleBulletedList()],
        ]
        const hit = editorShortcuts.find(([id]) => matchShortcut(event, id))
        if (hit) {
          event.preventDefault()
          hit[1]()
          return
        }
      }

      if (event.key === 'Escape') {
        const activeElement = document.activeElement
        // The main editor's own contentEditable root is deliberately excluded
        // from the generic "blur an editable field" branch below: that branch
        // exists for secondary inputs (note title/tab rename, etc.) where
        // Escape should just defocus the field, not switch modes. The main
        // editor is not one of those -- Escape from inside it should switch
        // straight to render view in one press, matching every other
        // note-activation shortcut in this handler. Without this exclusion,
        // isEditableField was true for the editor's own contentEditable (CM6's
        // `.cm-content`), so the first Escape only blurred it (suspending the
        // caret) and only a second Escape actually toggled the view.
        const isEditableField =
          !isEditorTarget && (
            activeElement instanceof HTMLInputElement ||
            activeElement instanceof HTMLTextAreaElement ||
            activeElement instanceof HTMLSelectElement ||
            Boolean(activeElement && (activeElement as HTMLElement).isContentEditable)
          )

        if (isEditableField && activeElement instanceof HTMLElement) {
          event.preventDefault()
          escapeConsumedByFieldRef.current = true
          activeElement.blur()
          return
        }

        if (isEscapeRingUp) {
          if (!event.repeat) {
            escapeFreshCycleWhilePanelOpenRef.current = true
          }
          event.preventDefault()
          return
        }

        // Deliberately not gated on activeSection?.isForcedPreviewNote (or
        // on activeNoteId at all) -- the quick-actions panel has its own
        // real actions (New Note, Export, Help, ...) that make sense with
        // no note open, or with a read-only/auto-generated one active, so
        // the hold gesture has to start regardless. The keyup handler below
        // still checks isForcedPreviewNote before its own plain-tap
        // toggleRenderViewMode, since THAT specific action never makes
        // sense on such a note.
        if (event.repeat) return

        clearEscapeHoldTimer()
        escapeHoldTriggeredRef.current = false
        escapeFreshCycleWhilePanelOpenRef.current = false
        escapeHoldTimerRef.current = window.setTimeout(() => {
          escapeHoldTriggeredRef.current = true
          escapeHoldTimerRef.current = null
          setIsEscapeHoldPanelOpen(true)
        }, ESCAPE_HOLD_MS)
      }
    }

    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return

      clearEscapeHoldTimer()

      // This press was spent on a field (see escapeConsumedByFieldRef); it
      // has already done its job and must not switch the view as well.
      if (escapeConsumedByFieldRef.current) {
        escapeConsumedByFieldRef.current = false
        event.preventDefault()
        return
      }

      if (escapeHoldTriggeredRef.current) {
        escapeHoldTriggeredRef.current = false
        event.preventDefault()
        return
      }

      if (escapeFreshCycleWhilePanelOpenRef.current) {
        escapeFreshCycleWhilePanelOpenRef.current = false
        event.preventDefault()
        handleEscapeHoldPanelClose()
        return
      }

      if (isEscapeRingUp) {
        event.preventDefault()
        return
      }

      // Escape IS the render-mode control, so it does whatever that control
      // is currently for -- see EditorSection's `exitSlotOverlay`. In a note
      // that is the other view; in the guide there is no other view, so it
      // is the way out.
      //
      // A MODE never reaches here: a mode owning a slot means the ring is up
      // (`isEscapeRingUp`), and this Escape already lowered it above -- which
      // ends the mode through `onDismiss`. Same key, same position, same
      // outcome, by two paths that meet rather than by two rules.
      const section = getActiveSection()
      if (section?.exitSlotOverlay) {
        event.preventDefault()
        section.exitSlotOverlay()
        return
      }

      if (section?.isForcedPreviewNote) return

      event.preventDefault()
      void section?.toggleRenderViewMode()
    }

    // An Escape pressed in a text field outside the editor is the FIELD's:
    // its release must not also switch the slot's mode. Decided here, in the
    // capture phase, from where the press landed, because a field that
    // handles Escape itself (an entry list's field reverts and leaves) stops
    // the keydown before the bubble listener above can mark it.
    const onFieldEscapeCapture = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return
      const target = event.target instanceof Element ? event.target : null
      if (isTextEntryElement(target) && !target?.closest('.editor-stage')) escapeConsumedByFieldRef.current = true
    }

    window.addEventListener('keydown', onFieldEscapeCapture, true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    // The hold timer is NOT cleared here. This effect re-registers whenever
    // one of its many dependencies changes, none of which ends the press, so
    // clearing on re-registration would cancel a hold for an unrelated
    // re-render. The timer callback touches only setters and refs, so it
    // outlives a re-render safely; unmount clears it.
    return () => {
      window.removeEventListener('keydown', onFieldEscapeCapture, true)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [
    activeSectionId,
    clearEscapeHoldTimer,
    createNote,
    createNoteFromClipboardTitle,
    editorSections,
    getActiveSection,
    handleEscapeHoldPanelClose,
    isEscapeRingUp,
    isFindMode,
    isImmersiveMode,
    isReplaceMode,
    submitSidebarField,
    takePendingFindFocus,
    isSidebarShown,
    isVisualizerMode,
    markSectionActive,
    setImmersiveMode,
    showSidebarInMode,
    stepLayoutPreset,
    toggleSidebarVisible,
    toggleUiMode,
    toggleVisualizerMode,
    handleToggleDoubleSizeMode,
    handleHelpGuideContextMenu,
  ])

  /**
   * WHERE THE KEYBOARD GOES BACK TO: the ACTIVE SLOT's surface, which is the
   * ring when a mode owns that slot and the editor otherwise.
   *
   * One function because three callers need the same answer -- an unowned
   * Tab, a press that found the keyboard elsewhere, and (once it exists) any
   * reconciliation of focus that landed nowhere -- and three opinions about
   * "the active surface" is three surfaces.
   *
   * The slot is found in the DOM by its own `data-section-id`, the same way
   * the press handler above resolves the section it was clicked in. That is a
   * query at a rare gesture rather than another ref threaded through four
   * components, and it reads the screen rather than a mirror of it.
   */
  const returnKeyboardToActiveSurface = useCallback(() => {
    const slot = document.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(activeSectionId)}"]`)
    // The visualizer's scene is the slot's surface while it is up: it takes
    // F5 and Escape, and the hidden note must not take keystrokes.
    if (isVisualizerMode) {
      slot?.querySelector<HTMLElement>('[data-visualizer-scene]')?.focus({ preventScroll: true })
      return
    }
    if (isEscapeRingUp) {
      focusEscapeHoldRing(slot)
      return
    }
    const section = getActiveSection()
    // A SLOT WITH NO NOTE STILL HOLDS THE KEYBOARD. There is no editor to put
    // a caret in, so the slot's own column takes it (it declares
    // `tabIndex={-1}` for exactly this, EditorSection.tsx). Leaving the
    // keyboard where it was meant leaving it in the PREVIOUS slot's editor,
    // whose first keystroke marked that slot active again through its
    // `onKeyDownCapture` -- so Ctrl+N in a fresh slot created the note in
    // the old one, and the old note kept a blinking caret it no longer owned.
    if (section && !section.activeNoteId) {
      document.querySelector<HTMLElement>(`.editor-section-column[data-section-id="${CSS.escape(activeSectionId)}"]`)?.focus({ preventScroll: true })
      return
    }
    section?.scheduleFocusEditorInEditMode()
  }, [activeSectionId, getActiveSection, isEscapeRingUp, isVisualizerMode])

  /**
   * TAB HAS ONE OWNER OF LAST RESORT.
   *
   * Tab is not a way to walk the app. There is no designed order for it to
   * walk -- the controls are laid out for the eye, not in a sequence -- so
   * the browser's own order was a tour of the chrome in DOM order, which is
   * exactly as arbitrary as it sounds and took the keyboard off whatever was
   * being written.
   *
   * Tab belongs to whatever SURFACE holds the keyboard, and the surfaces that
   * own it already claim it where they are:
   *
   *   - an editor in edit mode indents (CM6Editor's keymap);
   *   - the ring turns its dial one step, because a notch, an arrow and a Tab
   *     are one motion to it (escapeMenuContract.ts);
   *   - a text field leaves itself -- the find field steps to replace and
   *     back, and every other field commits or cancels and hands the editor
   *     back (the editor-control-field block above, useSectionTabs' tag
   *     input, the seed editors).
   *
   * Everywhere else there is nothing to walk to, so Tab returns the keyboard
   * to the active slot's surface and nothing else happens.
   *
   * IT ASKS WHO HOLDS THE KEYBOARD, not whether somebody else has already
   * claimed the press. Reading `event.defaultPrevented` from a bubble
   * listener is the obvious way to write "last resort" and it is wrong here,
   * because it makes correctness depend on LISTENER REGISTRATION ORDER: the
   * app's main keydown effect lists `isReplaceMode` among its dependencies,
   * so opening find-and-replace tore that listener down and re-added it --
   * after this one -- and from that moment this handler ran FIRST, prevented
   * the default, and the real owner bailed out on the `defaultPrevented`
   * check at its own top. Found live, as Tab in the find field jumping to
   * the editor instead of stepping to the replace field. An effect's
   * dependencies are nobody's idea of a priority list, and any rule resting
   * on them is one dependency away from silently inverting.
   *
   * The holder is a question with a stable answer, asked through the same
   * `focusOwnership.ts` predicate the reconciler below uses, so a surface
   * cannot be in one of the two answers and not the other.
   *
   * NOT BUILT, and deliberately named rather than silently missing: walking
   * a list of search hits with Tab. Nothing in the app is a hit card with a
   * tab stop today, so there is no list to walk; when there is, it claims Tab
   * where it lives like every other surface here, and this stays untouched.
   */
  useEffect(() => {
    const onTab = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab') return
      if (mayHoldKeyboard(document.activeElement)) return
      event.preventDefault()
      returnKeyboardToActiveSurface()
    }
    window.addEventListener('keydown', onTab, true)
    return () => window.removeEventListener('keydown', onTab, true)
  }, [returnKeyboardToActiveSurface])

  /**
   * CTRL+A SELECTS THE ACTIVE SLOT'S NOTE, wherever the keyboard is.
   *
   * The browser's select-all selects what is MOUNTED under the holder: from
   * a holder that is not a text surface (the render view, a control, the
   * page) that is the whole page, sidebar included; from inside the render
   * pane it is the window of blocks the pane happens to have mounted. Neither
   * is the note. So the chord is the slot's, like Tab is the surface's: a
   * text field keeps it (its own select-all is the right one), and so does
   * an editable editor, whose own keymap selects its whole document; a
   * read-only editor is not a text field and comes here, to the same result. Everything else
   * hands it to the active slot (`selectWholeNote`), which selects in the
   * view that is on screen. With the ring up there is no note to select.
   */
  useEffect(() => {
    const onSelectAll = (event: globalThis.KeyboardEvent) => {
      if (!matchShortcut(event, 'selectAll')) return
      const holder = document.activeElement
      if (isTextEntryElement(holder) && !holder?.closest('.markdown-preview')) return
      event.preventDefault()
      if (isEscapeRingUp) return
      getActiveSection()?.selectWholeNote()
    }
    window.addEventListener('keydown', onSelectAll, true)
    return () => window.removeEventListener('keydown', onSelectAll, true)
  }, [getActiveSection, isEscapeRingUp])

  /**
   * FOCUS NEVER RESTS SOMEWHERE THAT CANNOT HOLD IT.
   *
   * The two rules above stop the keyboard being TAKEN -- by a press, by a
   * Tab. This is the one that puts it back when it lands somewhere anyway,
   * and there are plenty of ways: a control focused programmatically, a node
   * unmounting under the keyboard and dropping it on `<body>`, anything the
   * browser does that nobody here wrote. Without it the two rules above are
   * a fence with no gate, and the symptom is the one the ring already had
   * privately -- arrow keys doing nothing, no cell lit, and no gesture that
   * gets it back.
   *
   * It is a DERIVATION, not a set of corrections: it does not know why focus
   * moved, only whether where it landed may hold it (`mayHoldKeyboard`, the
   * same predicate the Tab rule asks). So a new way to lose the keyboard is
   * covered without its author knowing this exists -- the same argument that
   * puts the hold thresholds inside `armHold` and the work register at the
   * transports.
   *
   * This REPLACES the ring's own copy, which recovered focus that landed on
   * `<body>` and only that: a private rule, in one component, for a case that
   * is not the ring's alone.
   *
   * No loop is expressible: what it focuses is an editor or a ring cell, both
   * of which may hold the keyboard, so the `focusin` it causes returns
   * immediately. When there is nothing to focus (no note, a slot in preview)
   * `scheduleFocusEditorInEditMode` declines and the keyboard simply stays
   * put -- one round, not a retry.
   *
   * IT ALSO RUNS WHEN THE SURFACE ITSELF COULD HAVE ARRIVED, not only on
   * focus events, because AT BOOT THERE ARE NONE: nothing has the keyboard,
   * nothing moves it, and a reconciler that only listens would wait forever
   * for an event that is never coming. The effect's own inputs are the
   * readiness question -- which slot is active, whether it is showing a ring,
   * and whether that slot has a note to put a caret in -- so it re-asks
   * exactly when the answer could have changed and at no other time. A poll
   * would ask when nothing had.
   *
   * That is safe to call early only because the editor now WAITS rather than
   * retries: a focus request that arrives before the editor is usable is
   * parked and released by the editor's own ready signal
   * (`useEditorSectionMount`'s `handleEditorSurfaceReady`, fired from the
   * effect in CM6Editor that publishes the adapter). Before that, calling
   * this at boot would have started an unbounded `requestAnimationFrame`
   * retry -- which is how the same feature would have been built by reflex,
   * and is the thing the working rules' "never converge by retrying" is about.
   */
  useEffect(() => {
    const reconcile = (onActivation = false) => {
      const holder = document.activeElement
      // While the visualizer is up only its scene may hold the keyboard: the
      // note under it would otherwise go on taking keystrokes unseen.
      const isCoveredByVisualizer = isVisualizerMode && !holder?.closest('[data-visualizer-scene]')
      if (holder && holder !== document.body && mayHoldKeyboard(holder) && !isCoveredByVisualizer) {
        // A holder inside ANOTHER slot is legitimate only until the active
        // slot changes: once it has, the keyboard belongs to the new slot,
        // with or without a note in it. Asked only on activation, never on
        // a focus event -- a focusin into another slot's editor is how that
        // slot BECOMES active (its column's onFocusCapture), and this
        // closure still names the previous one at that moment.
        //
        // The column itself is a FALLBACK holder, for a slot with nothing
        // else to hold it: once a note arrives there, the editor takes over.
        const holderSlot = holder.closest<HTMLElement>('.editor-section-column[data-section-id]')
        const isStandInForNote = holder === holderSlot && Boolean(activeSection?.activeNoteId)
        if (!isStandInForNote && (!onActivation || !holderSlot || holderSlot.dataset.sectionId === activeSectionId)) return
      }
      returnKeyboardToActiveSurface()
    }
    // A tick later, so a mouse-driven activation is judged AFTER the click
    // has placed focus: the column's onPointerDownCapture makes the slot active
    // before the browser focuses the field that was pressed, and judging then
    // would pull the keyboard out of the find or tag field just clicked.
    const activationCheck = window.setTimeout(() => reconcile(true), 0)
    // focusout fires BEFORE the new holder has focus, so its answer is read
    // a tick later -- otherwise every ordinary move between two legitimate
    // surfaces would read as focus having gone nowhere.
    const onFocusIn = () => reconcile()
    const onFocusOut = () => { window.setTimeout(onFocusIn, 0) }
    window.addEventListener('focusin', onFocusIn)
    window.addEventListener('focusout', onFocusOut)
    return () => {
      window.clearTimeout(activationCheck)
      window.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('focusout', onFocusOut)
    }
  }, [returnKeyboardToActiveSurface, activeSectionId, activeSection?.activeNoteId, activeSection?.isPreviewMode, isVisualizerMode])

  /**
   * A PRESS DOES NOT MOVE THE KEYBOARD.
   *
   * One window-level listener, because "a button should not take focus" is a
   * fact about this app rather than about any particular button -- 125 of
   * them and counting, none of which wants the keyboard. `focusOwnership.ts`
   * names the three kinds that genuinely need the browser's own press
   * behaviour (typing, selecting, dragging) and nothing else gets it.
   *
   * It REPLACES an allowlist of elements permitted to hold focus -- seven
   * named refs and five CSS selectors -- which had to be joined by hand by
   * every new field and had already fallen behind. Asking what an element IS
   * cannot go stale the way a register of instances does.
   *
   * The restore below is what is LEFT of that handler, and it is deliberately
   * narrow now. It used to run on every qualifying press, because the press
   * had already stolen the keyboard and something had to fetch it back; with
   * the steal gone there is nothing to fetch, and firing anyway would yank
   * the caret into the editor every time the reader touched a tag pill. It
   * runs only when the keyboard is genuinely somewhere else: on a control in
   * another slot, or nowhere at all.
   */
  useEffect(() => {
    const refocusOnPress = (event: globalThis.MouseEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (!keepFocusOnPress(event)) return

      // Resolve which section to refocus from the click's own DOM position
      // (via .editor-section-column's data-section-id), NOT from
      // activeSection/activeSectionId React state. The column marks a
      // still-inactive section active from its onPointerDownCapture
      // (EditorSection.tsx), which runs before this mousedown, but only
      // DISPATCHES that state change: React has not committed it yet, so a
      // click on a still-inactive section's own chrome (e.g. its flag-jump
      // arrow) reaches this handler
      // while activeSection/activeSectionId still reflect whichever section
      // was PREVIOUSLY active -- refocusing that stale section instead of
      // the one actually clicked. Found live as an instant, wrongly-targeted
      // scroll/refocus racing ahead of (and stomping) the correct section's
      // own just-activated flag jump. Falls back to getActiveSection() only
      // for clicks that land outside every section entirely (sidebar,
      // toolbar, dialogs), where there's no clicked section to resolve and
      // refocusing whatever's currently active is still the right call.
      const sectionEl = target.closest<HTMLElement>('[data-section-id]')
      const targetSectionId = sectionEl?.dataset.sectionId
      const targetSection = targetSectionId
        ? sectionRegistryRef.current.get(targetSectionId)
        : getActiveSection()

      // Already where it belongs: in a field the reader is typing into, or
      // inside the very section this press landed in. Pressing a control
      // there has not moved it, so there is nothing to put back -- and doing
      // it anyway is a caret jump the reader did not ask for.
      const holder = document.activeElement
      if (isTextEntryElement(holder)) return
      if (holder instanceof HTMLElement && sectionEl?.contains(holder)) return

      if (targetSection?.isPreviewMode || !targetSection?.activeNoteId) return

      // Not when a ring is up: the ring is that slot's keyboard surface, not
      // the editor underneath it, and its own backdrop already hands the
      // keyboard back (escapeHoldRingFocus.ts). Restoring an editor here
      // would take it straight off the ring again.
      if (isEscapeRingUp) return

      targetSection.scheduleFocusEditorInEditMode()
    }

    // mouse-default: focus semantics, read by focusOwnership on mousedown
    window.addEventListener('mousedown', refocusOnPress, true)
    return () => window.removeEventListener('mousedown', refocusOnPress, true)
  }, [getActiveSection, isEscapeRingUp])

  // What App holds and saves later, settled when the app quits
  // (src/shared/quitParticipants.ts).
  useEffect(() => registerQuitParticipant('note text', () => noteDocuments.flushAll()), [noteDocuments])
  useEffect(() => registerQuitParticipant('slots', () => resettingAppStateRef.current ? undefined : Promise.all(
    // Every open slot, not just the active one: each has its own note's
    // caret and scroll position.
    [...sectionRegistryRef.current.values()].map((section) => section.persistActiveNoteEditModeStateNow()),
  )), [])
  useEffect(() => registerQuitParticipant('layout edit', () => (resettingAppStateRef.current ? undefined : flushLayoutEdit())), [flushLayoutEdit])
  useEffect(() => registerQuitParticipant('app state', () => {
    if (resettingAppStateRef.current) return
    // The debounced save is superseded by this one, which carries the same
    // snapshot as of now.
    if (appStateSaveTimerRef.current !== null) {
      window.clearTimeout(appStateSaveTimerRef.current)
      appStateSaveTimerRef.current = null
    }
    return persistMenuStateForQuit()
  }), [persistMenuStateForQuit])

  useEffect(() => {
    let quitting = false
    const unsubscribe = window.windowControls?.onPrepareToQuit?.((token) => {
      quitting = true
      void settleForQuit().then(() => window.windowControls?.quitPrepared(token))
    })
    // A reload unloads the page without quitting: the same writes, sent
    // before the page goes, which is all that can be done there.
    const handleBeforeUnload = () => {
      if (!quitting) void settleForQuit()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      unsubscribe?.()
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [])

  return (
    <div
      className={`app-root${customCursorSettings.enabled ? ' hide-native-cursor' : ' default-native-cursor'}`}
      style={appRootStyle}
      onDragOver={handleAppDragOver}
      onDropCapture={handleAppDrop}
    >
      {bootstrapError ? (
        <div
          role="alert"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 999999,
            padding: '10px 16px',
            background: '#b3261e',
            color: '#ffffff',
            fontSize: '13px',
            fontFamily: 'sans-serif',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span>
            Thockdown Notes couldn't load your notes ({bootstrapError}). Reload to try
            again.
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              background: 'transparent',
              border: '1px solid #ffffff',
              color: '#ffffff',
              borderRadius: '4px',
              padding: '2px 8px',
              flexShrink: 0,
            }}
          >
            Reload
          </button>
        </div>
      ) : null}
      <div className="app-saturate-wrapper" style={{ ...theme.wrapperStyle, position: 'fixed', inset: 0 }}>
        {/* In the visualizer the linear and radial glaze sway, drawn by
            VisualizerGlaze at full count; gloom and sheen stay as they are. */}
        <ThemeGlazeLayers
          glaze={isVisualizerMode ? { ...theme.glaze, linear: 'none', radial: 'none' } : theme.glaze}
        />
        {isVisualizerMode && features.visualizerGlaze ? <VisualizerGlaze glaze={glazeSettings} immersive={visualizer.immersive} /> : null}
        {/* Mounted here (inside .app-saturate-wrapper, not as a sibling of
            it like MouseCursorOverlay) deliberately: tooltips take this
            wrapper's filter like the rest of the UI, but are stacked above
            the glaze (controls.css) so it does not wash them out. */}
        <TooltipLayer settings={tooltipSettings} />
        <DragLayer />
        {windowModeTransitionOverlayNonce > 0 ? (
          <div key={windowModeTransitionOverlayNonce} className="window-mode-transition-overlay" aria-hidden="true" />
        ) : null}
        <div className="app-sheen">
          <div
            className={`app-shell app-grid${filterInvert > 0.5 ? ' shadow-flip' : ''}${windowIsCollapsed ? ' is-window-collapsed' : ''}${isImmersiveMode ? ' is-immersive' : ''}${isVisualizerMode ? ' is-visualizer' : ''}`}
            ref={appShellRef}
            style={appShellStyle}
          >
            {/* Mounted whenever the reader's setting shows it, immersion or
                not: immersion only takes it off screen (layout.css keeps it
                laid out at its own width but unrendered and inert), so its
                scroll positions and component state are exactly as they were
                when immersion ends. Unmounting it lost them. */}
            {isSidebarVisible ? (
            <aside
              className="notes-sidebar"
              style={isImmersiveMode ? { gridArea: 'sidebar', width: sidebarWidthPx } : { gridArea: 'sidebar' }}
              {...(isImmersiveMode ? ({ inert: '' } as object) : {})}
            >
              <div className="search-box" aria-label="Search panel">
                <div className={`search-input-shell${isReplaceMode ? ' search-replace-row' : ''}`}>
                <div className={isReplaceMode ? 'search-input-shell search-replace-find-shell' : 'search-input-shell'}>
                  <input
                    className="search-input-field has-field-action"
                    ref={sidebarSearchInputRef}
                    type="text"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    placeholder={isReplaceMode ? 'Find...' : isFindMode ? 'Find in active note...' : isOptionsSearchMode ? 'Find...' : isIconPickMode ? 'Find...' : isSongsSearchMode ? 'Find...' : isSoundscapesSearchMode ? 'Find...' : isDashboardSearchMode ? 'Filter songs...' : 'Find...'}
                    value={sidebarSearchValue}
                    onChange={(event) => {
                      const value = event.target.value
                      if (isFindMode) {
                        setFindFieldDraft(value)
                        getActiveSection()?.setDocumentFindQuery(value)
                      } else if (isIconPickMode) {
                        setIconPickQuery(value)
                      } else if (isDictionarySearchMode) {
                        setDictionarySearchQuery(value)
                      } else if (isOptionsSearchMode) {
                        setOptionsSearchQuery(value)
                      } else if (isSongsSearchMode) {
                        setSongsSearchQuery(value)
                      } else if (isSoundscapesSearchMode) {
                        setSoundscapesSearchQuery(value)
                      } else if (isDashboardSearchMode) {
                        setPoolFilterQuery(value)
                      } else {
                        setSearchQuery(value)
                      }
                    }}
                    onFocus={() => setFocusedSidebarField('search')}
                    onBlur={() => {
                      setFocusedSidebarField(null)
                      // Left without Enter: the song filter's edit is dropped (poolFilterDraft.ts).
                      if (isDashboardSearchMode) endPoolFilterEdit()
                      window.setTimeout(() => {
                        if (!isTextEntryElement(document.activeElement)) {
                          getActiveSection()?.scheduleFocusEditorInEditMode()
                        }
                      }, 0)
                    }}
                  />
                  <FieldActionButton
                    className="btn-icon search-input-action"
                    icon="fa-magnifying-glass"
                    submitLabel="Search"
                    isFieldFocused={focusedSidebarField === 'search'}
                    hasValue={sidebarSearchValue !== ''}
                    onSubmit={() => submitSidebarField('search')}
                    onClear={() => clearSidebarField('search')}
                  />
                </div>
                {isReplaceMode ? (
                  <div className="search-input-shell search-replace-replace-shell">
                    <input
                      className="search-input-field has-field-action"
                      ref={documentReplaceInputRef}
                      type="text"
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      placeholder="Replace..."
                      value={replaceFieldValue}
                      onChange={(event) => {
                        setReplaceFieldDraft(event.target.value)
                        getActiveSection()?.setDocumentReplaceQuery(event.target.value)
                      }}
                      onFocus={() => setFocusedSidebarField('replace')}
                      onBlur={() => {
                        setFocusedSidebarField(null)
                        window.setTimeout(() => {
                          if (!isTextEntryElement(document.activeElement)) {
                            getActiveSection()?.scheduleFocusEditorInEditMode()
                          }
                        }, 0)
                      }}
                    />
                    <FieldActionButton
                      className="btn-icon search-input-action"
                      icon="fa-magnifying-glass"
                      submitLabel="Search"
                      isFieldFocused={focusedSidebarField === 'replace'}
                      hasValue={replaceFieldValue !== ''}
                      onSubmit={() => submitSidebarField('replace')}
                      onClear={() => clearSidebarField('replace')}
                    />
                  </div>
                ) : null}
                </div>
              </div>

              {/* The view bar: six cells. Notes and Images each hold four
                  sections, chosen in the section row below this one; then
                  Find; Soundkeeper; then one block of three: a split cell, Layouts
                  over Keystroke Sounds, and Options, a small gap apart. */}
              {/* A press on any view, the Songs view's own included, ends an icon pick. */}
              <div className="view-toggle" role="tablist" aria-label="Sidebar views" onClickCapture={() => { closeIconPick(); closeDictionary() }}>
                {([
                  { view: 'notes', label: 'Notes', icon: 'fa-solid fa-file-lines' },
                  { view: 'images', label: 'Images', icon: 'fa-solid fa-image' },
                ] as const).map(({ view, label, icon }) => {
                  const isActive = sidebarView === view
                  return (
                    <button
                      key={view}
                      className={`toggle-btn notes-mode-button icon-btn btn-glyph${isActive ? ' is-active' : ''}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-tooltip={label}
                      aria-label={label}
                      onClick={() => showSidebarListView(view)}
                    >
                      <span className={`view-toggle-glyph ${icon}`} aria-hidden="true" />
                    </button>
                  )
                })}
                <button
                  className={`toggle-btn notes-mode-button icon-btn btn-glyph${isFindMode ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={isFindMode}
                  data-tooltip={encodeTooltip({ intention: 'Find', shortcut: 'find' })}
                  aria-label="Find"
                  onClick={() => handleViewModeButtonClick('find')}
                  data-secondary-press="action"
                  onContextMenu={handleFindViewButtonContextMenu}
                >
                  <span className="view-toggle-glyph fa-solid fa-microscope" aria-hidden="true" />
                </button>
                {([
                  { view: 'soundkeeper', label: 'Soundkeeper', icon: 'td-glyph td-glyph-soundkeeper' },
                ] as const).map(({ view, label, icon }) => {
                  const isActive = isSoundkeeperSection(sidebarMode)
                  return (
                    <button
                      key={view}
                      className={`toggle-btn notes-mode-button icon-btn btn-glyph${isActive ? ' is-active' : ''}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-tooltip={label}
                      aria-label={label}
                      onClick={openSoundkeeperHome}
                    >
                      <span className={`view-toggle-glyph ${icon}`} aria-hidden="true" />
                    </button>
                  )
                })}
                <div className="view-toggle-trio">
                <div className="view-toggle-split">
                  <button
                    className={`toggle-btn notes-mode-button icon-btn btn-glyph view-toggle-half${sidebarMode === 'layouts' ? ' is-active' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={sidebarMode === 'layouts'}
                    data-tooltip="Layouts"
                    aria-label="Layouts"
                    onClick={() => handleViewModeButtonClick('layouts')}
                  >
                    <span className="view-toggle-glyph fa-solid fa-rectangle-list" aria-hidden="true" />
                  </button>
                  <button
                    className={`toggle-btn notes-mode-button icon-btn btn-glyph view-toggle-half${sidebarMode === 'keystrokeSounds' ? ' is-active' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={sidebarMode === 'keystrokeSounds'}
                    data-tooltip="Keystroke Sounds"
                    aria-label="Keystroke Sounds"
                    onClick={() => handleViewModeButtonClick('keystrokeSounds')}
                  >
                    <span className="view-toggle-glyph fa-solid fa-keyboard" aria-hidden="true" />
                  </button>
                </div>
                <button
                  className={`toggle-btn notes-mode-button icon-btn btn-glyph view-toggle-whole${sidebarMode === 'options' ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={sidebarMode === 'options'}
                  data-tooltip="Options"
                  aria-label="Options"
                  onClick={openOptionsHome}
                >
                  <WorkIndicatorGlyph
                    speedX={customCursorClickSpeedX}
                    ramp={customCursorClickRamp}
                    skew={customCursorClickSkew}
                  />
                </button>
                </div>
              </div>

              {sectionRow}

              <SidebarFrame
                panelMode={isPanelMode}
                contentRef={setSidebarContentRef}
                textureRef={sidebarTextureRef}
                scrollbar={(
                  <CanonicalScrollRail
                    key={sidebarScrollerKey}
                    className="sidebar-thockdown-scroll-rail"
                    scroller={sidebarScroller}
                    ownsKeyboard={false}
                    layoutKey={`${sidebarMode}|${effectiveCurrentPage}`}
                    textureRef={sidebarTextureRef}
                    thumbLabel={sidebarThumbPage === null ? undefined : pagerFigure(sidebarThumbPage)}
                  />
                )}
                dock={<>
                  {isMusicLibraryDocked ? (
                    // The Music Library's controls, docked where the colour
                    // picker docks but straight on the sidebar, with no box.
                    <div className="sidebar-plain-dock">
                      <MusicLibraryDock grouping={musicSetListGrouping} onGroupingChange={setMusicSetListGrouping} />
                    </div>
                  ) : null}
                  {isDictionaryShown ? (
                    // The open dictionary's row and its field for new words, docked as a music set's is.
                    <div className="sidebar-plain-dock">
                      <DictionaryDock />
                    </div>
                  ) : null}
                  {isColorPickerDocked ? (
                    // The Colors subsection's picker, docked directly above the
                    // layout's dock row so it stays in reach however far down
                    // the subsection the reader is setting colours.
                    <div className="sidebar-plain-dock" aria-label="Color picker">
                      <ColorPickerRow />
                    </div>
                  ) : null}
                  {sidebarMode === 'layouts' && !isIconPickMode ? (
                    // The layout in use, docked as the soundscapes' is.
                    <div className="sidebar-plain-dock">
                      <LayoutDock entries={layoutEntriesForCurrentMode} change={changeLoadouts} onReset={() => void resetActiveLoadout()} />
                    </div>
                  ) : null}
                  {sidebarMode === 'soundstages' ? (
                    // The playing soundstage's row, the phone's dock (SoundstagesTab.tsx).
                    <div className="sidebar-plain-dock">
                      <SoundstagesDock preferences={soundstagePreferences} onChange={changeSoundstages} />
                    </div>
                  ) : null}
                  {sidebarMode === 'keystrokeSounds' ? (
                    <div className="sidebar-plain-dock">
                      <PresetDock kind={KEYSTROKE_SOUND_KIND} list={keystrokeSoundPreferences} onChange={setKeystrokeSoundPreferences} pickKind="keystrokeSound" resetTo={NEUTRAL_KEYSTROKE_SOUND} />
                    </div>
                  ) : null}
                  {sidebarMode === 'visualizer' ? (
                    <div className="sidebar-plain-dock">
                      <PresetDock kind={VISUALIZER_PRESET_KIND} list={visualizerPresetPreferences} onChange={setVisualizerPresetPreferences} pickKind="visualizer" resetTo={NEUTRAL_VISUALIZER_PRESET} />
                    </div>
                  ) : null}
                  {/* Caret Pulse's dock, while that subsection of Options > Animation is open. */}
                  {sidebarMode === 'options' && optionsSection === 'animation' && openPresetSubsection === 'flashing' ? (
                    <div className="sidebar-plain-dock">
                      <PresetDock kind={FLASH_SHAPE_KIND} list={flashShapePreferences} onChange={setFlashShapePreferences} pickKind="flashing" resetTo={NEUTRAL_FLASH_SHAPE} />
                    </div>
                  ) : null}
                  {sidebarMode === 'dashboard' ? (
                    // The phone's dashboard dock (Dashboard.tsx), the countdown
                    // re-rendering it alone once a second while a timer runs.
                    <div className="sidebar-plain-dock">
                      <CountdownDock
                        countdown={{ endsAtMs: timerEndsAt ?? -1 }}
                        render={(timeLeftMs) => (
                          <DashboardDock
                            page={dashboardPage}
                            timer={timer}
                            onTimerToggle={() => setTimer((current) => ({ ...current, enabled: !current.enabled }))}
                            stageChoices={dashboardStageChoices}
                            playPresets={dashboardPlayPresetRow}
                            visualizer={{ active: isVisualizerMode, onToggle: toggleVisualizerMode }}
                            onOpenPool={openPoolAtSong}
                            timeLeftMs={timeLeftMs >= 0 ? timeLeftMs : null}
                            soundscape={soundscapePreferences.enabled ? 'playing' : 'stopped'}
                            soundscapeHeard={desktopSoundscapeHeard}
                            onSoundscapeTransport={(mode) => setSoundscapePreferences((current) => ({ ...current, enabled: mode === 'playing' }))}
                            onPause={() => setSoundscapePreferences((current) => ({ ...current, enabled: false }))}
                            soundscapeChannel={soundscapeChannel}
                            onSoundscapeChannel={setSoundscapeChannel}
                            soundscapeVolume={soundscapePreferences.masterVolume}
                            onSoundscapeVolume={(volume) => setSoundscapePreferences((current) => ({ ...current, masterVolume: volume }))}
                            onSoundscapeVolumeDragging={noVolumeDragging}
                            schedule={schedule.enabled}
                            scheduleHeard={scheduleRunHeard}
                            onScheduleToggle={() => setSchedule((current) => ({ ...current, enabled: !current.enabled }))}
                          />
                        )}
                      />
                    </div>
                  ) : null}
                  {sidebarMode === 'schedules' && editingScheduleEntryId !== null ? (
                    // The entry open for editing: its name, mix and soundstage (the phone's dock).
                    <div className="sidebar-plain-dock">
                      <ScheduleDock schedule={schedule} editingId={editingScheduleEntryId} soundstages={soundstagePreferences} onChange={setSchedule} onEdit={setEditingScheduleEntryId} trailing={null} masterVolumeName="master" />
                    </div>
                  ) : null}
                  {sidebarMode === 'soundscapes' ? (
                    // The previewed soundscape's row, docked as the Music Library's is.
                    <div className="sidebar-plain-dock">
                      <SoundscapeDock preferences={editorSoundscape} onChange={changeEditorSoundscape} />
                    </div>
                  ) : null}
                  {isFindMode ? (
                    // Find & Replace's options, straight on the sidebar as the
                    // Music Library's dock is: stepping through the hits.
                    <div className="sidebar-plain-dock">
                      <div className="options-curve-rows options-music-set-list-dock">
                        {/* The pager; its buttons are in the view's section row (sectionRow). */}
                        <div className="options-curve-row find-dock-row">
                          <Pager
                            hits={{
                              current: markedFindHitPosition,
                              total: findHitCount,
                              isTotalOpen: Boolean(activeSection?.isDocumentFindTruncated),
                              onGo: (position) => getActiveSection()?.jumpToDocumentFindHitAt(position),
                              onStep: (direction) => { getActiveSection()?.stepDocumentFindHit(direction) },
                            }}
                            pages={findTotalPages > 1 ? {
                              current: effectiveFindPage - 1,
                              total: findTotalPages,
                              onGo: (page) => setFindPage(page + 1),
                            } : undefined}
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}
                  {/* Paging and the date filter sit in the column beside the
                      scrollbar, as every dock does. */}
              {showPagination ? (
                <div className="sidebar-plain-dock sidebar-pagination">
                  <Pager
                    pages={{
                      current: effectiveCurrentPage - 1,
                      total: totalPages,
                      onGo: (page) => setCurrentPage(page + 1),
                    }}
                  />
                </div>
              ) : null}

              {(isPanelMode || isFindMode || isImageLibraryShown) ? (
                <div className="date-filter-rail date-filter-rail-placeholder" aria-hidden="true" />
              ) : null}

              {(isPagedNoteSection(sidebarMode) || isSidebarTreeMode) && !isImageLibraryShown ? (
                <div className="sidebar-plain-dock date-filter-rail" aria-label="Date filters">
                  <div
                    className="date-filter-line"
                    data-secondary-press="action"
                    onContextMenu={handleMonthRowContextMenu}
                  >
                    {FILTER_MONTHS.map((month) => (
                      <button
                        key={month}
                        type="button"
                        className={`date-filter-chip${selectedMonths.has(month) ? ' is-active' : ''}`}
                        onClick={(event) => handleMonthToggle(month, event)}
                        data-secondary-press="action"
                        onContextMenu={(event) => event.preventDefault()}
                      >
                        {month}
                      </button>
                    ))}
                  </div>
                  <div
                    className="date-filter-line"
                    data-secondary-press="action"
                    onContextMenu={handleYearRowContextMenu}
                  >
                    {FILTER_YEARS.map((year) => (
                      <button
                        key={year}
                        type="button"
                        className={`date-filter-chip${selectedYears.has(year) ? ' is-active' : ''}`}
                        onClick={(event) => handleYearToggle(year, event)}
                        data-secondary-press="action"
                        onContextMenu={(event) => event.preventDefault()}
                      >
                        {year === 'older' ? 'Older' : year}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
                </>}
              >
                    {isImageLibraryShown ? (
                      <div
                        className="notes-list tree-view image-library-view thockdown-custom-scrollbar"
                        ref={setSidebarTreeScrollerEl}
                        aria-label="Image library"
                      >
                        <div className="notes-list-rows" role="listbox" aria-label="Images">
                        <NoteImageLibraryList
                          view={sidebarMode as ImageLibraryView}
                          // Only the first two views are about the note (imageLibraryViews.ts).
                          note={sidebarMode === 'date' || sidebarMode === 'category' ? imageViewsNote : null}
                          readNoteContent={readNoteContent}
                          searchQuery={searchQuery}
                          shownImageId={shownImageId}
                          onReveal={revealImageUse}
                          onRemove={removeImageUse}
                          onStore={storeImageUse}
                          onOpen={openImageViewHere}
                        />
                        </div>
                      </div>
                    ) : isPagedNoteSection(sidebarMode) ? (
                      <div
                        className={`notes-list date-view thockdown-custom-scrollbar${hasDateFilter ? ' is-filtered' : ''}`}
                        ref={setSidebarTreeScrollerEl}
                      >
                        <div className="notes-list-rows" role="listbox" aria-label="Note list">
                        {pagedVisibleNotes.map((note) => {
                          // menuIdentityNoteId collapses an active chapter to
                          // its parent (so the chapter bar's owner note
                          // highlights normally) -- but a chapter can now
                          // appear as its own row via search or (if deleted)
                          // trash, so it needs to compare against the true
                          // active note instead.
                          const isActive = note.chapterOnly
                            ? note.id === activeSection?.activeNoteId
                            : note.id === activeSection?.menuIdentityNoteId
                          const isModified = isExternalNote(note) && getCurrentExternalNoteModifiedState(note)
                          // chapterParentId goes null the instant a chapter
                          // is deleted (detachChapterForTrash removes its
                          // `chapters` row entirely -- see
                          // detachedChapterParentId's own doc comment), so a
                          // deleted chapter's row in Trash has to fall back
                          // to that instead, or it silently drops to the
                          // plain created-date meta below.
                          const chapterParentNoteId = note.chapterOnly
                            ? (note.chapterParentId ?? note.detachedChapterParentId)
                            : null
                          const chapterParentNote = chapterParentNoteId
                            ? notesById.get(chapterParentNoteId)
                            : undefined
                          const chapterParentTitle = chapterParentNote?.title
                          // A missing parent (purged) or one itself sitting in
                          // Trash can't host an Archive fold-out, so this
                          // chapter has nowhere to be archived to.
                          const isChapterParentUnavailable = Boolean(chapterParentNoteId)
                            && (!chapterParentNote || isDeletedNote(chapterParentNote))
                          return (
                            <NoteListItem
                              key={note.id}
                              note={note}
                              isActive={isActive}
                              isModified={isModified}
                              isFileConflict={isModified && externalFileConflictIds.has(note.id)}
                              chapterParentTitle={chapterParentTitle}
                              isChapterParentUnavailable={isChapterParentUnavailable}
                              onSelect={handleSelectNote}
                              actions={noteRowActions}
                            />
                          )
                        })}
                        {pagedVisibleNotes.length === 0 ? (
                          <div className="notes-empty-state">
                            {searchQuery.trim()
                              ? 'No notes match the current search.'
                              : hasDateFilter
                                ? 'No notes match the current date filters.'
                                : sidebarMode === 'external'
                                  ? 'No notes opened from files.'
                                  : sidebarMode === 'trash' ? 'The Trash is empty.' : 'No notes yet.'}
                          </div>
                        ) : null}
                        </div>
                      </div>
                    ) : isFindMode ? (
                      <div
                        className="notes-list find-view thockdown-custom-scrollbar"
                        ref={setSidebarTreeScrollerEl}
                      >
                        {(activeSection?.documentFindHits ?? [])
                          .slice((effectiveFindPage - 1) * FIND_HITS_PER_PAGE, effectiveFindPage * FIND_HITS_PER_PAGE)
                          .map((hit, indexOnPage) => {
                          const index = (effectiveFindPage - 1) * FIND_HITS_PER_PAGE + indexOnPage
                          // Hits are in document order and the viewport is one
                          // stretch of it, so "on screen" is a range rather
                          // than a per-card lookup -- see
                          // visibleDocumentFindHitRange.
                          const visibleRange = activeSection?.visibleDocumentFindHitRange ?? null
                          const isInView = visibleRange !== null
                            && index >= visibleRange.from
                            && index < visibleRange.to
                          return (
                          <button
                            key={hit.id}
                            type="button"
                            className={`find-hit-item${isInView ? ' is-in-view' : ''}`}
                            onClick={() => getActiveSection()?.handleJumpToDocumentFindHit(hit)}
                            data-secondary-press="action"
                            onContextMenu={(event) => {
                              event.preventDefault()
                              getActiveSection()?.replaceDocumentFindHit(hit)
                            }}
                            data-tooltip={isInView
                              ? `Mark occurrence ${index + 1}, already on screen`
                              : `Jump to occurrence ${index + 1}`}
                          >
                            <span className="find-hit-snippet">
                              {hit.hasSnippetPrefixEllipsis ? '... ' : ''}
                              {hit.snippetBefore}
                              <span className="find-hit-match">{hit.snippetMatch}</span>
                              {hit.snippetAfter}
                              {hit.hasSnippetSuffixEllipsis ? ' ...' : ''}
                            </span>
                          </button>
                          )
                        })}
                        {activeSection?.isDocumentFindTruncated && effectiveFindPage === findTotalPages ? (
                          <div className="notes-empty-state">
                            {`Only the first ${MAX_FIND_HITS} matches are listed.`}
                          </div>
                        ) : null}
                        {(activeSection?.documentFindHits.length ?? 0) === 0 ? (
                          <div className="notes-empty-state">
                            {/* Three states, not two. A render-view search
                                runs on the worker, so an empty list can mean
                                "still looking" as well as "nothing there" --
                                and on a large note it means the former for
                                long enough that saying the latter would be a
                                lie the reader acts on. */}
                            {activeSection?.isDocumentFindSearching
                              ? 'Searching this note...'
                              : (activeSection?.documentFindQuery ?? '')
                                ? 'No matches in the current note.'
                                : 'Type in the search field to find text in the current note.'}
                          </div>
                        ) : null}
                      </div>
                    ) : songTagsId !== null && (sidebarMode === 'songs' || (sidebarMode === 'dashboard' && dashboardPage !== 'options')) ? (
                      // A song's Thockdown Tags (a hold on its card), in place of the list it was held in.
                      <div className="options-content sidebar-options-content" aria-label="Song tags">
                        <SongTagEditor key={songTagsId} songId={songTagsId} />
                      </div>
                    ) : sidebarMode === 'dashboard' && dashboardPage !== 'options' ? (
                      // The panel is ONE element, the content box's second child (sidebarFrame.css).
                      <div className="options-content sidebar-options-content" aria-label="Dashboard">
                        {dashboardPage === 'tags' ? <PoolTagPicker /> : dashboardPage === 'outputs' ? (
                          <OutputPicker onPicked={() => showDashboardPage('songs')} />
                        ) : dashboardPage === 'timer' ? (
                          <TimerPicker className="timer-grid" timer={timer} onChange={setTimer} onPicked={() => showDashboardPage('songs')} />
                        ) : dashboardPage === 'sets' ? <DashboardSets />
                          : dashboardPage === 'soundscapes' ? <DashboardSoundscapes preferences={soundscapePreferences} onPick={pickDashboardSoundscape} />
                          : <PoolSongList scrollerRef={sidebarContentRef} focusRequest={poolSongFocusRequest} onFocusRequestHandled={finishPoolSongFocus} />}
                      </div>
                    ) : sidebarMode === 'schedules' ? (
                      <div className="options-content sidebar-options-content" aria-label="Schedules">
                        <ScheduleRows
                          schedule={schedule}
                          presets={soundscapePresetList}
                          musicSets={musicSets}
                          onChange={setSchedule}
                          editingId={editingScheduleEntryId}
                          onEdit={setEditingScheduleEntryId}
                        />
                      </div>
                    ) : sidebarMode === 'songs' ? (
                      isIconPickMode
                        ? <MusicSetIconPicker query={iconPickQuery} />
                        : <MusicLibraryPanel onPreview={previewSong} editsOnTap scrollerRef={sidebarContentRef} grouping={musicSetListGrouping} filter={songsSearchQuery} />
                    ) : sidebarMode === 'soundscapes' ? (
                      isIconPickMode
                        ? <SoundscapeIconPicker preferences={editorSoundscape} onChange={changeEditorSoundscape} query={iconPickQuery} />
                        : <SoundscapesView preferences={editorSoundscape} onChange={changeEditorSoundscape} filter={soundscapesSearchQuery} />
                    ) : sidebarMode === 'soundstages' && isIconPickMode ? (
                      <PresetIconPicker kind={SOUNDSTAGE_KIND} list={soundstagePreferences} onChange={changeSoundstageList} pickKind="soundstage" query={iconPickQuery} />
                    ) : sidebarMode === 'options' && isIconPickMode && iconPick?.target.kind !== 'dictionary' && openPresetSubsection === 'flashing' ? (
                      <PresetIconPicker kind={FLASH_SHAPE_KIND} list={flashShapePreferences} onChange={setFlashShapePreferences} pickKind="flashing" query={iconPickQuery} />
                    ) : sidebarMode === 'visualizer' && isIconPickMode ? (
                      <PresetIconPicker kind={VISUALIZER_PRESET_KIND} list={visualizerPresetPreferences} onChange={setVisualizerPresetPreferences} pickKind="visualizer" query={iconPickQuery} />
                    ) : sidebarMode === 'options' && isIconPickMode && iconPick?.target.kind === 'dictionary' ? (
                      <DictionaryIconPicker query={iconPickQuery} />
                    ) : isDictionaryShown ? (
                      <DictionaryPanel filter={dictionarySearchQuery} />
                    ) : sidebarMode === 'layouts' && isIconPickMode ? (
                      <LayoutIconPicker entries={layoutEntriesForCurrentMode} change={changeLoadouts} query={iconPickQuery} />
                    ) : sidebarMode === 'keystrokeSounds' && isIconPickMode ? (
                      <PresetIconPicker kind={KEYSTROKE_SOUND_KIND} list={keystrokeSoundPreferences} onChange={setKeystrokeSoundPreferences} pickKind="keystrokeSound" query={iconPickQuery} />
                    ) : sidebarMode === 'options' || isOptionsPanelView(sidebarMode) || sidebarMode === 'dashboard' ? (
                      // The dashboard's Options page shows the Options' Fonts section.
                      <SidebarOptionsPanel
                        features={features}
                        onToggleFeature={toggleFeature}
                        view={sidebarMode === 'options' ? undefined : sidebarMode === 'dashboard' ? 'fonts' : sidebarMode}
                        searchQuery={optionsSearchQuery}
                        optionsSection={optionsSection}
                        uiMode={uiMode}
                        optionsContentRef={optionsContentRef}
                        onColorsOpenChange={setIsColorsSectionOpen}
                        viewStyle={viewStyle}
                        setViewStyle={setViewStyle}
                        viewFontSize={viewFontSize}
                        setViewFontSize={setViewFontSize}
                        viewSpacing={viewSpacing}
                        setViewSpacing={setViewSpacing}
                        viewLetterSpacingEm={viewLetterSpacingEm}
                        setViewLetterSpacingEm={setViewLetterSpacingEm}
                        editorStyle={editorStyle}
                        setEditorStyle={setEditorStyle}
                        editorFontSize={editorFontSize}
                        setEditorFontSize={setEditorFontSize}
                        editorSpacing={editorSpacing}
                        setEditorSpacing={setEditorSpacing}
                        scheduleFocusEditorInEditMode={() => getActiveSection()?.scheduleFocusEditorInEditMode()}
                        visualizerFont={visualizerFontSetting}
                        setVisualizerFont={setVisualizerFont}
                        fontSizeDefaults={DEFAULT_FONT_SIZES_BY_MODE[isDoubleSizeApplied ? 'double' : 'regular']}
                        uiFontStyle={uiFontStyle}
                        setUiFontStyle={setUiFontStyle}
                        uiFontScale={uiFontScale}
                        setUiFontScale={setUiFontScale}
                        activeEntryForCurrentMode={activeEntryForCurrentMode}
                        selectLoadoutPreset={selectLoadoutPreset}
                        customSlotEntriesForCurrentMode={customSlotEntriesForCurrentMode}
                        createLoadout={createLoadout}
                        handleCustomLoadoutSlotRightPointerDown={handleCustomLoadoutSlotRightPointerDown}
                        cancelCustomLoadoutExportHold={cancelCustomLoadoutExportHold}
                        handleCustomLoadoutSlotContextMenu={handleCustomLoadoutSlotContextMenu}
                        setHighlightColorCss={setHighlightColorCss}
                        setEditorTextColorCss={setEditorTextColorCss}
                        setTextureMaterial={setTextureMaterial}
                        setCustomCursorDotColor={setCustomCursorDotColor}
                        setCustomCursorCenterColor={setCustomCursorCenterColor}
                        setCustomCursorTrailColor={setCustomCursorTrailColor}
                        setCustomCursorHaloColor={setCustomCursorHaloColor}
                        setCaretOutlineColor={setCaretOutlineColor}
                        setCaretHaloColor={setCaretHaloColor}
                        highlightColors={highlightColors}
                        editorTextColors={editorTextColors}
                        textureMaterials={textureMaterials}
                        glazeSettings={glazeSettings}
                        setGlazeSettings={setGlazeSettings}
                        boxBevel={boxBevel}
                        setBoxBevel={setBoxBevel}
                        isGlazeLinearSeedEditing={isGlazeLinearSeedEditing}
                        glazeLinearSeedInputRef={glazeLinearSeedInputRef}
                        glazeLinearSeedInput={glazeLinearSeedInput}
                        setGlazeLinearSeedInput={setGlazeLinearSeedInput}
                        commitGlazeLinearSeedEdit={commitGlazeLinearSeedEdit}
                        cancelGlazeLinearSeedEdit={cancelGlazeLinearSeedEdit}
                        randomizeGlazeLinearSeed={randomizeGlazeLinearSeed}
                        startGlazeLinearSeedEdit={startGlazeLinearSeedEdit}
                        isGlazeRadialSeedEditing={isGlazeRadialSeedEditing}
                        glazeRadialSeedInputRef={glazeRadialSeedInputRef}
                        glazeRadialSeedInput={glazeRadialSeedInput}
                        setGlazeRadialSeedInput={setGlazeRadialSeedInput}
                        commitGlazeRadialSeedEdit={commitGlazeRadialSeedEdit}
                        cancelGlazeRadialSeedEdit={cancelGlazeRadialSeedEdit}
                        randomizeGlazeRadialSeed={randomizeGlazeRadialSeed}
                        startGlazeRadialSeedEdit={startGlazeRadialSeedEdit}
                        filterInvert={filterInvert}
                        setFilterInvert={setFilterInvert}
                        filterSepia={filterSepia}
                        setFilterSepia={setFilterSepia}
                        filterHueRotate={filterHueRotate}
                        setFilterHueRotate={setFilterHueRotate}
                        filterBrightness={filterBrightness}
                        setFilterBrightness={setFilterBrightness}
                        filterContrast={filterContrast}
                        setFilterContrast={setFilterContrast}
                        filterSaturate={filterSaturate}
                        setFilterSaturate={setFilterSaturate}
                        filterColorize={filterColorize}
                        setFilterColorize={setFilterColorize}
                        filterColorizeHue={filterColorizeHue}
                        setFilterColorizeHue={setFilterColorizeHue}
                        renderScrollDynamic={renderScrollDynamic}
                        setRenderScrollDynamic={setRenderScrollDynamic}
                        renderScrollTotalTimeSec={renderScrollTotalTimeSec}
                        setRenderScrollTotalTimeSec={setRenderScrollTotalTimeSec}
                        renderScrollMaxSpeedPxPerSec={renderScrollMaxSpeedPxPerSec}
                        setRenderScrollMaxSpeedPxPerSec={setRenderScrollMaxSpeedPxPerSec}
                        renderScrollSkew={renderScrollSkew}
                        wheelSpinThresholdMs={wheelSpinThresholdMs}
                        setWheelSpinThresholdMs={setWheelSpinThresholdMsState}
                        wheelSpinDampenDivisor={wheelSpinDampenDivisor}
                        setWheelSpinDampenDivisor={setWheelSpinDampenDivisorState}
                        wheelStepRows={wheelStepRows}
                        setWheelStepRows={setWheelStepRowsState}
                        wheelStepLines={wheelStepLines}
                        setWheelStepLines={setWheelStepLinesState}
                        wheelSpinCutoffMs={wheelSpinCutoffMs}
                        setWheelSpinCutoffMs={setWheelSpinCutoffMsState}
                        setRenderScrollSkew={setRenderScrollSkew}
                        keystrokeSound={keystrokeSound}
                        setKeystrokeSound={editKeystrokeSound}
                        keystrokeSoundPreferences={keystrokeSoundPreferences}
                        onKeystrokeSoundPreferencesChange={chooseKeystrokeSound}
                        isKeystrokeSoundMuted={!features.keySounds}
                        openPresetSubsection={openPresetSubsection}
                        onOpenPresetSubsectionChange={setOpenPresetSubsection}
                        soundscapePreferences={soundscapePreferences}
                        onSoundscapePreferencesChange={setSoundscapePreferences}
                        musicReverbFoliage={musicReverbFoliage}
                        setMusicReverbFoliage={setMusicReverbFoliage}
                        musicStereoWidth={musicStereoWidth}
                        setMusicStereoWidth={setMusicStereoWidth}
                        musicReverbAmount={musicReverbAmount}
                        musicReverbRoom={musicReverbRoom}
                        musicEqCurve={musicEqCurve}
                        setMusicEqCurve={setMusicEqCurve}
                        soundstagePreferences={soundstagePreferences}
                        changeSoundstages={changeSoundstages}
                        allowRemoteImages={allowRemoteImages}
                        onAllowRemoteImagesChange={handleAllowRemoteImagesChange}
                        spellCheckDictionaries={spellCheckDictionaries}
                        setSpellCheckDictionaries={setSpellCheckDictionaries}
                        typingTrailSettings={typingTrailSettings}
                        setTypingTrailSettings={setTypingTrailSettings}
                        speedReadingSettings={speedReadingSettings}
                        setSpeedReadingSettings={setSpeedReadingSettings}
                        beatSettings={beatSettings}
                        visualizer={visualizer}
                        setVisualizer={setVisualizer}
                        visualizerPresetPreferences={visualizerPresetPreferences}
                        onVisualizerPresetPreferencesChange={setVisualizerPresetPreferences}
                        visualizerColors={visualizerColors}
                        setVisualizerColors={setVisualizerColors}
                        setBeatSettings={setBeatSettings}
                        borderRadiusRegularPx={borderRadiusRegularPx}
                        setBorderRadiusRegularPx={setBorderRadiusRegularPx}
                        spacingRegularPx={spacingRegularPx}
                        setSpacingRegularPx={setSpacingRegularPx}
                        borderAlphaPercent={borderAlphaPercent}
                        setBorderAlphaPercent={setBorderAlphaPercent}
                        boxShadowAlphaPercent={boxShadowAlphaPercent}
                        setBoxShadowAlphaPercent={setBoxShadowAlphaPercent}
                        editorGlyphPaddingPx={editorGlyphPaddingPx}
                        setEditorGlyphPaddingPx={setEditorGlyphPaddingPx}
                        importNotes={importNotes}
                        importRenamesExisting={importRenamesExisting}
                        onImportRenamesExistingChange={setImportRenamesExisting}
                        backupDatabase={backupDatabase}
                        exportLayoutsTdl={exportLayoutsTdl}
                        importLayoutsTdl={importLayoutsTdl}
                        adventureSettings={adventureSettings}
                        setAdventureSettings={setAdventureSettings}
                        setAdventureTrueMode={setAdventureTrueMode}
                        adventureTrueModeWouldWipe={adventureTrueModeWouldWipe}
                        clearAppState={clearPersistedAppState}
                        clearAppStatePrimed={clearAppStatePrimed}
                        customCursorDotColor={customCursorDotColor}
                        customCursorCenterColor={customCursorCenterColor}
                        customCursorTrailColor={customCursorTrailColor}
                        customCursorDotCount={customCursorDotCount}
                        setCustomCursorDotCount={setCustomCursorDotCount}
                        customCursorRadiusPx={customCursorRadiusPx}
                        setCustomCursorRadiusPx={setCustomCursorRadiusPx}
                        customCursorSpinHz={customCursorSpinHz}
                        setCustomCursorSpinHz={setCustomCursorSpinHz}
                        customCursorTrailThicknessPx={customCursorTrailThicknessPx}
                        setCustomCursorTrailThicknessPx={setCustomCursorTrailThicknessPx}
                        customCursorTrailFadeMs={customCursorTrailFadeMs}
                        setCustomCursorTrailFadeMs={setCustomCursorTrailFadeMs}
                        customCursorDotSizePx={customCursorDotSizePx}
                        setCustomCursorDotSizePx={setCustomCursorDotSizePx}
                        customCursorCenterSizePx={customCursorCenterSizePx}
                        setCustomCursorCenterSizePx={setCustomCursorCenterSizePx}
                        customCursorHaloColor={customCursorHaloColor}
                        customCursorHaloRadiusPx={customCursorHaloRadiusPx}
                        setCustomCursorHaloRadiusPx={setCustomCursorHaloRadiusPx}
                        customCursorHaloFalloff={customCursorHaloFalloff}
                        setCustomCursorHaloFalloff={setCustomCursorHaloFalloff}
                        customCursorPulseMagnitude={customCursorPulseMagnitude}
                        setCustomCursorPulseMagnitude={setCustomCursorPulseMagnitude}
                        customCursorPulseHz={customCursorPulseHz}
                        setCustomCursorPulseHz={setCustomCursorPulseHz}
                        customCursorClickRamp={customCursorClickRamp}
                        setCustomCursorClickRamp={setCustomCursorClickRamp}
                        customCursorClickSkew={customCursorClickSkew}
                        setCustomCursorClickSkew={setCustomCursorClickSkew}
                        customCursorClickSpeedX={customCursorClickSpeedX}
                        setCustomCursorClickSpeedX={setCustomCursorClickSpeedX}
                        customCursorClickMaxSpeed={customCursorClickMaxSpeed}
                        setCustomCursorClickMaxSpeed={setCustomCursorClickMaxSpeed}
                        customCursorClickMinHoldMs={customCursorClickMinHoldMs}
                        setCustomCursorClickMinHoldMs={setCustomCursorClickMinHoldMs}
                        customCursorClickBalance={customCursorClickBalance}
                        setCustomCursorClickBalance={setCustomCursorClickBalance}
                        caretSizeDeviationPx={caretSizeDeviationPx}
                        setCaretSizeDeviationPx={setCaretSizeDeviationPx}
                        caretOutlineWidthPx={caretOutlineWidthPx}
                        setCaretOutlineWidthPx={setCaretOutlineWidthPx}
                        caretOutlineColor={caretOutlineColor}
                        caretHaloSpreadPx={caretHaloSpreadPx}
                        setCaretHaloSpreadPx={setCaretHaloSpreadPx}
                        caretHaloBlurPx={caretHaloBlurPx}
                        setCaretHaloBlurPx={setCaretHaloBlurPx}
                        caretHaloColor={caretHaloColor}
                        flashing={flashing}
                        editFlashShape={editFlashShape}
                        setFlashMatching={setFlashMatching}
                        flashShapePreferences={flashShapePreferences}
                        onFlashShapePreferencesChange={setFlashShapePreferences}
                        tooltipSettings={tooltipSettings}
                        onTooltipSettingsChange={setTooltipSettings}
                      />
                    ) : (
                      <div
                        className={`notes-list tree-view thockdown-custom-scrollbar${hasDateFilter ? ' is-filtered' : ''}`}
                        ref={setSidebarTreeScrollerEl}
                      >
                        <CategoryTreeView
                          groups={sidebarMode === 'category' ? categoryTree : archiveTree}
                          activeNoteId={activeSection?.menuIdentityNoteId ?? null}
                          persistedUnfoldedPrimary={sidebarMode === 'category' ? categoryUnfoldedPrimary : archiveUnfoldedPrimary}
                          persistedUnfoldedSecondary={sidebarMode === 'category' ? categoryUnfoldedSecondary : archiveUnfoldedSecondary}
                          onCollapseChange={sidebarMode === 'category' ? handleCategoryCollapseChange : handleArchiveCollapseChange}
                          onSelect={handleSelectNote}
                          actions={noteRowActions}
                          archivedChaptersByParentId={sidebarMode === 'archive' ? archivedChaptersByParentId : undefined}
                        />
                      </div>
                    )}
              </SidebarFrame>

            </aside>
            ) : null}

            {isSidebarShown ? (
            <div
              className="grid-divider divider-sidebar"
              style={{ gridArea: 'd-sidebar' }}
            />) : null}

            <section
              className={`window-controls-grid${windowIsCollapsed ? ' is-collapsed' : ''}`}
              ref={windowControlsGridRef}
              style={{ gridArea: 'window_control' }}
              aria-label="Window controls grid"
            >

              <AudioControls
                isVisualizerMode={isVisualizerMode}
                onToggleVisualizer={toggleVisualizerMode}
                volume={runEntry !== null ? runEntry.mix.music : musicVolume}
                onVolumeChange={setMusicVolume}
                isMuted={musicMuted}
                onMutedChange={setMusicMuted}
                reverbAmount={playedSoundstage.reverb}
                onReverbAmountChange={setMusicReverbAmount}
                reverbRoom={playedSoundstage.size}
                onReverbRoomChange={setMusicReverbRoom}
                isReverbBypassed={runEntry === null && musicReverbBypassed}
                onReverbBypassedChange={setMusicReverbBypassed}
                activeSlots={musicActiveSlots}
                onActiveSlotsChange={setMusicActiveSlots}
                musicSets={musicSets}
                onMusicSetsChange={setMusicSets}
                poolFilter={musicPoolFilter}
                onPoolFilterChange={setMusicPoolFilter}
                poolTags={musicPoolTags}
                onPoolTagsChange={setMusicPoolTags}
                libraryChoice={musicLibraryChoice}
                onLibraryChoiceChange={setMusicLibraryChoice}
                playMode={musicPlayMode}
                onPlayModeChange={setMusicPlayMode}
                playOrder={musicPlayOrder}
                musicChannel={musicChannel}
                onMusicChannelChange={setMusicChannel}
                soundscapePreferences={soundscapePreferences}
                onSoundscapePreferencesChange={setSoundscapePreferences}
                initialSongId={musicRestoreSongId}
                initialPositionSec={musicRestorePositionSec}
                initialWasPlaying={musicRestoreWasPlaying}
                playbackStateRef={musicPlaybackRef}
                onPlaybackStateChange={queueActiveAppStateSave}
                soundscapeChannel={soundscapeChannel}
                scheduleHeard={runEntry !== null}
                scheduleEntryId={runEntry?.id ?? null}
                scheduleSetId={runSetId}
                settingGlideSec={stageGlideRef.current.glideSec}
                onScheduleOff={switchScheduleOff}
                onSoundscapeChannelChange={setSoundscapeChannel}
                onOpenDashboard={openSoundkeeperDashboard}
              />

              <div className="window-controls window-controls-right" aria-label="Window controls right">
                <div className="window-minimize-split" role="group" aria-label="Mini mode and minimize controls">
                  <button
                    type="button"
                    className="window-control-btn btn-icon window-minimize-split-btn mini-mode"
                    data-tooltip={windowIsCollapsed ? 'Exit mini mode' : 'Enter mini mode'}
                    aria-label={windowIsCollapsed ? 'Exit mini mode' : 'Enter mini mode'}
                    onClick={handleWindowUtilityCollapseToggle}
                  >
                    <span
                      className={windowIsCollapsed ? 'diagonal-arrow-glyph fa-solid fa-up-right-and-down-left-from-center' : 'fa-solid fa-caret-up'}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    className="window-control-btn btn-icon window-minimize-split-btn minimize"
                    data-tooltip="Minimize"
                    aria-label="Minimize window"
                    onClick={handleWindowMinimize}
                  >
                    <span className="fa-solid fa-caret-down" aria-hidden="true" />
                  </button>
                </div>
                <div className="window-maximize-split" role="group" aria-label="User guide and maximize controls">
                  {/* Top slot: the User Guide TOGGLE. Deliberately not the
                      escape-hold panel's own User Guide cell, which opens the
                      guide into the slot it was invoked from -- a lit toggle
                      must always go out when pressed, wherever the guide is. Took over the
                      slot double size vacated when it moved to the display-modes
                      split button; maximize/restore moved down to the bottom arm. */}
                  <button
                    type="button"
                    // Lit from what the SLOTS report they are showing, never
                    // from the overlay record: a record that has gone stale
                    // must not be able to light a toggle over a view that is
                    // not there. That inversion is the whole of
                    // shared/slotOverlay.ts.
                    className={`window-control-btn btn-icon window-maximize-split-btn help-guide${guideSectionId || adventureSectionId ? ' is-active' : ''}`}
                    data-tooltip={
                      adventureSectionId
                        ? 'Leave the adventure'
                        : guideSectionId
                        ? encodeTooltip({ intention: 'Close the User Guide', shortcut: 'userGuide', gestures: [{ press: 'right', intention: 'An adventure' }] })
                        : encodeTooltip({ intention: 'User Guide', shortcut: 'userGuide', gestures: [{ press: 'right', intention: 'An adventure' }] })
                    }
                    aria-label={
                      adventureSectionId
                        ? 'Leave the adventure'
                        : guideSectionId
                        ? 'Close the User Guide'
                        : 'Open the User Guide'
                    }
                    aria-pressed={guideSectionId !== null || adventureSectionId !== null}
                    onClick={() => void handleHelpGuideToggle()}
                    data-secondary-press="action"
                    onContextMenu={(event) => {
                      event.preventDefault()
                      void handleHelpGuideContextMenu()
                    }}
                  >
                    {/* The one control, two things: lit and a mortarboard for
                        the guide, lit and a flame for the adventure. Same
                        button, because they are the same promise -- a lit
                        toggle goes out when pressed, whichever press lit
                        it. */}
                    <span className={adventureSectionId ? 'fa-solid fa-fire' : 'fa-solid fa-graduation-cap'} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="window-control-btn btn-icon window-maximize-split-btn maximize"
                    data-tooltip={windowIsMaximized ? 'Restore' : 'Maximize'}
                    aria-label={windowIsMaximized ? 'Restore window' : 'Maximize window'}
                    onClick={handleWindowToggleMaximize}
                  >
                    <span
                      className={`diagonal-arrow-glyph fa-solid ${windowIsMaximized ? 'fa-down-left-and-up-right-to-center' : 'fa-up-right-and-down-left-from-center'}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
                <button
                  type="button"
                  className="window-control-btn btn-icon close-btn"
                  data-tooltip="Close"
                  aria-label="Close window"
                  onClick={handleWindowClose}
                >
                  <span className="fa-solid fa-dove" aria-hidden="true" />
                </button>
              </div>
            </section>

            <EditorToolbar
              isPreviewMode={activeSection?.isPreviewMode ?? false}
              isForcedPreview={activeSection?.isForcedPreviewNote ?? false}
              activeNoteId={activeSection?.activeNoteId ?? null}
              toggleRenderViewMode={() => { if (!activeSection?.isForcedPreviewNote) void getActiveSection()?.toggleRenderViewMode() }}
              isSpellCheckOn={features.spellCheck}
              toggleSpellCheck={toggleSpellCheck}
              isDoubleSizeMode={isDoubleSizeMode}
              isDoubleSizeAvailable={isDoubleSizeAvailable}
              handleToggleDoubleSizeMode={handleToggleDoubleSizeMode}
              activeDecorationFormats={activeSection?.activeDecorationFormats ?? EMPTY_DECORATION_FORMATS}
              activeHeadingLevel={activeSection?.activeHeadingLevel ?? 0}
              isChecklistActive={activeSection?.isChecklistActive ?? false}
              isBulletedListActive={activeSection?.isBulletedListActive ?? false}
              isNumberedListActive={activeSection?.isNumberedListActive ?? false}
              isBlockquoteActive={activeSection?.isBlockquoteActive ?? false}
              isCodeBlockActive={activeSection?.isCodeBlockActive ?? false}
              isInlineCodeActive={activeSection?.isInlineCodeActive ?? false}
              isTableOfContentsActive={activeSection?.isTableOfContentsActive ?? false}
              isTableActive={activeSection?.isTableActive ?? false}
              applyTextDecoration={(...args) => getActiveSection()?.applyTextDecoration(...args)}
              applyHeading={(...args) => getActiveSection()?.applyHeading(...args)}
              toggleCurrentLineHeading={() => getActiveSection()?.toggleCurrentLineHeading()}
              toggleBulletedList={() => getActiveSection()?.toggleBulletedList()}
              toggleNumberedList={() => getActiveSection()?.toggleNumberedList()}
              toggleChecklistList={() => getActiveSection()?.toggleChecklistList()}
              toggleBlockquote={() => getActiveSection()?.toggleBlockquote()}
              applyLink={() => getActiveSection()?.applyLink()}
              insertImagePlaceholder={() => getActiveSection()?.insertImagePlaceholder()}
              showImageLibrary={showImageLibrary}
              applyAnchor={() => getActiveSection()?.applyAnchor()}
              applyInlineCode={() => getActiveSection()?.applyInlineCode()}
              applyCodeBlock={() => getActiveSection()?.applyCodeBlock()}
              insertHorizontalRule={() => getActiveSection()?.insertHorizontalRule()}
              applyTable={() => getActiveSection()?.applyTable()}
              toggleTableOfContents={() => getActiveSection()?.toggleTableOfContents()}
            />

            <div className="editor-sections-row">
              {editorSections.map((entry, index) => (
              <Fragment key={entry.id}>
                {index > 0 ? (
                  <div
                    className="editor-section-divider"
                    onPointerDown={handleDividerPointerDown(editorSections[index - 1].id, entry.id)}
                    data-secondary-press="action"
                    onContextMenu={handleDividerContextMenu(editorSections[index - 1].id, entry.id)}
                    data-tooltip="Resize slots"
                  />
                ) : null}
                <div
                  className={`editor-section-slot${isImmersiveMode && entry.id !== activeSectionId ? ' is-immersive-hidden' : ''}`}
                  data-section-id={entry.id}
                  style={{ flexGrow: 0, flexShrink: 0, flexBasis: `${sectionSlotWidthsPx.get(entry.id) ?? 0}px` }}
                  ref={(el) => {
                    if (el) {
                      sectionSlotElByIdRef.current.set(entry.id, el)
                    } else {
                      sectionSlotElByIdRef.current.delete(entry.id)
                    }
                  }}
                >
                <EditorSection
                  sectionId={entry.id}
                  isLeftmostSlot={index === 0}
                  canCreateSlot={canCreateSlot}
                  onCreateSlot={() => void handleCreateSlot(entry.position ?? index, entry.id)}
                  onCloseSlot={() => void handleCloseSlot(entry.id)}
                  onCloseSlotLeft={index > 0
                    ? () => void handleCloseSlotLeft(entry.id, editorSections[index - 1].id)
                    : null}
                  onClearSection={() => void handleClearSection(entry.id)}
                  sectionName={entry.name}
                  onRenameSection={(name) => void handleRenameSection(entry.id, name)}
                  onFetchSwapCandidates={() => handleFetchSwapCandidates(entry.id)}
                  onSwapSection={(incomingSectionId) => void handleSwapSection(entry.id, incomingSectionId)}
                  onDeleteSection={(id) => void handleDeleteSection(id)}
                  unpinNoteFromSection={unpinNoteFromSection}
                  noteDocuments={noteDocuments}
                  markSectionActive={markSectionActive}
                  isSidebarVisible={isSidebarShown}
                  toggleSidebarVisible={toggleSidebarVisible}
                  persistenceReady={persistenceReady}
                  notes={notes}
                  setNotes={setNotes}
                  readNoteContent={readNoteContent}
                  notesRef={notesRef}
                  activeSectionId={activeSectionId}
                  // The section derives what its own slot is showing from the
                  // record plus its own active note, and reports it back. No
                  // "no longer shown" callbacks: a slot that has moved on
                  // simply reports `note`, and every consumer reads that.
                  slotOverlay={slotOverlay}
                  reportSlotOccupancy={reportSlotOccupancy}
                  onCloseSlotOverlay={() => void closeOverlay()}
                  onDockUndockedNote={() => {
                    setSlotOverlay(null)
                    persistMenuStateNow({ slotOverlay: null })
                  }}
                  onDockUndockedNoteIntoSection={(candidateId) => void handleDockUndockedNoteIntoSection(candidateId)}
                  onSetAsideUndockedNote={() => void handleSetAsideUndockedNote()}
                  registerSectionHandle={registerSectionHandle}
                  reportSectionHandle={reportSectionHandle}
                  externalNoteOriginalTextByIdRef={externalNoteOriginalTextByIdRef}
                  queueAppStateSaveStable={queueAppStateSaveStable}
                  updateActiveNoteTitlePreviewStable={updateActiveNoteTitlePreviewStable}
                  saveSelectedNoteState={saveSelectedNoteState}
                  refreshNotes={refreshNotes}
                  noteTransitionLockRef={noteTransitionLockRef}
                  updateNoteAssignedId={updateNoteAssignedId}
                  recordLastAnchor={recordLastAnchor}
                  getLinkTargetPrefill={getLinkTargetPrefill}
                  restoredTabBarMode={restoredTabBarMode}
                  chapterBarModeRef={chapterBarModeRef}
                  sidebarMode={sidebarMode}
                  restoredDocumentFindCaseSensitive={restoredDocumentFindCaseSensitive}
                  onDocumentFindOptionsChange={setDocumentFindOptions}
                  restoredDocumentFindWholeWord={restoredDocumentFindWholeWord}
                  editorRuntimeMetrics={editorRuntimeMetrics}
                  noteSizeThresholdBlocks={noteSizeThresholdBlocks}
                  forceCharacterScrollbarThumb={forceCharacterScrollbarThumb}
                  viewStyle={viewStyle}
                  viewFontSize={viewFontSize}
                  viewSpacing={viewSpacing}
                  viewLetterSpacingEm={viewLetterSpacingEm}
                  editorFontFamily={editorFontFamily}
                  visualizerFont={visualizerFont}
                  editorFontLoadVersion={editorFontLoadVersion}
                  spellCheckEnabled={spellCheckEnabled}
                  highlightSearchColor={highlightColors.search}
                  isEscapeHoldPanelOpen={isEscapeRingUp}
                  onEscapeHoldPanelClose={handleEscapeHoldPanelClose}
                  onEscapeHoldCreateNote={createNote}
                  onEscapeHoldCreateChapter={async () => { await getActiveSection()?.handleCreateChapter() }}
                  onEscapeHoldExportPdf={handleExportPdf}
                  onEscapeHoldExportMd={handleExportMd}
                  onEscapeHoldOpenHelp={() => void handleHelpModeOpen()}
                  escapeMenu={escapeMenuForSection(entry.id)}
                  isExportingPdf={isExportingPdf}
                  isExportingMd={isExportingMd}
                  borderRadiusRegularPx={borderRadiusRegularPx}
                  spacingRegularPx={spacingRegularPx}
                  caretSizeDeviationPx={caretSizeDeviationPx}
                  showLineNumbers={reviewGutterVisibleBySection[entry.id] ?? false}
                  showReviewFlags={reviewFlagsVisibleBySection[entry.id] ?? false}
                  emptySceneStep={emptySceneStepBySection[entry.id] ?? 0}
                  onEmptySceneStep={(delta) => handleEmptySceneStep(entry.id, delta)}
                  isImmersiveMode={isImmersiveMode}
                  isVisualizerMode={isVisualizerMode && entry.id === activeSectionId}
                  onExitVisualizer={toggleVisualizerMode}
                  onToggleReviewGutter={() => handleToggleReviewGutter(entry.id)}
                  onToggleReviewFlags={() => handleToggleReviewFlags(entry.id)}
                />
                </div>
              </Fragment>
              ))}
            </div>
          </div>
        </div>
        {isShortcutReferenceOpen ? (
          <ShortcutReference
            surfaceVariables={{
              ...theme.shellVariables,
              '--texture-sidebar-content': textureVariables['--texture-sidebar-content'],
              '--texture-sidebar-content-tint': textureVariables['--texture-sidebar-content-tint'],
              '--backdrop-texture': textureVariables['--backdrop-texture'],
            }}
          />
        ) : null}
        <ThemeInvertOverlay theme={theme} />
        <ImageCorrectionFilter theme={theme} />
      </div>
      <ThemeColorizeOverlay theme={theme} />
      {/* Mounted once, app-wide -- not scoped to the editor. See that
          component's own doc comment for why it's a sibling of
          .app-saturate-wrapper (not nested inside it) and how it tracks the
          pointer/hides the native cursor across the whole app instead of
          just one part of it. */}
      {customCursorSettings.enabled ? <MouseCursorOverlay settings={customCursorSettings} filterInvert={filterInvert} /> : null}
    </div>
  )
}

export default App
