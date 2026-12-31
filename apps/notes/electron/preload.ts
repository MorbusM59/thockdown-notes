import { ipcRenderer, contextBridge, webFrame, webUtils } from 'electron'
import type { NoteLifecycleApi, NoteLifecycleEvents } from '@thockdown/notes/store/noteLifecycle'
import { NOTE_LIFECYCLE_CHANNELS, NOTE_LIFECYCLE_EVENTS } from '@thockdown/notes/store/noteLifecycle'
import type { AppStateApi } from '../src/shared/appState'
import { APP_STATE_CHANNELS } from '../src/shared/appState'
import type { ExternalFileEvents, ExternalFilesApi } from '../src/shared/externalFiles'
import { EXTERNAL_FILE_CHANNELS, EXTERNAL_FILE_EVENTS } from '../src/shared/externalFiles'
import type { TextureCacheApi } from '../src/shared/textures'
import { TEXTURE_CHANNELS } from '../src/shared/textures'
import { SPELL_CHECK_CHANNELS, type SpellCheckApi } from '../src/shared/spellCheck'
import type { UiLoadoutApi } from '@thockdown/look/loadouts'
import { LOADOUT_CHANNELS } from '@thockdown/look/loadouts'
import type { SoundscapeFileApi } from '@thockdown/soundscape/soundscapeFile'
import { SOUNDSCAPE_FILE_CHANNELS } from '@thockdown/soundscape/soundscapeFile'
import type { FileSyncApi } from '../src/shared/fileSync'
import { FILE_SYNC_CHANNELS } from '../src/shared/fileSync'
import type { AudioPlayerApi, AudioPlayerEvents } from '@thockdown/visualizer/shared/audioPlayer'
import { AUDIO_PLAYER_CHANNELS, AUDIO_PLAYER_EVENTS } from '@thockdown/visualizer/shared/audioPlayer'
import type { NoteTabsApi } from '../src/shared/tabs'
import { NOTE_TABS_CHANNELS } from '../src/shared/tabs'
import type { EditorSectionsApi } from '../src/shared/sections'
import { EDITOR_SECTIONS_CHANNELS } from '../src/shared/sections'
import type { ChapterEvents, ChaptersApi } from '@thockdown/notes/store/chapters'
import { CHAPTER_CHANNELS, CHAPTER_EVENTS } from '@thockdown/notes/store/chapters'
import type { ReviewFlagsApi } from '@thockdown/notes/editor/reviewFlags'
import { REVIEW_FLAG_CHANNELS } from '@thockdown/notes/editor/reviewFlags'
import { IMAGE_CHANNELS, type ImagesApi } from '@thockdown/notes/images/images'
import { eventSubscriber, invokeBridge, sendBridge } from '@thockdown/visualizer/shared/ipcContract'
import { WINDOW_CONTROL_INVOKE_CHANNELS, WINDOW_CONTROL_SEND_CHANNELS, WINDOW_EVENT_CHANNELS, type WindowControlsApi, type WindowEvents } from '../src/shared/windowControls'
import { EXPORT_CHANNELS, type ExportApi } from '../src/shared/exportApi'

// Every bridge below is built from its channel maps (see shared/ipcContract.ts).
const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
const send = (channel: string, ...args: unknown[]) => ipcRenderer.send(channel, ...args)
const on = ipcRenderer.on.bind(ipcRenderer)
const off = ipcRenderer.off.bind(ipcRenderer)

// --------- Expose some API to the Renderer process ---------
const noteLifecycleApi: NoteLifecycleApi = {
  ...invokeBridge<NoteLifecycleApi>(NOTE_LIFECYCLE_CHANNELS, invoke),
  onNoteDeleted: (callback) =>
    eventSubscriber<NoteLifecycleEvents, Electron.IpcRendererEvent>(NOTE_LIFECYCLE_EVENTS, on, off)('deleted', callback),
}

contextBridge.exposeInMainWorld('thockdownNotes', noteLifecycleApi)

