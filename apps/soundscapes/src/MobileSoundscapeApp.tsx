/**
 * The whole mobile app: the desktop soundscape panel, plus what the desktop
 * keeps elsewhere -- the on/off switch and master volume (on the audio bar's
 * soundscape button there), export and import (the options panel's quick
 * actions there), and a clip of the current soundscape, which the desktop
 * does not have.
 *
 * As on the desktop (App.tsx), the engine follows the preferences state and
 * nothing else. The native session (backgroundAudioHost.ts) is driven by the
 * engine while this page runs; its notification and lock-screen controls
 * drive it while the page is paused, and the page FOLLOWS them through the
 * same preferences state on its return (followSession), so those controls
 * are more controls, not a second path to the engine.
 */
import { logPlayback } from './playbackLog'
import { resumeDebugLogs } from './debugLogs'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { readScreenCorner } from './display'
import { useDisplayMode, useWideScreen } from './useDisplayMode'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { useNowPlaying } from '@thockdown/visualizer/sound/useNowPlaying'
import { useOutputDevice } from '@thockdown/visualizer/sound/outputDevice'
import { useSoundscapeEditor } from '@thockdown/soundscape/soundscapePreview'
import { useSongPreview } from '@thockdown/visualizer/library/useSongPreview'
import { useNativeSongPreview } from './nativeSongPreview'
import { songUrl } from './nativeMusicListening'
import { soundscapeConfiguration, soundscapeEngine } from '@thockdown/soundscape/SoundscapeEngine'
import { volumeGain } from '@thockdown/audio/volumeLaw'
import { timerEndFadeSec } from '@thockdown/audio/fades'
import { sessionHeard, setSoundscapeVisualsHeardGain } from './nativeSoundscapeVisuals'
import { resumedOutputContext } from '@thockdown/soundscape/audioOutputBus'
import {
  activeSoundscape,
  moveSoundscapePreset,
  setSoundscapeIcon,
  orderedSoundscapePresets,
  soundscapePresets,
  type SoundscapePreferences,
  type SoundscapePreset,
  applySoundscapePreset,
} from '@thockdown/soundscape/soundscape'
import { exportSoundscapes, importSoundscapes } from '@thockdown/soundscape/soundscapeFileActions'
import {
  DARK_FACTORY_PRESETS,
  DARK_PRESET_ICONS,
  DARK_PRESET_THEMES,
  LIGHT_FACTORY_PRESETS,
  LIGHT_PRESET_ICONS,
  LIGHT_PRESET_THEMES,
} from '@thockdown/look/presets'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { installScrollTrackTokens } from '@thockdown/interaction/scrollTrackGeometry'
import { roundUiFontScale, uiScaleFactor, UI_FONT_SCALE_MAX, UI_FONT_SCALE_MIN, UI_FONT_SCALE_STEP } from '@thockdown/look/uiFontScale'
import { caretVariables } from '@thockdown/look/caretSettings'
import { applyDocumentTheme, themeFrame } from '@thockdown/look/loadoutTheme'
import { ImageCorrectionFilter, ThemeColorizeOverlay, ThemeGlazeLayers, ThemeInvertOverlay } from '@thockdown/look/ThemeLayers'
import { nativeSoundscape, type RegularMode, type SessionEntry, type SessionState, type SoundSource } from './backgroundAudioHost'
import { nativePlayback } from './playbackMode'
import { reportFirstFrame, styleSystemBars } from './launchHandover'
import {
  CLIP_MINUTES,
  loadClipMinutes,
  loadLook,
  loadPreferences,
  loadSchedule,
  loadTimer,
  saveClipMinutes,
  saveLook,
  saveSchedule,
  saveTimer,
  savePreferences,
  type MobileLook,
  loadUiFontScale,
  loadUiFontStyle,
  saveUiFontStyle,
  saveUiFontScale,
  DEFAULT_PHONE_UI_FONT_SCALE,
} from './preferencesStore'
import { currentEntryId, currentSoundscapeName, followSession, sessionEntries } from './sessionEntries'
import { musicScheduleEvents, needsDeviceVolume, withKnownSoundscapes, scheduleEvents, withDeviceVolume, type Schedule } from '@thockdown/visualizer/schedule/schedule'
import { ScheduleDock, ScheduleRows } from '@thockdown/visualizer/schedule/ScheduleRows'
import { activeTimerSeconds, remainingText, type TimerSettings } from '@thockdown/visualizer/schedule/timer'
import { TimerPicker } from '@thockdown/visualizer/schedule/TimerPicker'
import { PresetMark } from '@thockdown/interaction/PresetMark'
import { presetsOf, selectPreset } from '@thockdown/interaction/presetList'
import { VisualizerGlaze } from '@thockdown/visualizer/visualizer/VisualizerGlaze'
import { DragLayer } from '@thockdown/interaction/DragLayer'
import { prepareLookTextures } from '@thockdown/look/textures/textureStore'
import { usePublishLayoutScene } from '@thockdown/visualizer/shared/publishLayoutScene'
import { lookTextureRequests, useLookTextures } from '@thockdown/look/textures/useLookTextures'
import { InfoBar } from '@thockdown/visualizer/soundkeeper/InfoBar'
import { useNumberKeysField } from '@thockdown/interaction/numberKeysRegister'
import { guideSectionOf } from './guideText'
import { UserGuide } from './UserGuide'
import { KeyboardDock } from './thumbKeyboard/KeyboardDock'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { FactoryKeyboards } from './thumbKeyboard/KeyboardPresetBars'
import { KeyboardSettings } from './thumbKeyboard/KeyboardSettings'
import { NotesList, NotesListDock } from './NotesList'
import { DockFrame } from './noteDock'
import { DocumentVersions, EditorDock, LibraryDock, LibraryList, NoteContents, ReaderDock, type NoteDockProps } from './NotesTab'
import { createNote, hasChapters, keepNoteView, leaveNote, openLast, refreshNotes, reloadOpenNote, saveUnsaved, setKeyboardShown, setSpeedReading, showLibrarySection, showSection, showShelf, setReportedCorner, useNotes } from './noteStore'
import { DOCK_TOP_ROW_SLOTS } from '@thockdown/visualizer/soundkeeper/dockGrid'
import { DashboardDock, type PlayPresetRow, DashboardSets, DashboardSoundscapes, CountdownDock } from '@thockdown/visualizer/soundkeeper/Dashboard'
import type { DockChoice } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { PresetDock, PresetGrid, PresetIconPicker } from '@thockdown/interaction/PresetListControls'
import { FACTORY_SOUNDSTAGE_IDS, NEUTRAL_SOUNDSTAGE, SOUNDSTAGE_KIND, withActiveSoundstage } from '@thockdown/visualizer/shared/soundstages'
import { SoundscapeControls } from '@thockdown/soundscape/SoundscapeOptions'
import { SoundscapeDock } from '@thockdown/soundscape/SoundscapeDock'
import { IconPickerGrid } from '@thockdown/interaction/iconPicker/IconPicker'
import { useConnectedKeyboard } from './connectedKeyboard'
import { leaveTypedField, useTypedField } from './typedField'
import { FieldKeyboard } from './thumbKeyboard/FieldKeyboard'
import { PageScrollbar } from './PageScrollbar'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { armHold, HOLD_CONFIRM_MS, onPressLeave } from '@thockdown/interaction/holdTiming'
import { installSoundscapeFiles } from './soundscapeFiles'
import { createRestingWrite, watchPresses } from './restingWrite'
import { useStepDrag } from './useStepDrag'
// Its stylesheets stay in the launch bundle, in the order the scene imported them: the glaze on every tab reads them.
import '@thockdown/visualizer/beat/beatLayers.css'
import '@thockdown/visualizer/visualizer/visualizer.css'
// The visualizer's scene is not parsed at launch: it is fetched once the app
// has drawn and gone idle, so opening it later finds it already loaded.
const loadVisualizerPage = () => import('./VisualizerPage')
const MobileQuest = lazy(() => import('./MobileQuest'))
// The Reader, with its fonts and the Markdown parser, and the Editor: fetched when one of their tabs first shows.
const loadMobileReader = () => import('./MobileReader')
const MobileReader = lazy(loadMobileReader)
const loadMobileEditor = () => import('./MobileEditor')
const MobileEditor = lazy(loadMobileEditor)
const VisualizerPage = lazy(() => loadVisualizerPage().then((module) => ({ default: module.VisualizerPage })))
const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1000))
idle(() => { void loadVisualizerPage() })
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { MusicLibraryDock, MusicLibraryPanel, MusicSetIconPicker } from '@thockdown/visualizer/library/MusicLibraryPanel'
import { closeIconPick, isPickingIconFor, readIconPick, setIconPickQuery, subscribeIconPick, toggleIconPick } from '@thockdown/interaction/iconPicker/iconPick'
import { DEFAULT_MUSIC_SET_LIST_GROUPING, type MusicSetListGrouping } from '@thockdown/visualizer/shared/musicSetList'
import { FactoryLayouts, LayoutBar, LibrarySections, MobileSectionRow, MobileTabSelector, NoteSections, OpenTitle, OptionsPage } from './MobileTabs'
import type { FontControlsProps } from '@thockdown/interaction/FontControls'
import { resolveUiFontFamily, UI_FONT_OPTIONS, type UiFontKey } from '@thockdown/look/uiTypography'
import { FRAME_TURNS, frameTurnClass, setFrameTurn, type FrameTurn } from '@thockdown/interaction/screenFrame'
import { VisualizerOrientationPicker } from './VisualizerOrientationPicker'
import { subscribeLaunchTarget } from './launchTarget'
import { SoundstagesDock, SoundstagesTab } from '@thockdown/visualizer/soundstage/SoundstagesTab'
import { loadSoundstages, saveSoundstages } from './soundstageStore'
import { activeSoundstage } from '@thockdown/visualizer/shared/soundstages'
import { publishSoundstageControls, soundstageControlsFor, steppedSoundstagePreferences } from '@thockdown/visualizer/sound/soundstageControls'
import { isNoteTab, loadNoteTab, loadTab, primaryTabOf, saveTab, type MobileTab, type NoteTab } from './mobileTabList'
import { musicStageOf, nativeMusic, type CarSettings } from './nativeMusic'
import { followCarVolume, setMusicStage, startMobileMusicPlayer } from './mobileMusicPlayer'
import { installMixSoundscape, mixHeard, toggleMix } from '@thockdown/visualizer/sound/mixTransport'
import { cueTrackerHit } from '@thockdown/visualizer/sound/musicBeat'
import type { OrbGestures } from '@thockdown/visualizer/visualizer/orbGestures'
import type { TwoFingerGestures } from '@thockdown/visualizer/visualizer/twoFingerGestures'
import { loadBeatSettings, loadVisualizerDouble, loadVisualizerFont, loadVisualizerOrientation, loadVisualizerState, saveBeatSettings, saveVisualizerDouble, saveVisualizerFont, saveVisualizerOrientation, saveVisualizerState } from './visualizerStore'
import { clampVisualizerFontSizePx, DEFAULT_VISUALIZER_FONT } from '@thockdown/visualizer/shared/visualizerFont'
import { VisualizerFontControls } from '@thockdown/visualizer/visualizer/VisualizerFontControls'
import { monoFontFamily } from '@thockdown/visualizer/visualizer/visualizerFonts'
import { editVisualizerState, NEUTRAL_VISUALIZER_PRESET, shownVisualizer, VISUALIZER_PRESET_KIND, type VisualizerPresetPreferences } from '@thockdown/visualizer/shared/visualizerPresets'
import type { VisualizerSettings } from '@thockdown/look/visualizer'
import { VisualizerSceneControls } from '@thockdown/visualizer/visualizer/VisualizerSceneControls'
import { BeatDelayControl, BeatSignalControls, ThumperControls } from '@thockdown/visualizer/beat/BeatDetectionControls'
import { BeatLoopCalibration } from '@thockdown/visualizer/beat/BeatLoopCalibration'
import { LOOP_03 } from '@thockdown/visualizer/beat/beatLoops'
import { createNativeBeatLoopPlayer } from './nativeBeatLoop'
import { useSelectorReorder } from '@thockdown/interaction/useSelectorReorder'
import { PoolSongList } from '@thockdown/visualizer/library/PoolSongList'
import { readDashboardPage, readDockFolds, setDockFolds, showDashboardPage, subscribeDashboardPage } from '@thockdown/visualizer/soundkeeper/dashboardPage'
import { phonePlayPresets } from './playPresets'
import { OutputPicker } from '@thockdown/visualizer/soundkeeper/OutputPicker'
import { PoolTagPicker, SongTagEditor } from '@thockdown/visualizer/library/SongTagsPage'
import { closeSongTags, readSongTagsEdit, subscribeSongTagsEdit } from '@thockdown/visualizer/library/songTagsEdit'

