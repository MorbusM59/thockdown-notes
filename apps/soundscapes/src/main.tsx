import React from 'react'
import { installMixPorts } from '@thockdown/visualizer/sound/mixTransport'
import { logPlayback } from './playbackLog'
import ReactDOM from 'react-dom/client'
import { installUncaughtFailureLog } from '@thockdown/audio/healthLog'
import { nativeMusic, type CarSettings } from './nativeMusic'
import { followCarVolume } from './mobileMusicPlayer'
import { MobileSoundscapeApp } from './MobileSoundscapeApp'
import { installEntryFieldOutsidePress } from '@thockdown/interaction/entryFieldOutsidePress'
import { keepFocusOnPress } from '@thockdown/interaction/focusOwnership'
import { installHoverTracking } from '@thockdown/interaction/hoverTracking'
import { installPressTracking } from '@thockdown/interaction/pressTracking'
import { installTexturePorts } from '@thockdown/look/textures/textureStore'
import { phoneTextureCache } from './textureCache'
import { installConnectedKeyboard } from './connectedKeyboard'
import { installTypedField } from './typedField'
import { installAudioRoute } from './audioRoute'
import { installNativeNotes } from './nativeNotes'
import { installWebLinkOpener } from '@thockdown/notes/reader/webLinks'
import { setRemoteImageRefusal } from '@thockdown/notes/images/remoteImages'
import { openAboutLink } from './about'
// The shared packages' styles: the soundscape panel is the desktop panel
// unchanged, and each package carries the rules for what it renders.
import './app.css'
import '@fortawesome/fontawesome-free/css/fontawesome.min.css'
import '@thockdown/adventure/icons/icons.css'
import '@fortawesome/fontawesome-free/css/solid.min.css'
import '@thockdown/interaction/glyphs.css'
import './mobile.css'

// The desktop's rules for every button, so the shared panel behaves the
// same here: the pressed look is app state (pressTracking.ts, since no
// stylesheet uses :active), and a press does not move focus
// (focusOwnership.ts) -- without it every tapped button kept focus. A name
// being typed is therefore left by a press outside it (entryFieldOutsidePress.ts).
installPressTracking()
// Before what leaves a field on a press: it has to know of the press by then.
installTypedField()
installConnectedKeyboard()
installEntryFieldOutsidePress()
installUncaughtFailureLog()
installHoverTracking()
// The layouts' textures, generated on the device like the desktop's and kept
// in Cache Storage (textureCache.ts).
installTexturePorts({ cache: phoneTextureCache })
// The output device the beat delay is kept for (audioRoute.ts).
installAudioRoute()
// The mix transport's Playback log (mixTransport.ts).
installMixPorts({ log: logPlayback })
// mouse-default: focus suppression, which only the mousedown default controls
window.addEventListener('mousedown', keepFocusOnPress, { capture: true })
// The notes: their files through Android's pickers, web links in the browser,
// and no picture from the web, as the app has no network permission.
installNativeNotes()
installWebLinkOpener(openAboutLink)
setRemoteImageRefusal('Pictures from the web are not shown')

// Adopt changes made with the page closed before its effects publish stored defaults.
function mount(car: CarSettings) {
  if (car.music !== undefined) followCarVolume(car.music)
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <MobileSoundscapeApp car={car} />
    </React.StrictMode>,
  )
}

if (nativeMusic) void nativeMusic.takeCarSettings().then(mount, () => mount({}))
else mount({})