const appStateApi: AppStateApi = invokeBridge<AppStateApi>(APP_STATE_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownState', appStateApi)

const onWindowEvent = eventSubscriber<WindowEvents, Electron.IpcRendererEvent>(WINDOW_EVENT_CHANNELS, on, off)

const windowControls: WindowControlsApi = {
  ...sendBridge<WindowControlsApi>(WINDOW_CONTROL_SEND_CHANNELS, send),
  ...invokeBridge<WindowControlsApi>(WINDOW_CONTROL_INVOKE_CHANNELS, invoke),
  // The page's own zoom (double size mode sets it from the main process via
  // webContents.setZoomFactor). Read synchronously by the custom cursor,
  // which has to convert its stored pointer position when the zoom changes.
  getPageZoomFactor: () => webFrame.getZoomFactor(),
  setPageZoomFactor: (factor: number) => { webFrame.setZoomFactor(factor); return webFrame.getZoomFactor() },
  onMaximizeStateChange: (callback) => onWindowEvent('maximizeState', callback),
  onCollapsedStateChange: (callback) => onWindowEvent('collapsedState', callback),
  onFullScreenStateChange: (callback) => onWindowEvent('fullScreenState', callback),
  onDoubleSizeAvailableChange: (callback) => onWindowEvent('doubleSizeAvailable', callback),
  onPrepareToQuit: (callback) => onWindowEvent('prepareToQuit', callback),
  onMediaKey: (callback) => onWindowEvent('mediaKey', callback),
}

const exportApi: ExportApi = invokeBridge<ExportApi>(EXPORT_CHANNELS, invoke)

contextBridge.exposeInMainWorld('windowControls', windowControls)
contextBridge.exposeInMainWorld('thockdownExport', exportApi)

const externalFilesApi: ExternalFilesApi = {
  ...invokeBridge<ExternalFilesApi>(EXTERNAL_FILE_CHANNELS, invoke),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  onOpenFile: (callback) =>
    eventSubscriber<ExternalFileEvents, Electron.IpcRendererEvent>(EXTERNAL_FILE_EVENTS, on, off)('opened', callback),
  onNoteFileChanged: (callback) =>
    eventSubscriber<ExternalFileEvents, Electron.IpcRendererEvent>(EXTERNAL_FILE_EVENTS, on, off)('noteFileChanged', callback),
}

contextBridge.exposeInMainWorld('thockdownExternalFiles', externalFilesApi)


const textureCacheApi: TextureCacheApi = invokeBridge<TextureCacheApi>(TEXTURE_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownTextures', textureCacheApi)

const spellCheckApi: SpellCheckApi = invokeBridge<SpellCheckApi>(SPELL_CHECK_CHANNELS, invoke)
contextBridge.exposeInMainWorld('thockdownSpellCheck', spellCheckApi)

const uiLoadoutApi: UiLoadoutApi = invokeBridge<UiLoadoutApi>(LOADOUT_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownLoadouts', uiLoadoutApi)

const soundscapeFileApi: SoundscapeFileApi = invokeBridge<SoundscapeFileApi>(SOUNDSCAPE_FILE_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownSoundscapeFiles', soundscapeFileApi)

const fileSyncApi: FileSyncApi = invokeBridge<FileSyncApi>(FILE_SYNC_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownFileSync', fileSyncApi)

const audioPlayerApi: AudioPlayerApi = {
  ...invokeBridge<AudioPlayerApi>(AUDIO_PLAYER_CHANNELS, invoke),
  onTagsRead: (callback) =>
    eventSubscriber<AudioPlayerEvents, Electron.IpcRendererEvent>(AUDIO_PLAYER_EVENTS, on, off)('tagsRead', () => callback()),
}

contextBridge.exposeInMainWorld('thockdownAudioPlayer', audioPlayerApi)

const noteTabsApi: NoteTabsApi = invokeBridge<NoteTabsApi>(NOTE_TABS_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownTabs', noteTabsApi)

const editorSectionsApi: EditorSectionsApi = invokeBridge<EditorSectionsApi>(EDITOR_SECTIONS_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownSections', editorSectionsApi)

const chaptersApi: ChaptersApi = {
  ...invokeBridge<ChaptersApi>(CHAPTER_CHANNELS, invoke),
  onChaptersChanged: (callback) =>
    eventSubscriber<ChapterEvents, Electron.IpcRendererEvent>(CHAPTER_EVENTS, on, off)('changed', callback),
}

contextBridge.exposeInMainWorld('thockdownChapters', chaptersApi)

const reviewFlagsApi: ReviewFlagsApi = invokeBridge<ReviewFlagsApi>(REVIEW_FLAG_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownReviewFlags', reviewFlagsApi)

const imagesApi: ImagesApi = invokeBridge<ImagesApi>(IMAGE_CHANNELS, invoke)

contextBridge.exposeInMainWorld('thockdownImages', imagesApi)