installSoundscapeFiles()
watchPresses(window)

/** What the page stores and hands the native session, each once a drag rests (restingWrite.ts); what plays follows every step. */
const restingWrites = {
  savePreferences: createRestingWrite(),
  publish: createRestingWrite(),
  saveSchedule: createRestingWrite(),
  setSchedule: createRestingWrite(),
  saveSoundstages: createRestingWrite(),
  setStageCycle: createRestingWrite(),
}

// The beat delay calibration plays its loop natively, where the music plays (nativeBeatLoop.ts); there is none in a browser.
const beatLoopPlayer = nativeMusic ? createNativeBeatLoopPlayer(nativeMusic) : null
/**
 * The phone ships ONE loop, AAC at 128 kbps (ffmpeg -i 03.wav -c:a aac -b:a
 * 128k -movflags +faststart 03.m4a; it decodes to the WAV's exact length and
 * alignment): the desktop steps through seven with a right press, which a
 * finger has no counterpart for, and seven would be most of the app's size.
 * Loop 03 is the plainest to judge by: sparse, straight hits on a slow bar,
 * so no hit can be mistaken for its neighbour.
 */
const BEAT_LOOPS = [{ ...LOOP_03, url: new URL('./assets/loops/03.m4a', import.meta.url).href }]

const PRESETS = { light: LIGHT_FACTORY_PRESETS, dark: DARK_FACTORY_PRESETS }
const PRESET_ICONS = { light: LIGHT_PRESET_ICONS, dark: DARK_PRESET_ICONS }
const PRESET_NAMES = { light: LIGHT_PRESET_THEMES, dark: DARK_PRESET_THEMES }


/** A clip length as the button shows it: 5m, 1h. */

