import ReactDOM from 'react-dom/client'
import { installUncaughtFailureLog } from '@thockdown/audio/healthLog'
import App from './App'
import { installMediaKeyTrace } from './dev/mediaKeyTrace'
import { installDebugLogs } from './dev/debugLogs'
import { installBrowserMockBridges } from './dev/installBrowserMockBridges.ts'
import { installHoverTracking } from '@thockdown/interaction/hoverTracking'
import { installPressTracking } from '@thockdown/interaction/pressTracking'
import { installTouchInput } from '@thockdown/interaction/touchInput'
import { installMoveGate } from '@thockdown/interaction/moveGate'
import { setMusicListening } from '@thockdown/visualizer/sound/musicListening'
import { setMusicLibraryReads } from '@thockdown/visualizer/shared/musicLibraryReads'
import { desktopMusicListening, installDesktopSoundscapeSignals } from '@thockdown/visualizer/sound/desktopMusicListening'
import { installScrollTrackTokens } from '@thockdown/interaction/scrollTrackGeometry'
import { installTexturePorts } from '@thockdown/look/textures/textureStore'
import { beginBackgroundWork } from './shared/backgroundWork'
import { installEntryFieldOutsidePress } from './sidebar/entryFieldOutsidePress'
import { installFieldRightClickSelection } from './shared/fieldRightClickSelection'
import './fonts.css'
import './index.css'
import '@fortawesome/fontawesome-free/css/all.min.css'
import './styles/glyphs.css'

installBrowserMockBridges()
// First: it lets one mouse move per frame through to every other listener.
installMoveGate()
// Next: it must see every touch pointer event before any other window listener
// (the move gate passes touch through untouched).
installTouchInput()
installDebugLogs()
installMediaKeyTrace()
setMusicListening(desktopMusicListening)
installDesktopSoundscapeSignals()
if (window.thockdownAudioPlayer) {
  const library = window.thockdownAudioPlayer
  setMusicLibraryReads({
    getPlaylist: (slot) => library.getPlaylist(slot),
    getPool: (query) => library.getPool(query),     pathOfFile: (file) => window.thockdownExternalFiles?.getPathForFile(file) ?? '',
  })
}
// Generated texture masks are kept on disk between runs (IPC), and their
// generation turns the background-work indicator. Installed after the mock
// bridges, which supply the cache in a browser build.
installTexturePorts({
  cache: window.thockdownTextures
    ? {
        get: (request) => window.thockdownTextures!.getCachedTexture(request),
        save: (request, payload) => window.thockdownTextures!.saveCachedTexture(request, payload),
      }
    : undefined,
  beginWork: () => beginBackgroundWork('texture'),
})
installPressTracking()
installUncaughtFailureLog()
installHoverTracking()
installScrollTrackTokens(1)
installEntryFieldOutsidePress()
installFieldRightClickSelection()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <App />,
)