function clipLengthLabel(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`
}

/** The name a clip of the current soundscape is saved under. */
function clipName(preferences: SoundscapePreferences, minutes: number): string {
  return `${activeSoundscape(preferences).name} - ${minutes} min`.replace(/[^\w .-]+/g, '')
}

/** Android Auto's timer setting (seconds, negative while off) over the stored timer. */
function carTimer(timer: TimerSettings, seconds: number): TimerSettings {
  return { ...timer, seconds: Math.abs(seconds) || timer.seconds, enabled: seconds > 0 }
}

export function MobileSoundscapeApp({ car = {} }: { car?: CarSettings }) {
  // Regular mode starts STOPPED: closing the app stops it (the session's
  // rule), so a stored `enabled` describes a session that no longer exists.
  // A session that outlived this page says otherwise when asked (getState).
  const [preferences, setPreferences] = useState<SoundscapePreferences>(() => ({ ...loadPreferences(), ...(car.ambience === undefined ? {} : { masterVolume: car.ambience / 100 }), enabled: false }))
  const [regular, setRegular] = useState<RegularMode>('stopped')
  const [source, setSource] = useState<SoundSource>('none')
  // The look is one of the desktop's factory visual presets, drawn through
  // the same shared theme code the desktop uses (packages/look/loadoutTheme.ts).
  const [look, setLook] = useState<MobileLook>(loadLook)
  const loadout = PRESETS[look.mode][look.preset[look.mode]]
  const theme = useMemo(() => themeFrame(loadout, { isPreviewMode: false }), [loadout])
  // The layout's textures, generated from its materials as on the desktop
  // (@thockdown/look/textures), on the shell beside the theme's variables.
  const textureVariables = useLookTextures(loadout.textureMaterials, true)
  // The layout's box bevel and invert, which the grids and the visualizer
  // read beyond its CSS variables, as the desktop publishes them.
  usePublishLayoutScene(loadout.boxBevel, loadout.filterInvert)
  const shellStyle = useMemo<CSSProperties & Record<string, string>>(() => ({ ...theme.shellVariables, ...caretVariables(loadout), ...textureVariables }), [theme.shellVariables, loadout, textureVariables])
  // A layout switch is one change, as on the desktop (App.tsx's
  // applyEntryToLiveState): the new layout's textures are brought into the
  // store first, so its colours and textures arrive in the same frame. Only
  // the latest press is applied.
  const lookSwitchTicketRef = useRef(0)
  const switchLook = useCallback((next: MobileLook) => {
    const ticket = ++lookSwitchTicketRef.current
    void prepareLookTextures(lookTextureRequests(PRESETS[next.mode][next.preset[next.mode]].textureMaterials), true).then(() => {
      if (ticket === lookSwitchTicketRef.current) setLook(next)
    })
  }, [])

  // Every soundscape, factory (as the listener left it) and their own, in the listener's order.
  const { customPresets, factoryEdits, presetOrder } = preferences
  const presets = useMemo(() => orderedSoundscapePresets({ customPresets, factoryEdits, presetOrder }), [customPresets, factoryEdits, presetOrder])
  // Whether the native session plays (playbackMode.ts); the engine is not
  // started before that is settled, or its first start would open the web
  // playback instead.
  const [native, setNative] = useState<boolean | null>(null)
  // Whether this page shows the state it will keep: the playback mode is
  // settled and, where a native session exists, the page has followed it
  // once. Until then the controls would show stopped and local preferences,
  // and a session that outlived the page (a recreated activity) would repaint
  // them moments later, so the launch overlay is held until this is true.
  const [hydrated, setHydrated] = useState(false)
  const [clipProgress, setClipProgress] = useState<number | null>(null)
  const [clipMinutes, setClipMinutes] = useState(loadClipMinutes)
  const pageScrollerRef = useRef<HTMLDivElement | null>(null)
  // The ICON PICKER (iconPick.ts, the desktop's store): opened from a dock's
  // mark (the edited soundscape's, the open song set's, the active
  // soundstage's), it replaces the tab's page while it is open. Not
  // persisted; a pick, the mark again, another tab, or another soundscape
  // chosen for editing closes it.
  const iconPick = useSyncExternalStore(subscribeIconPick, readIconPick)
  // THE USER GUIDE (UserGuide.tsx), over the tab's page and its dock while the
  // info button is on. The system's back gesture closes it (backStep, below).
  const [questOpen, setQuestOpen] = useState(false)
  const leaveQuest = useCallback(() => setQuestOpen(false), [])
  const questBackRef = useRef<(() => boolean) | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  // The dashboard page (dashboardPage.ts): the pool list by default.
  const dashboardPage = useSyncExternalStore(subscribeDashboardPage, readDashboardPage)
  // A song's Thockdown Tags (songTagsEdit.ts: a hold on its card), in place of the
  // dashboard's page or the Songs tab's list, where the cards are.
  const songTagsId = useSyncExternalStore(subscribeSongTagsEdit, readSongTagsEdit)
  // A row of choices in the dashboard's dock (Dashboard.tsx), which the back gesture closes.
  const dockRowOpen = useSyncExternalStore(subscribeDashboardPage, () => readDockFolds().stages || readDockFolds().presets)
  const poolFieldsOpen = useSyncExternalStore(subscribeDashboardPage, () => readDockFolds().pool !== 'line')
  const [poolSongFocusRequest, setPoolSongFocusRequest] = useState<{ sequence: number; songId: number | null } | null>(null)
  const poolSongFocusSequence = useRef(0)
  const openPoolAtSong = useCallback((songId: number | null) => {
    poolSongFocusSequence.current += 1
    setPoolSongFocusRequest({ sequence: poolSongFocusSequence.current, songId })
    showDashboardPage('songs')
  }, [])
  const finishPoolSongFocus = useCallback((sequence: number) => {
    setPoolSongFocusRequest((request) => request?.sequence === sequence ? null : request)
  }, [])
  // The visualizer page (VisualizerPage.tsx), opened by its button in the bar on top.
  const [visualizerOpen, setVisualizerOpen] = useState(false)
  // The tab shown (MobileTabs.tsx), remembered across launches.
  const [tab, setTab] = useState<MobileTab>(loadTab)
  // The one shown by the time something asked for has been done.
  const tabRef = useRef(tab)
  tabRef.current = tab
  // The SCHEDULE's entry open for editing. Leaving the section closes it, so
  // that coming back does not start its audition.
  const scheduleShown = tab === 'schedules'
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  useEffect(() => { if (!scheduleShown) setEditingEntryId(null) }, [scheduleShown])
  // NOTES AND THE LIBRARY (NotesTab.tsx): the list of each, or the note open
  // from it, in the Reader's own frame or the Editor's. The Library's folders,
  // and a file open from it, are read again whenever it comes to be seen:
  // nothing watches the files meanwhile. The Library only reads: the Editor's frame is
  // there for speed reading's row of boxes alone.
  const { open: openedNote, kept: keptNote, speedReading, keyboardShown, screenCorner, initialCorner, section: noteSection, librarySection } = useNotes()
  const inLibrary = tab === 'library'
  const notesShown = isNoteTab(tab) || inLibrary
  // Speed reading has the way of it chosen, whatever mode the note is in, which it is in again when that ends.
  const [speedMode, setSpeedMode] = useState<NoteTab>('notes')
  const noteTab = !notesShown ? null : speedReading ? speedMode : isNoteTab(tab) ? tab : 'notes'
  // The open note's contents take the place of its text.
  const [contentsOpen, setContentsOpen] = useState(false)
  if (contentsOpen && !(openedNote && hasChapters(openedNote))) setContentsOpen(false)
  // And so do the versions of a document of the Library, of the one they were opened for.
  const [versionsOf, setVersionsOf] = useState<string | null>(null)
  const versionsOpen = versionsOf !== null && inLibrary && openedNote?.id === versionsOf
  if (versionsOf !== null && !versionsOpen) setVersionsOf(null)
  const noteUp = notesShown && !guideOpen && !contentsOpen && !versionsOpen ? openedNote : null
  // The thumb keyboard in place of the Editor's dock, with its text above it.
  const keyboardConnected = useConnectedKeyboard()
  const canType = !keyboardConnected && noteUp !== null && noteTab === 'editor' && !speedReading
  const typing = keyboardShown && canType
  // Its settings are the Keyboard tab. Come to from the keyboard's own row, the back gesture returns to the note.
  const [settingsFromNote, setSettingsFromNote] = useState(false)
  const shownNote = noteUp
  // Behind the lists the note last open stays built, hidden and asleep, in the
  // mode Notes is in, so that it is back in the frame it is asked for.
  const builtNote = shownNote ?? keptNote
  const [notesMode, setNotesMode] = useState(loadNoteTab)
  if (isNoteTab(tab) && notesMode !== tab) setNotesMode(tab)
  const builtMode = shownNote ? noteTab : notesMode
  // The screen on its side, for the open note and what is shown in its place. Set aside while its settings or another tab are looked at.
  const [wantsLandscape, setWantsLandscape] = useState(false)
  if (wantsLandscape && openedNote === null) setWantsLandscape(false)
  const noteTurns = isNoteTab(tab) && openedNote !== null
  // What is read rather than edited: the note in the Reader, and in the Editor while it is speed read there.
  const readNote = noteTab === 'notes' || speedReading ? shownNote : null
  const [readerFontOpen, setReaderFontOpen] = useState(false)
  if (readerFontOpen && openedNote === null) setReaderFontOpen(false)
  // The Editor's text formats fold out in the same place, one or the other.
  const [formatsOpen, setFormatsOpen] = useState(false)
  if (formatsOpen && (openedNote === null || readerFontOpen || speedReading)) setFormatsOpen(false)
  // What was folded out of the dock is folded in under the keyboard.
  if (typing && (readerFontOpen || formatsOpen)) {
    setReaderFontOpen(false)
    setFormatsOpen(false)
  }
  // An open note read full screen, until it is closed; what takes the place
  // of its text (the contents, the guide) has the tabs and the dock back
  // meanwhile. There, the dock is up only while a tap has it shown.
  const [wantsReaderFull, setWantsReaderFull] = useState(false)
  if (wantsReaderFull && openedNote === null) setWantsReaderFull(false)
  const readerFull = wantsReaderFull && readNote !== null
  const [readerDockShown, setReaderDockShown] = useState(false)
  const toggleReaderDock = useCallback(() => setReaderDockShown((current) => !current), [])
  // While speed reading a tap on the text only puts the dock away: a finger there holds the text, and the back gesture brings the dock.
  const onReaderTap = readerFull && (!speedReading || readerDockShown) ? toggleReaderDock : undefined
  const toggleReaderFull = () => {
    setWantsReaderFull(!wantsReaderFull)
    setReaderDockShown(false)
    setReaderFontOpen(false)
  }
  // Either is there when the other's reader switches to it.
  useEffect(() => {
    if (noteTab === null) return
    const [now, next] = noteTab === 'editor' ? [loadMobileEditor, loadMobileReader] : [loadMobileReader, loadMobileEditor]
    void now().then(() => idle(() => { void next() }))
  }, [noteTab])
  useEffect(() => {
    if (!notesShown) return undefined
    const readAgain = () => {
      if (document.visibilityState !== 'visible') return
      refreshNotes()
      reloadOpenNote()
    }
    readAgain()
    document.addEventListener('visibilitychange', readAgain)
    return () => document.removeEventListener('visibilitychange', readAgain)
  }, [notesShown])
  // The app is left: whatever is not saved yet is, whatever tab shows.
  useEffect(() => {
    const onHidden = () => { if (document.visibilityState === 'hidden') saveUnsaved() }
    document.addEventListener('visibilitychange', onHidden)
    return () => document.removeEventListener('visibilitychange', onHidden)
  }, [])
  // A finger scrolls the page wherever it is not given to a control
  // (touchScroll.ts). An open note scrolls in its own frame, in this one's place.
  const pageShown = shownNote === null
  useEffect(() => (pageShown && pageScrollerRef.current ? installTouchScroll(pageScrollerRef.current) : undefined), [pageShown])
  const editingSoundscapes = tab === 'soundscapes' && !questOpen && !visualizerOpen && hydrated
  const { editorSoundscape, changeEditorSoundscape } = useSoundscapeEditor(editingSoundscapes, preferences, setPreferences)
  // Dragging a soundscape to reorder it, as on the desktop: a finger held
  // still picks it up, and travelling on drags it -- onto another soundscape
  // to move it there, or onto the schedule's rows (ScheduleRows.tsx).
  const presetReorder = useSelectorReorder(
    'soundscape',
    (dragged, target) => setPreferences((current) => moveSoundscapePreset(current, dragged, target)),
    { picture: 'copy' },
  )
  const selectTab = useCallback((next: MobileTab) => {
    // Also leaves a song's tags (songTagsEdit.ts).
    showDashboardPage('songs')
    // The contents belong to the mode the note was in; speed reading goes on in the other one.
    setContentsOpen(false)
    if (!isNoteTab(next)) setSpeedReading(false)
    // The keyboard is set beside the note, not instead of it: the note is found as it was left.
    if (next === 'keyboard') keepNoteView()
    if (next === 'library') showShelf('library')
    else if (isNoteTab(next) || next === 'keyboard') showShelf('notes')
    setSettingsFromNote(false)
    setGuideOpen(false)
    setTab(next)
    saveTab(next)
    pageScrollerRef.current?.scrollTo({ top: 0 })
  }, [])
  const switchMode = useCallback(() => {
    if (speedReading) setSpeedMode((mode) => (mode === 'editor' ? 'notes' : 'editor'))
    else if (!inLibrary) {
      const next = noteTab === 'editor' ? 'notes' : 'editor'
      if (openedNote) selectTab(next)
      else {
        // The list stays as it is: only the next note opened is in the other mode.
        setTab(next)
        saveTab(next)
      }
    }
  }, [inLibrary, noteTab, openedNote, selectTab, speedReading])
  const changeSpeedReading = (mode: NoteTab | null) => {
    setContentsOpen(false)
    setVersionsOf(null)
    if (mode) setSpeedMode(mode)
    setSpeedReading(mode !== null)
  }
  // From the Notes tab's own button: the note is there to be typed in, the keyboard out.
  const newNote = () => {
    setSpeedReading(false)
    setVersionsOf(null)
    void createNote().then((made) => {
      if (!made || !isNoteTab(tabRef.current)) return
      setReaderFontOpen(false)
      setFormatsOpen(false)
      setKeyboardShown(true)
      selectTab('editor')
    })
  }
  // Escape on a connected keyboard switches the open note between its two
  // modes, as it does on the desktop; in the Library only speed reading has
  // two. Taken whole: Android reads an Escape the page leaves alone as its
  // back gesture.
  const takesEscape = shownNote !== null && !questOpen && !visualizerOpen
  const switchesMode = !inLibrary || speedReading
  useEffect(() => {
    if (!takesEscape) return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (!event.repeat && switchesMode) switchMode()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [takesEscape, switchesMode, switchMode])
  // The home-screen widget opens the app on the dashboard, its pool song
  // list or the visualizer (launchTarget.ts).
  useEffect(() => subscribeLaunchTarget((target) => {
    if (target === 'visualizer') {
      setVisualizerOpen(true)
      return
    }
    setVisualizerOpen(false)
    setQuestOpen(false)
    selectTab('dashboard')
    if (target === 'pool') showDashboardPage('songs')
  }), [selectTab])
  const [songsGrouping, setSongsGrouping] = useState<MusicSetListGrouping>(DEFAULT_MUSIC_SET_LIST_GROUPING)
  // The soundstages (SoundstagesTab.tsx): stored, and the active one sent to the native music whenever it changes.
  const [soundstages, setSoundstages] = useState(() => {
    const saved = loadSoundstages()
    return car.stage ? withActiveSoundstage(saved, selectPreset(SOUNDSTAGE_KIND, saved, car.stage)) : saved
  })
  const activeStage = useMemo(() => activeSoundstage(soundstages).settings, [soundstages])
  // Which stages there are and which plays, apart from how they are tuned (restingWrite.ts).
  const stagesChosen = [soundstages.activeId, ...soundstages.custom.map(({ id }) => id)].join(' ')
  useEffect(() => restingWrites.saveSoundstages(stagesChosen, () => saveSoundstages(soundstages)), [stagesChosen, soundstages])
  // The visualizer's solid steps through them as on desktop (soundstageControls.ts).
  useEffect(() => {
    publishSoundstageControls(soundstageControlsFor(soundstages, setSoundstages))
  }, [soundstages])
  useEffect(() => {
    setMusicStage(JSON.stringify(musicStageOf(activeStage)))
  }, [activeStage])
  // Publish the full cycle so the car can reach every saved stage while the page sleeps.
  useEffect(() => restingWrites.setStageCycle(stagesChosen, () => {
    if (!nativeMusic) return
    const ids: string[] = [...FACTORY_SOUNDSTAGE_IDS, ...soundstages.custom.map(({ id }) => id)]
    const presets = presetsOf(SOUNDSTAGE_KIND, soundstages)
    const stages = ids.map((id) => {
      const preset = presets.find((entry) => entry.id === id)
      return JSON.stringify(musicStageOf(preset ? preset.settings : activeStage))
    })
    const names = ids.map((id) => presets.find((entry) => entry.id === id)?.name ?? '')
    const activeName = presets.find((entry) => entry.id === soundstages.activeId)?.name ?? ''
    void nativeMusic.setStageCycle({ ids, stages, names, activeId: soundstages.activeId, activeName })
  }), [stagesChosen, soundstages, activeStage])
  useEffect(() => {
    if (!nativeMusic) return
    const handle = nativeMusic.addListener('stage', ({ id }) => {
      setSoundstages((previous) => (previous.activeId === id ? previous : withActiveSoundstage(previous, selectPreset(SOUNDSTAGE_KIND, previous, id))))
    })
    return () => { void handle.then((listener) => listener.remove()) }
  }, [])
  // The music library and player the shared music views read (mobileMusicPlayer.ts).
  const [libraryLoaded, setLibraryLoaded] = useState(false)
  // The visualizer's settings and presets, and beat detection's delay
  // (visualizerStore.ts): the settings in force are the active preset's
  // over the rest, as on the desktop (VisualizerState).
  const [visualizerState, setVisualizerState] = useState(loadVisualizerState)
  useEffect(() => saveVisualizerState(visualizerState), [visualizerState])
  const visualizer = useMemo(() => shownVisualizer(visualizerState), [visualizerState])
  const setVisualizer = useCallback((updater: (previous: VisualizerSettings) => VisualizerSettings) => {
    setVisualizerState((state) => editVisualizerState(state, updater))
  }, [])
  const setVisualizerPresets = useCallback((presets: VisualizerPresetPreferences) => {
    setVisualizerState((state) => ({ ...state, presets }))
  }, [])
  const [beatSettings, setBeatSettings] = useState(loadBeatSettings)
  // The output the delay is kept for, followed while the app runs (audioRoute.ts).
  const outputDevice = useOutputDevice(true)
  // The visualizer's text size, outside its presets as the desktop's font is (visualizerStore.ts).
  const [visualizerFont, setVisualizerFont] = useState(loadVisualizerFont)
  useEffect(() => saveVisualizerFont(visualizerFont), [visualizerFont])
  const [visualizerDouble, setVisualizerDouble] = useState(loadVisualizerDouble)
  useEffect(() => saveVisualizerDouble(visualizerDouble), [visualizerDouble])
  // How the visualizer is turned on the screen (screenFrame.ts), chosen in the Visualization section's Modes.
  const [visualizerOrientation, setVisualizerOrientation] = useState(loadVisualizerOrientation)
  useEffect(() => saveVisualizerOrientation(visualizerOrientation), [visualizerOrientation])
  // What the screen shows NOW, which follows the visualizer's open state and
  // double size through one fixed sequence (useDisplayMode.ts).
  const display = useDisplayMode(visualizerOpen, visualizerDouble, readerFull, noteTurns && wantsLandscape && !visualizerOpen && !questOpen, loadVisualizerPage)
  // The screen turns for an open note alone, and the page goes by how it stands now.
  const landscape = useWideScreen() && noteTurns && !display.visualizer
  useEffect(() => saveBeatSettings(beatSettings), [beatSettings])
  useEffect(() => {
    if (!nativeMusic) return
    let stop: (() => void) | null = null
    let cancelled = false
    resumeDebugLogs()
    void startMobileMusicPlayer(nativeMusic).then((stopPlayer) => {
      if (cancelled) stopPlayer()
      else {
        stop = stopPlayer
        setLibraryLoaded(true)
      }
    })
    return () => { cancelled = true; stop?.() }
  }, [])
  // The system's back gesture steps back through what is up, and leaves the
  // app only from the dashboard: ThockQuest steps back through its own folds and
  // pages and then closes (MobileQuest.tsx); otherwise the user guide closes
  // first, then the number keys, then an icon picker, then the open note's font controls, the thumb keyboard, its full
  // screen (where it brings the dock first while speed reading), its speed
  // reading, the screen turned on its side for it and the note itself, then the keyboard's settings
  // opened from a note, then a schedule entry open for editing, then
  // the dock's play presets, then its soundstage row, then a
  // dashboard page other than the song list, then any other tab returns to
  // the dashboard. The visualizer, over it all, goes before any of them. One
  // effect decides it, and nothing else asks for the gesture: the visualizer
  // comes and goes some frames after it was asked to, and would take or give
  // up what the page under it holds by then.
  const editingTags = songTagsId !== null && (tab === 'dashboard' || tab === 'songs')
  const pickingIcon = iconPick !== null
  const numberField = useNumberKeysField()
  const typedField = useTypedField()
  const backStep: (() => void) | null = typedField ? leaveTypedField
    : visualizerOpen
    ? () => setVisualizerOpen(false)
    : questOpen ? () => { if (!questBackRef.current?.()) leaveQuest() }
    : guideOpen ? () => setGuideOpen(false)
    : numberField ? numberField.leave
    : pickingIcon ? closeIconPick
    : editingTags ? closeSongTags
    : shownNote && readerFontOpen ? () => setReaderFontOpen(false)
    : shownNote && noteTab === 'editor' && formatsOpen ? () => setFormatsOpen(false)
    : typing ? () => setKeyboardShown(false)
    : readerFull && speedReading && !readerDockShown ? toggleReaderDock
    : readerFull ? toggleReaderFull
    : readNote && speedReading ? () => setSpeedReading(false)
    : noteTab && versionsOpen ? () => setVersionsOf(null)
    : noteTab && contentsOpen ? () => setContentsOpen(false)
    : noteTurns && wantsLandscape ? () => setWantsLandscape(false)
    : shownNote ? leaveNote
    : scheduleShown && editingEntryId !== null ? () => setEditingEntryId(null)
    : tab === 'keyboard' && settingsFromNote ? () => selectTab('editor')
    : dockRowOpen && tab === 'dashboard' ? () => setDockFolds({ stages: false, presets: false })
    : poolFieldsOpen && dashboardPage === 'tags' && tab === 'dashboard' ? () => { showDashboardPage('songs'); setDockFolds({ pool: 'line' }) }
    : dashboardPage !== 'songs' && tab === 'dashboard' ? () => showDashboardPage('songs')
    : poolFieldsOpen && tab === 'dashboard' ? () => setDockFolds({ pool: 'line' })
    : tab !== 'dashboard' ? () => selectTab('dashboard')
    : null
  const backStepRef = useRef(backStep)
  useEffect(() => { backStepRef.current = backStep })
  const backTaken = backStep !== null
  useEffect(() => {
    // Whatever plays the soundscape (`native`): the gesture is there in every Android app, and from its first page on.
    if (!nativeSoundscape || !backTaken) return undefined
    void nativeSoundscape.takeBack({ taken: true })
    const handle = nativeSoundscape.addListener('back', () => backStepRef.current?.())
    return () => {
      void nativeSoundscape!.takeBack({ taken: false })
      void handle.then((h) => h.remove())
    }
  }, [backTaken])
  const toggleGuide = () => setGuideOpen((current) => !current)

  useEffect(() => {
    void nativePlayback.then((supported) => {
      setNative(supported)
      if (!supported) setHydrated(true)
    })
  }, [])

  // The soundscape's CHANNEL in the mix (the dashboard's podcast button):
  // switched out, it plays on silent. The native session holds it
  // (SoundscapeSession.setChannel), since the car and the notification act
  // with this page paused: the toggle follows its state (`follow` below)
  // and a press is sent there, never kept here.
  const [soundscapeChannel, setSoundscapeChannelState] = useState(true)
  const setSoundscapeChannel = useCallback((on: boolean) => {
    logPlayback(() => `setSoundscapeChannel ${on}`)
    setSoundscapeChannelState(on)
    void nativeSoundscape?.setChannel({ on })
  }, [])
  const sessionVolume = volumeGain(preferences.masterVolume)
  // The gain the visualizer weighs the soundscape's signals at: its volume while it is heard. Here, because this page
  // is the one place that knows both its own play and pause and the session's (`follow`, below).
  // Heard means audible: a session playing with its channel switched out is
  // silent, as SoundscapeSession.isHeard has it, so the transport shows play.
  // Schedule playback ignores the switch.
  const soundscapeHeard = sessionHeard({ regular, source }) && (soundscapeChannel || source === 'schedule')
  const soundscapeHeardGain = soundscapeHeard ? sessionVolume : 0
  useEffect(() => setSoundscapeVisualsHeardGain(soundscapeHeardGain), [soundscapeHeardGain])

  useEffect(() => {
    if (native !== null) soundscapeEngine.apply(!native && editingSoundscapes ? editorSoundscape : preferences)
  }, [preferences, native, editingSoundscapes, editorSoundscape])
  // Which soundscapes there are, which one is on and whether it plays, apart from how they are tuned (restingWrite.ts).
  const soundscapesChosen = [preferences.enabled, activeSoundscape(preferences).id, ...presets.map((preset) => preset.id)].join(' ')
  useEffect(() => restingWrites.savePreferences(soundscapesChosen, () => savePreferences(preferences)), [soundscapesChosen, preferences])

  // The daily schedule (schedule.ts). Its events are worked out here and
  // handed to the native session, which runs them with or without this page.
  const [schedule, setSchedule] = useState<Schedule>(() => loadSchedule(soundscapePresets(preferences)))
  // What the schedule holds and whether it is on, apart from its volumes and times (restingWrite.ts).
  const scheduleChosen = [schedule.enabled, ...schedule.entries.map((entry) => `${entry.id}:${entry.presetId}:${entry.setId}:${entry.stageId}`)].join(' ')
  useEffect(() => restingWrites.saveSchedule(scheduleChosen, () => saveSchedule(schedule)), [scheduleChosen, schedule])
  // A deleted soundscape leaves the schedule rows that held it empty.
  useEffect(() => setSchedule((current) => withKnownSoundscapes(current, presets)), [presets])
  // A deleted song set leaves the schedule rows that held it without one,
  // once the library has been read (before, no set is known yet).
  const musicSets = useNowPlaying((now) => now.musicSets)
  const songsShown = tab === 'songs' && !questOpen && !visualizerOpen
  const previewVolume = () => readNowPlaying().levels?.volume ?? 1
  // On the phone the song is part of the audition below; the page plays it only where the page plays everything (no native session).
  const pagePlays = nativeSoundscape === null || native === false
  const nativePreview = useNativeSongPreview(nativeSoundscape, songsShown, previewVolume)
  const pagePreview = useSongPreview(songsShown && pagePlays, songUrl, previewVolume)
  const previewSong = pagePlays ? pagePreview.previewSong : nativePreview.previewSong
  const previewedSong = nativePreview.song
  useEffect(() => {
    if (!libraryLoaded) return
    const known = new Set(musicSets.map((set) => set.slot))
    setSchedule((current) => (current.entries.every((entry) => entry.setId === null || known.has(entry.setId))
      ? current
      : { ...current, entries: current.entries.map((entry) => (entry.setId === null || known.has(entry.setId) ? entry : { ...entry, setId: null })) }))
  }, [libraryLoaded, musicSets])
  // An entry with no phone volume yet (new, or saved before it had one) takes the phone's volume now.
  const scheduleNeedsDeviceVolume = needsDeviceVolume(schedule)
  useEffect(() => {
    if (!native || !scheduleNeedsDeviceVolume) return
    void nativeSoundscape!.deviceVolume().then(({ position }) => setSchedule((current) => withDeviceVolume(current, position)))
  }, [native, scheduleNeedsDeviceVolume])
  const events = useMemo(() => scheduleEvents(schedule), [schedule])
  const musicEvents = useMemo(() => musicScheduleEvents(schedule), [schedule])
  // The soundstages the entries play through, each as the native music takes
  // it, CURRENT (an edit of one is heard in the entries that use it; a deleted
  // one plays as Neutral). Keyed by its JSON text, so an edit of a stage no
  // entry uses does not re-send the schedule.
  const scheduleStagesKey = useMemo(() => {
    const stagePresets = presetsOf(SOUNDSTAGE_KIND, soundstages)
    const stages: Record<string, string> = {}
    for (const entry of schedule.entries) {
      const settings = stagePresets.find((preset) => preset.id === entry.stageId)?.settings ?? NEUTRAL_SOUNDSTAGE
      stages[entry.stageId] = JSON.stringify(musicStageOf(settings))
    }
    return JSON.stringify(stages)
  }, [schedule.entries, soundstages])
  const scheduleStages = useMemo(() => JSON.parse(scheduleStagesKey) as Record<string, string>, [scheduleStagesKey])
  // The events as the native session plays them: each with its owner's gain for that channel and the phone's volume.
  const nativeEvents = useMemo(() => events.map((event) => ({ ...event, volume: volumeGain(event.mix.soundscape), deviceVolume: event.mix.device ?? -1 })), [events])
  const nativeMusicEvents = useMemo(() => musicEvents.map((event) => ({
    ...event,
    volume: volumeGain(event.mix.music),
    deviceVolume: event.mix.device ?? -1,
    stage: event.stageId === null ? null : scheduleStages[event.stageId] ?? null,
  })), [musicEvents, scheduleStages])
  // The soundscapes the schedule names, as the session plays them; keyed by
  // their text, so an edit of a soundscape no entry names sends nothing.
  const scheduleEntriesKey = useMemo(() => {
    const named = new Set(events.map((event) => event.presetId))
    return JSON.stringify(sessionEntries(presets.filter((preset) => named.has(preset.id))))
  }, [events, presets])
  const canSendSchedule = native === true && hydrated
  useEffect(() => restingWrites.setSchedule(`${canSendSchedule} ${scheduleChosen}`, () => {
    // Not before the page has followed the session: the session may have
    // switched the schedule off (a pause from the lock screen) while this
    // page was gone, and sending the stored copy first would switch it back on.
    if (!canSendSchedule) return
    void nativeSoundscape!.setSchedule({
      enabled: schedule.enabled,
      masterVolume: sessionVolume,
      events: nativeEvents,
      musicEvents: nativeMusicEvents,
      entries: JSON.parse(scheduleEntriesKey) as SessionEntry[],
    })
  }), [canSendSchedule, scheduleChosen, schedule.enabled, nativeEvents, nativeMusicEvents, scheduleEntriesKey, sessionVolume])

  // THE AUDITION: the entry docked for editing is heard as it would play
  // (the session's audition), and every edit of it at once; closing the dock
  // brings back what was heard before.
  const auditioned = scheduleShown && editingEntryId !== null
    ? schedule.entries.find((entry) => entry.id === editingEntryId) ?? null
    : null
  const auditionPreset = auditioned?.presetId == null ? null : presets.find((preset) => preset.id === auditioned.presetId) ?? null
  // The native audition holds the regular session without switching either channel.
  // A song previewed is heard plain, as the file is, by itself.
  const auditionKey = useMemo(() => (previewedSong !== null || editingSoundscapes ? JSON.stringify({
    entryId: tab,
    soundscape: editingSoundscapes ? sessionEntries([{ ...activeSoundscape(editorSoundscape), settings: editorSoundscape.settings }])[0] : null,
    soundscapeVolume: sessionVolume,
    setId: null,
    musicVolume: previewedSong?.gain ?? 0,
    stage: JSON.stringify(musicStageOf(previewedSong !== null ? NEUTRAL_SOUNDSTAGE : activeStage)),
    deviceVolume: -1,
    ...(previewedSong === null ? {} : { song: { id: previewedSong.id, take: previewedSong.take } }),
  }) : auditioned === null ? null : JSON.stringify({
    entryId: auditioned.id,
    soundscape: auditionPreset === null ? null : sessionEntries([auditionPreset])[0],
    soundscapeVolume: volumeGain(auditioned.mix.soundscape),
    setId: auditioned.setId,
    musicVolume: volumeGain(auditioned.mix.music),
    stage: scheduleStages[auditioned.stageId] ?? JSON.stringify(musicStageOf(NEUTRAL_SOUNDSTAGE)),
    deviceVolume: auditioned.mix.device ?? -1,
  })), [previewedSong, editingSoundscapes, tab, editorSoundscape, sessionVolume, activeStage, auditioned, auditionPreset, scheduleStages])
  const auditioning = auditionKey === null ? null : tab
  useEffect(() => {
    if (!native || auditionKey === null) return
    void nativeSoundscape!.audition({ entry: JSON.parse(auditionKey) })
  }, [native, auditionKey])
  useEffect(() => {
    if (!native || !auditioning) return undefined
    return () => { void nativeSoundscape!.audition({ entry: null }) }
  }, [native, auditioning])

  // The timer (timer.ts): its active duration and fade go to the session,
  // which counts down; what it reports back is shown under the dock's name.
  const [timer, setTimer] = useState<TimerSettings>(() => car.timer === undefined ? loadTimer() : carTimer(loadTimer(), car.timer))
  useEffect(() => {
    if (!nativeMusic) return
    const handle = nativeMusic.addListener('carSetting', ({ music, ambience, timer }) => {
      if (music !== undefined) followCarVolume(music)
      if (ambience !== undefined) setPreferences(current => ({ ...current, masterVolume: ambience / 100 }))
      if (timer !== undefined) setTimer(current => carTimer(current, timer))
    })
    return () => { void handle.then(listener => listener.remove()) }
  }, [])
  // Text size: the desktop's UI Font scale, drawn the same way (--ui-font-scale on the root).
  const [uiFontScale, setUiFontScale] = useState(loadUiFontScale)
  const [uiFontStyle, setUiFontStyle] = useState(loadUiFontStyle)
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--ui-font-family', resolveUiFontFamily(uiFontStyle))
    saveUiFontStyle(uiFontStyle)
  }, [uiFontStyle])
  // Before paint, so the first frame is already at the reader's size.
  useLayoutEffect(() => {
    const factor = uiScaleFactor(uiFontScale)
    document.documentElement.style.setProperty('--ui-font-scale', String(factor))
    installScrollTrackTokens(factor)
    saveUiFontScale(uiFontScale)
  }, [uiFontScale])
  // For the bars that stand in the screen's corners (mobile.css).
  useLayoutEffect(() => document.documentElement.style.setProperty('--screen-corner', `${screenCorner ?? initialCorner}px`), [screenCorner, initialCorner])
  useEffect(() => { void readScreenCorner().then(setReportedCorner) }, [])
  useEffect(() => saveTimer(timer), [timer])
  const timerSeconds = activeTimerSeconds(timer)
  useEffect(() => {
    if (!native) return
    void nativeSoundscape!.setTimer({ seconds: timerSeconds, duration: timer.seconds, fadeSec: timerEndFadeSec(timerSeconds) })
  }, [native, timerSeconds, timer.seconds])
  const [countdown, setCountdown] = useState<{ endsAtMs: number }>({ endsAtMs: -1 })
  const editedId = activeSoundscape(editorSoundscape).id
  const pickingSoundscapeIcon = isPickingIconFor(iconPick, { kind: 'soundscape', id: editedId })
  useEffect(() => closeIconPick(), [editedId, tab, dashboardPage])

  // What the media controls step through, published whenever it changes.
  // Built in the effect, after the frame is drawn, and only for the native
  // session: at start-up it is every soundscape's configuration.
  const currentId = currentEntryId(preferences)
  const currentName = currentSoundscapeName(preferences)
  useEffect(() => restingWrites.publish(`${native} ${soundscapesChosen}`, () => {
    if (!native) return
    void nativeSoundscape!.publish({ entries: sessionEntries(presets), currentId, currentName, masterVolume: sessionVolume })
  }), [native, soundscapesChosen, presets, currentId, currentName, sessionVolume])

  // Follow the session: when a media control, the schedule or the system
  // changes it, on a stop's outcome, at startup, and on coming back to the
  // foreground, since a report made while this page was paused may not have
  // reached it.
  const followRef = useRef<((state: SessionState) => void) | null>(null)
  useEffect(() => {
    if (!native) return undefined
    const follow = (state: SessionState) => {
      setRegular(state.regular)
      setSource(state.source)
      setSoundscapeChannelState(state.channel)
      setCountdown({ endsAtMs: state.endsAtMs })
      setPreferences((current) => followSession(current, state))
      setSchedule((current) => (current.enabled === state.scheduleEnabled ? current : { ...current, enabled: state.scheduleEnabled }))
    }
    followRef.current = follow
    void nativeSoundscape!.getState().then(follow).finally(() => setHydrated(true))
    const handles = [
      nativeSoundscape!.addListener('sessionChanged', follow),
      nativeSoundscape!.addListener('countdown', setCountdown),
      nativeSoundscape!.addListener('clipProgress', ({ fraction }) => setClipProgress(fraction)),
      nativeSoundscape!.addListener('clipFinished', () => setClipProgress(null)),
    ]
    const catchUp = () => {
      if (document.visibilityState === 'visible') void nativeSoundscape!.getState().then(follow)
    }
    document.addEventListener('visibilitychange', catchUp)
    return () => {
      document.removeEventListener('visibilitychange', catchUp)
      for (const handle of handles) void handle.then((h) => h.remove())
    }
  }, [native])

  const toggleClip = () => {
    if (!native) return
    if (clipProgress !== null) {
      void nativeSoundscape!.cancelClip()
      return
    }
    setClipProgress(0)
    void nativeSoundscape!.renderClip({
      configuration: JSON.stringify(soundscapeConfiguration(editorSoundscape.settings)),
      seconds: clipMinutes * 60,
      name: clipName(editorSoundscape, clipMinutes),
    })
  }
  // A drag up or down on the clip button steps through the lengths,
  // stopping at either end; not while a clip is being made.
  const clipDrag = useStepDrag({
    begin: () => CLIP_MINUTES.indexOf(clipMinutes as typeof CLIP_MINUTES[number]),
    step: (base, steps) => {
      if (clipProgress !== null) return
      const minutes = CLIP_MINUTES[Math.max(0, Math.min(CLIP_MINUTES.length - 1, base + steps))]
      if (minutes === clipMinutes) return
      setClipMinutes(minutes)
      saveClipMinutes(minutes)
    },
    tap: toggleClip,
  })

  // A browser keeps the audio context suspended until the first touch, so the
  // web playback (a plain browser, or a WebView too old for the native
  // session) has it resumed by that touch. With the native session nothing on
  // this page plays through the page's audio context, so none is made: an
  // AudioContext holds the device's output open and renders silence on a
  // real-time thread for as long as it exists, and building it cost the first
  // touch a few milliseconds of its frame.
  useEffect(() => {
    let cancelled = false
    const unlock = () => { void resumedOutputContext() }
    void nativePlayback.then((supported) => {
      if (cancelled || supported) return
      window.addEventListener('pointerdown', unlock, { once: true, capture: true })
    })
    return () => {
      cancelled = true
      window.removeEventListener('pointerdown', unlock, { capture: true })
    }
  }, [])

  // A layout effect, so the theme is in place before the frame it belongs to
  // is painted: the first frame on screen is already the themed one, which is
  // what the launch overlay waits for (launchHandover.ts), together with `hydrated`.
  useLayoutEffect(() => {
    applyDocumentTheme(document.documentElement, loadout)
    styleSystemBars(look.mode)
    saveLook(look)
  }, [loadout, look])

  useEffect(() => { if (hydrated) void reportFirstFrame() }, [hydrated])

  // REGULAR MODE (see SoundscapeSession.java for how it and the schedule
  // decide what is heard). Set here for what this page does; the session's
  // own changes arrive through `follow`. PLAYING runs the engine; PAUSED and
  // STOPPED close it, and the session tells a pause from a stop.
  const setRegularMode = useCallback((mode: RegularMode) => {
    logPlayback(() => `setRegularMode ${mode}`)
    setRegular(mode)
    if (mode !== 'stopped') setSource('regular')
    setPreferences((current) => (current.enabled === (mode === 'playing') ? current : { ...current, enabled: mode === 'playing' }))
  }, [])

  // The soundscape as a pick reaches it (mixTransport.ts's playFromDashboard).
  useEffect(() => {
    installMixSoundscape({ heard: soundscapeHeard, set: setRegularMode })
    return () => installMixSoundscape(null)
  }, [soundscapeHeard, setRegularMode])

  // A soundscape picked on the dashboard: while a soundscape is heard it is
  // played in regular mode, overruling the schedule (which a long press on
  // the power button hands back to) and crossfading into it; while none is,
  // it is only made the one the play button starts.
  const pickSoundscape = (preset: SoundscapePreset) => {
    if (!preferences.enabled) {
      setPreferences(applySoundscapePreset(preferences, preset, false))
      return
    }
    setPreferences(applySoundscapePreset(preferences, preset))
    setRegular('playing')
    setSource('regular')
  }

  // The listener's pause: the session silences whatever is heard and, during
  // a scheduled run, switches the schedule off (SoundscapePlaybackService's
  // pauseAll); it answers with the outcome, which the page follows. Asked
  // before the engine closes, so the engine's own pause after it changes nothing.
  const pauseSoundscape = useCallback(() => {
    if (native) void nativeSoundscape!.pauseAll().then((state) => followRef.current?.(state))
    if (regular === 'playing') setRegularMode('paused')
  }, [native, regular, setRegularMode])

  // The visualizer's ORB (orbGestures.ts): a swipe right or left steps to
  // the next or previous layout through the light ones and then the dark ones,
  // round the list; up or down steps the soundstage; a tap is the dashboard's
  // transport tap (toggleMix: resume a disconnected output, else play or pause
  // the mix), shown as a strong hit (a play or a resume the PIERCE, a pause the THUMP).
  const orbGestures = useMemo<OrbGestures>(() => ({
    tap: () => {
      const heard = mixHeard(readNowPlaying().musicPlaying, soundscapeHeard)
      cueTrackerHit(toggleMix(heard, setRegularMode, pauseSoundscape) === 'pause' ? 'thump' : 'pierce')
    },
    swipe: (direction) => {
      if (direction === 'up' || direction === 'down') {
        setSoundstages((current) => steppedSoundstagePreferences(current, direction === 'up' ? 1 : -1))
        return
      }
      const layouts = (['light', 'dark'] as const).flatMap((mode) => PRESETS[mode].map((_, index) => ({ mode, index })))
      const at = layouts.findIndex((entry) => entry.mode === look.mode && entry.index === look.preset[look.mode])
      const next = layouts[(at + (direction === 'right' ? 1 : -1) + layouts.length) % layouts.length]!
      switchLook({ mode: next.mode, preset: { ...look.preset, [next.mode]: next.index } })
    },
  }), [soundscapeHeard, setRegularMode, pauseSoundscape, look, switchLook])

  // Two fingers on the visualizer (twoFingerGestures.ts): a twist turns it a
  // quarter turn the way the fingers turned; a pinch in the orb switches
  // double size mode, anywhere else it scales the font by the gap's ratio.
  const twoFingers = useMemo<TwoFingerGestures>(() => ({
    twist: (direction) => setVisualizerOrientation((current) => FRAME_TURNS[(FRAME_TURNS.indexOf(current) + direction + 4) % 4]!),
    pinch: ({ inOrb, ratio }) => {
      if (inOrb) setVisualizerDouble(ratio > 1)
      else setVisualizerFont((current) => ({ ...current, sizePx: clampVisualizerFontSizePx(current.sizePx * ratio) }))
    },
  }), [])

  // The files button: a tap imports, a long press exports (with the same
  // swallowed click after it as the power button).
  const filesHoldRef = useRef<(() => void) | null>(null)
  const swallowFilesClickRef = useRef(false)
  useEffect(() => () => filesHoldRef.current?.(), [])
  const toggleSchedule = async () => {
    if (schedule.enabled) {
      setSchedule((current) => ({ ...current, enabled: false }))
      return
    }
    // The schedule needs exact alarms; without them it cannot act on time.
    if (native && !(await nativeSoundscape!.ensureExactAlarms()).granted) return
    setSchedule((current) => ({ ...current, enabled: true }))
  }

  // The Layouts tab's row (MobileTabs.tsx's FactoryLayouts): the five looks of
  // the mode in force and the light/dark switch; and the dock's soundstage row
  // (Dashboard.tsx): the first ones in their order, the active one always among them.
  const stagePresets = presetsOf(SOUNDSTAGE_KIND, soundstages)
  const activeStagePreset = activeSoundstage(soundstages)
  const stageFace = <PresetMark preset={activeStagePreset} />
  const otherMode = look.mode === 'light' ? 'dark' : 'light'
  const modeSwitch: DockChoice = {
    id: 'mode',
    label: `Switch to the ${otherMode} layouts`,
    active: false,
    face: <span className={`fa-solid ${otherMode === 'light' ? 'fa-sun' : 'fa-moon'}`} aria-hidden="true" />,
    onPick: () => switchLook({ mode: otherMode, preset: look.preset }),
  }
  const looks = PRESET_ICONS[look.mode].map((icon, index): DockChoice => ({
    id: `${look.mode}-${index}`,
    label: PRESET_NAMES[look.mode][index]!,
    active: look.preset[look.mode] === index,
    face: <span className={icon} aria-hidden="true" />,
    onPick: () => switchLook({ mode: look.mode, preset: { ...look.preset, [look.mode]: index } }),
  }))
  // The dock's play preset row (Dashboard.tsx): the car's presets, and what their faces name.
  const playPresetRow: PlayPresetRow = { port: phonePlayPresets, stages: stagePresets, soundscapes: presets }
  const activeStageIndex = stagePresets.findIndex(({ id }) => id === soundstages.activeId)
  const stageChoices: DockChoice[] = stagePresets
    .filter((_, index) => index < DOCK_TOP_ROW_SLOTS - (activeStageIndex < DOCK_TOP_ROW_SLOTS ? 0 : 1) || index === activeStageIndex)
    .map((stage) => ({
      id: stage.id,
      label: stage.name,
      active: soundstages.activeId === stage.id,
      face: <PresetMark preset={stage} />,
      onPick: () => setSoundstages((current) => withActiveSoundstage(current, selectPreset(SOUNDSTAGE_KIND, current, stage.id))),
    }))
  // The visualizer's modes, in the Visualization section's Modes.
  const visualizerModes: DockChoice[] = [
    {
      // Double size: the desktop's button and glyph (EditorToolbar.tsx).
      id: 'double',
      label: visualizerDouble ? 'Exit double size mode' : 'Enable double size mode',
      active: visualizerDouble,
      face: <span className="fa-solid fa-voicemail fa-rotate-180" aria-hidden="true" />,
      onPick: () => setVisualizerDouble(!visualizerDouble),
    },
    {
      // The spectrum shows the soundscape too (VisualizerSettings.spectrumSoundscape).
      id: 'spectrumSoundscape',
      label: 'Spectrum: show the soundscape too',
      active: visualizer.spectrumSoundscape,
      face: <span className="fa-solid fa-podcast" aria-hidden="true" />,
      onPick: () => setVisualizer((prev) => ({ ...prev, spectrumSoundscape: !prev.spectrumSoundscape })),
    },
  ]

  // Options > Import & Export (OptionsPage): soundscapes in and out, and a clip of the playing soundscape.
  const importExportCells = (<>
        <button
          type="button"
          className="btn-icon options-chip options-loadout-btn"
          aria-label="Import soundscapes; hold to export yours"
          aria-disabled={!native}
          data-secondary-press="none"
          onClick={() => {
            if (swallowFilesClickRef.current) {
              swallowFilesClickRef.current = false
              return
            }
            if (!native) return
            void importSoundscapes().then((addImported) => { if (addImported) setPreferences(addImported) })
          }}
          onPointerDown={() => {
            swallowFilesClickRef.current = false
            filesHoldRef.current?.()
            filesHoldRef.current = armHold(() => {
              filesHoldRef.current = null
              swallowFilesClickRef.current = true
              if (native && preferences.customPresets.length > 0) void exportSoundscapes(preferences.customPresets, 'my-soundscapes')
            }, HOLD_CONFIRM_MS)
          }}
          onPointerUp={() => { filesHoldRef.current?.(); filesHoldRef.current = null }}
          onPointerCancel={() => { filesHoldRef.current?.(); filesHoldRef.current = null }}
          onPointerLeave={onPressLeave(() => { filesHoldRef.current?.(); filesHoldRef.current = null })}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span className="fa-solid fa-rotate" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`btn-icon options-chip options-loadout-btn${clipProgress !== null ? ' is-active' : ''}`}
          aria-label={clipProgress !== null
            ? `Rendering a ${clipMinutes} minute clip, ${Math.round(clipProgress * 100)}%: press to cancel`
            : `Save a ${clipMinutes} minute clip of this soundscape; drag up or down to change its length`}
          aria-disabled={!native}
          data-secondary-press="none"
          {...clipDrag.handlers}
        >
          {clipProgress !== null
            ? <span className="mobile-clip-progress" aria-hidden="true">{Math.round(clipProgress * 100)}%</span>
            : clipDrag.adjusting
              ? <span className="mobile-clip-progress" aria-hidden="true">{clipLengthLabel(clipMinutes)}</span>
              : <span className="fa-solid fa-circle-down" aria-hidden="true" />}
        </button>
</>)
  // Options > UI Font: the desktop's fonts and size range; the size's default is the phone's own.
  const uiFontControls: FontControlsProps<UiFontKey> = {
    pickerLabel: 'UI font family',
    options: UI_FONT_OPTIONS,
    activeKey: uiFontStyle,
    onSelect: setUiFontStyle,
    sliders: [{
      id: 'ui-font-scale',
      min: UI_FONT_SCALE_MIN,
      max: UI_FONT_SCALE_MAX,
      step: UI_FONT_SCALE_STEP,
      value: uiFontScale,
      trackLabel: 'size',
      ariaLabel: 'UI font size',
      defaultValue: DEFAULT_PHONE_UI_FONT_SCALE,
      onCommit: (value) => setUiFontScale(Math.min(UI_FONT_SCALE_MAX, Math.max(UI_FONT_SCALE_MIN, roundUiFontScale(value)))),
    }],
  }

  const toggleLandscape = () => setWantsLandscape(!wantsLandscape)
  const noteDock: NoteDockProps = {
    contentsOpen,
    onContentsToggle: () => { setVersionsOf(null); setContentsOpen((current) => !current) },
    fontOpen: readerFontOpen,
    onFontToggle: () => setReaderFontOpen((current) => !current),
    landscape: wantsLandscape,
    onLandscape: noteTurns ? toggleLandscape : null,
    onSpeedReading: changeSpeedReading,
  }

  const tabFrameRef = useRef<HTMLDivElement | null>(null)

  // THE INFO BUTTON, the last cell of the section row wherever that has room
  // for it (Layouts and Keyboard fill theirs with their presets): a tap opens the
  // user guide at what the tab shows, or closes it; in Soundkeeper a hold
  // opens ThockQuest.
  const infoLabel = guideOpen ? 'Close the user guide' : 'User guide'
  const infoFace = <span className="fa-solid fa-circle-info" aria-hidden="true" />
  const infoButton = primaryTabOf(tab) === 'soundkeeper'
    ? <TapHoldButton hold="confirm" active={guideOpen} label={infoLabel} onTap={toggleGuide} onHold={() => setQuestOpen(true)}>{infoFace}</TapHoldButton>
    : <button type="button" className={`btn-icon options-chip options-loadout-btn${guideOpen ? ' is-active' : ''}`} aria-label={infoLabel} aria-pressed={guideOpen} onClick={toggleGuide}>{infoFace}</button>

  // Notes' section bar and the Library's, over an open text behind its title, which a tap on the text's own button brings back.
  const noteSections = (showTitle: () => void) => {
    const toOpen = () => { showTitle(); setGuideOpen(false); setContentsOpen(false); setVersionsOf(null); openLast() }
    return inLibrary
      ? <LibrarySections shown={guideOpen ? null : openedNote ? 'book' : librarySection} onSection={(section) => { selectTab(tab); showLibrarySection(section) }} onBook={toOpen} trailing={infoButton} />
      : <NoteSections shown={guideOpen ? null : openedNote ? 'note' : noteSection} onSection={(section) => { selectTab(tab); showSection(section) }} onNote={toOpen} editing={noteTab === 'editor'} onModeSwitch={switchMode} trailing={infoButton} />
  }

  // Built per tick of the countdown by `CountdownDock`, so the one-second
  // clock re-renders the dock alone rather than this whole app.
  const renderDock = (timeLeftMs: number) => {
    const timeLeft = timeLeftMs >= 0 ? `(${remainingText(timeLeftMs)})` : null
    return scheduleShown && editingEntryId !== null ? <ScheduleDock schedule={schedule} editingId={editingEntryId} soundstages={soundstages} onChange={setSchedule} onEdit={setEditingEntryId} />
                  : tab === 'soundstages' ? <SoundstagesDock preferences={soundstages} onChange={setSoundstages} />
                  : tab === 'dashboard' ? (
                    <DashboardDock
                      page={dashboardPage}
                      timer={timer}
                      onTimerToggle={() => setTimer((current) => ({ ...current, enabled: !current.enabled }))}
                      stageChoices={stageChoices}
                      onOpenPool={openPoolAtSong}
                      timeLeftMs={timeLeftMs >= 0 ? timeLeftMs : null}
                      soundscape={regular}
                      soundscapeHeard={soundscapeHeard}
                      onSoundscapeTransport={setRegularMode}
                      onPause={pauseSoundscape}
                      soundscapeChannel={soundscapeChannel}
                      onSoundscapeChannel={setSoundscapeChannel}
                      soundscapeVolume={preferences.masterVolume}
                      onSoundscapeVolume={(volume) => setPreferences((current) => ({ ...current, masterVolume: volume }))}
                      schedule={schedule.enabled}
                      scheduleHeard={source === 'schedule'}
                      onScheduleOpen={() => selectTab('schedules')}
                      onScheduleToggle={() => { void toggleSchedule() }}
                      phone={{
                        covered: display.visualizer,
                        stageFace,
                        stageLabel: `Soundstage ${activeStagePreset.name}: tap to choose, hold to edit`,
                        onStagesEdit: () => selectTab('soundstages'),
                      }}
                      playPresets={playPresetRow}
                    />
                  )
                  : tab === 'songs' ? (
                    <MusicLibraryDock
                      grouping={songsGrouping}
                      onGroupingChange={setSongsGrouping}
                      groupingInRow
                    />
                  )
                  : tab === 'soundscapes' ? (
                    <SoundscapeDock
                      preferences={editorSoundscape}
                      onChange={changeEditorSoundscape}
                      picking={pickingSoundscapeIcon}
                      onTogglePicker={() => toggleIconPick({ kind: 'soundscape', id: editedId })}
                      detail={timeLeft}
                    />
                  )
                  : notesShown ? (openedNote === null ? inLibrary ? <LibraryDock /> : <NotesListDock />
                    : typing ? <KeyboardDock shown={!display.visualizer} split={landscape} note={{ onSettings: () => { selectTab('keyboard'); setSettingsFromNote(true) }, landscape: wantsLandscape, onLandscape: toggleLandscape, onPutAway: () => setKeyboardShown(false) }} />
                    : noteTab === 'editor' && !speedReading ? <EditorDock {...noteDock} formatsOpen={formatsOpen} onFormatsToggle={() => { setReaderFontOpen(false); setFormatsOpen(!formatsOpen) }} onKeyboard={canType ? () => setKeyboardShown(true) : null} />
                    : <ReaderDock {...noteDock} mode={noteTab ?? 'notes'} fullScreen={wantsReaderFull} onFullScreenToggle={toggleReaderFull} />)
                  : tab === 'keyboard' ? <KeyboardDock shown={!display.visualizer} note={null} />
                  : tab === 'layouts' ? <LayoutBar look={looks[look.preset[look.mode]]!} />
                  : tab === 'visualizer' ? <PresetDock kind={VISUALIZER_PRESET_KIND} list={visualizerState.presets} onChange={setVisualizerPresets} pickKind="visualizer" resetTo={NEUTRAL_VISUALIZER_PRESET} />
                  : null
  }

  // Each dock in the desktop's dock wrapper (sidebarFrame.css's
  // .sidebar-plain-dock), which sets it off the panel and the edge. On top
  // of it the sections of Soundkeeper have the context bar, where the dashboard
  // says how the pool was built (its own, DashboardDock's); keyed, so that it
  // starts empty in each. The Options have no dock.
  // Below it, the keyboard for a text field, where the dock is not one itself.
  const dock = <>
    {tab === 'options' ? null : <DockFrame>
      {primaryTabOf(tab) === 'soundkeeper' && tab !== 'dashboard' ? <InfoBar key={tab} rootRef={tabFrameRef} /> : null}
      <CountdownDock countdown={countdown} covered={display.visualizer || guideOpen} render={renderDock} />
    </DockFrame>}
    {display.visualizer || typing || tab === 'keyboard' ? null : <FieldKeyboard over="dock" />}
  </>

  /** In the place of its dock, while a note's page is kept. */
  const keptDock = <div className="mobile-kept-dock" />

  // A turned visualizer turns the app's root with CSS (screenFrame.ts).
  // The mapping is set here, in the render that applies the class, because a
  // child's layout effect (GridWave's measure) runs before any of this
  // component's effects and must already read the turned frame. Idempotent,
  // and `display` is committed state, so a render that is not committed
  // cannot leave it wrong for long.
  const turn: FrameTurn = display.visualizer ? visualizerOrientation : 0
  setFrameTurn(turn)
  const turnClass = frameTurnClass(turn)

  // The desktop's frame, outermost first (see packages/look/loadoutTheme.ts), so the
  // shared stylesheet and theme variables land where they expect to.
  return (
    <div className="app-root" style={theme.rootVariables}>
      <div className={`app-saturate-wrapper${turnClass ? ` ${turnClass}` : ''}`} style={{ ...theme.wrapperStyle, position: 'fixed', ...(turnClass ? null : { inset: 0 }) }}>
        {/* The linear and radial glaze are drawn by VisualizerGlaze from the
            LAYOUT's glaze at the visualizer's glaze settings, on every tab
            as in the visualizer; only the visualizer scene feeds it the
            music's breath and pushes. Gloom and sheen stay as they are. */}
        <ThemeGlazeLayers glaze={{ ...theme.glaze, linear: 'none', radial: 'none' }} />
        <VisualizerGlaze glaze={loadout.glaze} immersive={visualizer.immersive} />
        <DragLayer />
        <div className="app-sheen">
          <div className={`app-shell mobile-app-shell${theme.shadowFlip ? ' shadow-flip' : ''}`} style={shellStyle}>
            {display.visualizer ? <Suspense fallback={null}><VisualizerPage colors={loadout.visualizerColors} mode={look.mode} visualizer={visualizer} beatSettings={beatSettings} font={visualizerFont} scale={display.scale} orbGestures={orbGestures} twoFingers={twoFingers} /></Suspense> : null}
            {display.visualizer ? <FieldKeyboard over="visualizer" /> : null}
            <div className="mobile-page">
            {questOpen && <Suspense fallback={null}>
              <MobileQuest onLeave={leaveQuest} backRef={questBackRef} />
            </Suspense>}
            <div className={`mobile-soundscape-shell notes-sidebar${landscape ? ' is-landscape' : ''}${display.reader && readNote ? ` is-reader-full${readerDockShown ? ' is-dock-shown' : ''}` : ''}`} style={questOpen ? { display: 'none' } : undefined}>
              <MobileTabSelector tab={tab} onChange={selectTab} onVisualizer={() => setVisualizerOpen(true)} onNewNote={newNote} />
              <MobileSectionRow tab={tab} onChange={selectTab} trailing={infoButton}>{tab === 'layouts' ? <FactoryLayouts looks={looks} modeSwitch={modeSwitch} /> : tab === 'keyboard' ? <FactoryKeyboards />
                : !notesShown ? null : openedNote && !guideOpen ? <OpenTitle key={primaryTabOf(tab)} title={openedNote.title}>{noteSections}</OpenTitle> : noteSections(() => {})}</MobileSectionRow>
              <div className="mobile-tab-frames">
              <div ref={tabFrameRef} className={`mobile-tab-frame${guideOpen ? ' is-covered' : ''}`}>
              {builtNote ? (
                <div className={`mobile-note-page${shownNote ? '' : ' is-kept'}`}>
                  <Suspense fallback={<SidebarFrame panelMode={false} dock={shownNote ? dock : keptDock}>{null}</SidebarFrame>}>
                    {builtMode === 'editor'
                      ? <MobileEditor key={builtNote.id} note={builtNote} isShown={shownNote !== null} dock={shownNote ? dock : keptDock} caretSizeDeviationPx={loadout.caretSizeDeviationPx} onTap={onReaderTap} />
                      : <MobileReader key={builtNote.id} note={builtNote} isShown={shownNote !== null} dock={shownNote ? dock : keptDock} onTapMiddle={onReaderTap} />}
                  </Suspense>
                </div>
              ) : null}
              {shownNote ? null : <SidebarFrame
                panelMode
                contentRef={pageScrollerRef}
                dock={dock}
                scrollbar={<PageScrollbar scrollerRef={pageScrollerRef} />}
              >
              <div className="options-content sidebar-options-content mobile-tab-content">
                {noteTab && !(guideOpen && openedNote) ? (versionsOpen ? <DocumentVersions onPick={() => setVersionsOf(null)} onRestored={() => selectTab('editor')} /> : contentsOpen ? <NoteContents onPick={() => setContentsOpen(false)} /> : inLibrary ? <LibraryList scrollerRef={pageScrollerRef} onWrite={() => selectTab('editor')} isShown={() => tabRef.current === 'library'} onVersions={setVersionsOf} /> : <NotesList scrollerRef={pageScrollerRef} />) : null}
                {tab === 'keyboard' ? <KeyboardSettings layoutRadiusPx={loadout.borderRadiusRegularPx} /> : null}
                {tab === 'options' ? <OptionsPage uiFont={uiFontControls} importExport={importExportCells} /> : null}
                {tab === 'dashboard' && !editingTags && dashboardPage === 'songs' ? (
                  <PoolSongList
                    covered={display.visualizer || guideOpen}
                    scrollerRef={pageScrollerRef}
                    focusRequest={poolSongFocusRequest}
                    onFocusRequestHandled={finishPoolSongFocus}
                  />
                ) : null}
                {tab === 'dashboard' && !editingTags && dashboardPage === 'timer' ? (
                  <TimerPicker autoEntry className="mobile-dashboard-picker" timer={timer} onChange={setTimer} onPicked={() => showDashboardPage('songs')} />
                ) : null}
                {tab === 'dashboard' && !editingTags && dashboardPage === 'outputs' ? <OutputPicker className="mobile-dashboard-picker" onPicked={() => showDashboardPage('songs')} /> : null}
                {tab === 'dashboard' && !editingTags && dashboardPage === 'sets' ? <DashboardSets /> : null}
                {tab === 'dashboard' && !editingTags && dashboardPage === 'soundscapes' ? <DashboardSoundscapes preferences={preferences} onPick={pickSoundscape} /> : null}
                {/* Picking an icon (a dock's mark) replaces the page with
                    the picker and its filter, as on the desktop. */}
                {editingTags ? <SongTagEditor key={songTagsId} songId={songTagsId!} className="mobile-dashboard-picker" /> : null}
                {tab === 'dashboard' && !editingTags && dashboardPage === 'tags' ? <PoolTagPicker className="mobile-dashboard-picker" /> : null}
                {tab === 'songs' && !editingTags ? (iconPick?.target.kind === 'musicSet' ? (<>
                  <IconFilter query={iconPick.query} />
                  <MusicSetIconPicker query={iconPick.query} />
                </>) : <MusicLibraryPanel onPreview={previewSong} scrollerRef={pageScrollerRef} grouping={songsGrouping} filter="" editsOnTap selectorHeading={{ heading: 'Song Sets', iconClass: 'fa-compact-disc' }} />) : null}
                {tab === 'soundscapes' ? (pickingSoundscapeIcon ? (<>
                  <IconFilter query={iconPick!.query} />
                  <IconPickerGrid
                    label={activeSoundscape(editorSoundscape).name}
                    current={activeSoundscape(editorSoundscape).icon}
                    query={iconPick!.query}
                    onPick={(icon) => {
                      closeIconPick()
                      changeEditorSoundscape(setSoundscapeIcon(editorSoundscape, editedId, icon))
                    }}
                  />
                </>) : <SoundscapeControls
                  preferences={editorSoundscape}
                  onChange={changeEditorSoundscape}
                  presetReorder={presetReorder}
                />) : null}
                {scheduleShown ? (
                <ScheduleRows
                  schedule={schedule}
                  presets={presets}
                  musicSets={musicSets}
                  onChange={setSchedule}
                  editingId={editingEntryId}
                  onEdit={setEditingEntryId}
                />
                ) : null}
                {tab === 'visualizer' ? <>
                <OptionsFixedSection heading="Presets" iconClass="fa-star">
                  <PresetGrid kind={VISUALIZER_PRESET_KIND} list={visualizerState.presets} onChange={setVisualizerPresets} idPrefix="visualizer-preset" label="Visualizer presets" plural="a visualizer preset" />
                  <PresetIconPicker kind={VISUALIZER_PRESET_KIND} list={visualizerState.presets} onChange={setVisualizerPresets} pickKind="visualizer" query="" />
                </OptionsFixedSection>
                <AccordionGroup>
                  <AccordionSection ariaLabel="Modes" heading="Modes" iconClass="fa-sliders">
                    <div className="options-loadout-grid" role="group" aria-label="Modes">
                      <VisualizerOrientationPicker value={visualizerOrientation} onChange={setVisualizerOrientation} />
                      {visualizerModes.map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          className={`btn-icon options-chip options-loadout-btn${mode.active ? ' is-active' : ''}`}
                          aria-label={mode.label}
                          aria-pressed={mode.active}
                          onClick={mode.onPick}
                        >
                          {mode.face}
                        </button>
                      ))}
                    </div>
                  </AccordionSection>
                  <AccordionSection ariaLabel="Font" heading="Font" iconClass="fa-font">
                    <VisualizerFontControls font={visualizerFont} onChange={setVisualizerFont} defaultSizePx={DEFAULT_VISUALIZER_FONT.sizePx} />
                  </AccordionSection>
                  <AccordionSection ariaLabel="Delay" heading="Delay" iconClass="fa-stopwatch">
                    {beatLoopPlayer ? <BeatLoopCalibration
                      loops={BEAT_LOOPS}
                      startLoop={beatLoopPlayer}
                      fontFamily={monoFontFamily(visualizerFont.style)}
                      fontPerBox={1 / visualizerFont.boxSize}
                      falls={{ edge: visualizer.edge, pane: visualizer.pane[look.mode] }}
                      delayMs={beatSettings.delayMsByDevice[outputDevice] ?? 0}
                      onChange={(delayMs) => setBeatSettings((prev) => ({ ...prev, delayMsByDevice: { ...prev.delayMsByDevice, [outputDevice]: delayMs } }))}
                    /> : null}
                    <BeatDelayControl beatSettings={beatSettings} outputDevice={outputDevice} onBeatSettings={setBeatSettings} />
                  </AccordionSection>
                  <AccordionSection ariaLabel="Signal" heading="Signal" iconClass="fa-wave-square">
                    <BeatSignalControls visualizer={visualizer} setVisualizer={setVisualizer} />
                  </AccordionSection>
                  <AccordionSection ariaLabel="Thumper" heading="Thumper" iconClass="fa-cube">
                    <ThumperControls visualizer={visualizer} setVisualizer={setVisualizer} />
                  </AccordionSection>
                  <VisualizerSceneControls visualizer={visualizer} setVisualizer={setVisualizer} uiMode={look.mode} folds spectrumSource={false} />
                </AccordionGroup>
                </> : null}
                {tab === 'soundstages' ? <SoundstagesTab preferences={soundstages} onChange={setSoundstages} /> : null}
              </div>
              </SidebarFrame>}
              </div>
              {guideOpen ? <UserGuide openAt={guideSectionOf(tab, openedNote !== null)} /> : null}
              </div>
            </div>
            </div>
          </div>
        </div>
        <ThemeInvertOverlay theme={theme} />
        <ImageCorrectionFilter theme={theme} />
      </div>
      <ThemeColorizeOverlay theme={theme} />
    </div>
  )
}

/** The icon picker's filter, over the picker in the tab's page (iconPick.ts's query). */
function IconFilter({ query }: { query: string }) {
  return (
    <input
      className="options-curve-cell options-curve-field mobile-icon-filter"
      aria-label="Filter the icons"
      placeholder="Filter icons..."
      value={query}
      onChange={(event) => setIconPickQuery(event.target.value)}
    />
  )
}
