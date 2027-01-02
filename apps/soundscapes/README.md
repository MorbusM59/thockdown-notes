# Mobile soundscape app

The desktop soundscape panel and engine, alone, as an Android app (iOS later).
The whole interface is `SoundscapeControls` from
`packages/soundscape/SoundscapeOptions.tsx` plus an on/off switch and a master
volume, which the desktop keeps on the audio bar instead. Nothing here is a
copy: the panel, the engine (`packages/soundscape/SoundscapeEngine.ts`), the worklet
(`packages/soundscape/soundscape-generator.js`) and the settings model
(`src/shared/soundscape*.ts`) are the desktop's own files, so a change there
reaches both.

## Look
Any of the desktop's ten factory visual presets, chosen in the Master section
(one button, `LookButton.tsx`, showing a moon: a tap switches between light
and dark mode, each returning to the preset last used in it, and a drag up
or down steps through the current mode's five, showing the preset's icon
while it does and for two seconds after; Paper in light
mode and Dark (Default) in dark, starting in dark mode; kept in
localStorage by `preferencesStore.ts`).
What plays follows every step of a drag; storing it and handing it to the
native session waits for the drag to rest (`restingWrite.ts`). They are drawn by the same code the
desktop uses (`packages/look/loadoutTheme.ts` for the variables, filter and
overlays, `packages/look/ThemeLayers.tsx` for the glaze and blend layers;
icons and names from `packages/look/presets.ts`), inside the same frame
elements, so a change to a preset reaches both. Textures are the one part of
a preset the phone does not draw: they are rendered by a worker and cached by
the desktop's main process. The desktop's custom layouts are not offered.

## Playback: what is shared, and what is Android's alone
The SOUND is shared: the generator (`packages/soundscape/soundscape-generator.js`),
the settings model, the mix's numbers (`soundscapeMix.ts`: mix gain, the
space's return, the compressor's curve), the impulse response
(`@thockdown/audio/room.ts`: size and foliage), brilliance's bands and loudness
makeup (`@thockdown/audio/brilliance.ts`, built from one list on both), and the rule that a change of soundscape is a
crossfade between two voices. HOW it reaches the speaker is not:
- **On desktop** (and in a plain browser, or a WebView too old to provide
  the sandbox) it plays LIVE (`soundscapeLivePlayback.ts`): the generator in
  an AudioWorklet and the browser's own ConvolverNode and
  DynamicsCompressorNode, so a slider is heard at the next audio block.
  The desktop rendered ahead for a while, inherited from this app, and every
  slider became a remote control: each change discarded the queued audio
  and re-rendered it, and a room change outlasted the splice margin and
  crackled. Nothing on the desktop needed rendering ahead.
- **On Android** the soundscape is rendered AHEAD of playback by
  `packages/soundscape/soundscapeRenderAhead.ts` (the generator, then the mix in
  JavaScript, `soundscapeMix.ts` -- the space as a partitioned convolution,
  the mix gain, the bus compressor -- because the sandbox has no Web
  Audio), keeping ten seconds of finished audio queued, in the app's native
  service, never in the WebView: the
  same renderer, built as one script (`packages/soundscape/soundscapeSandbox.ts` ->
  `app/src/main/assets/soundscape-renderer.js` in the Android project, by
  `apps/soundscapes/vite.renderer.config.ts`), runs
  in a JavaScriptSandbox (`androidx.javascriptengine`, a V8 isolate the app
  owns) driven by `SoundscapeRenderer.java`, and the app's one output
  (`AudioOutput.java`) plays it from a queue in the app's process
  (`OutputLane.java`, one per source: the soundscape and the music), the
  lanes summed and limited (`OutputLimiter.java`, the desktop's shared
  limiter) before the platform's AudioTrack. The web page only sends settings and the volume
  (`nativeSoundscapePlayback.ts`).

The MUSIC plays the same way, in its own lane: `MusicRenderer.java` decodes
the songs (`SongDecoder.java`) and drives the music renderer
(`src/musicSandbox.ts` -> `assets/music-renderer.js`), the desktop's player
graph as a block renderer, under a process-wide `MusicSession.java`. The
VISUALIZER reads it through `packages/visualizer/sound/musicListening.ts`'s
port, supplied by `src/nativeMusicListening.ts`: the clock from the player's
`heard` reports, the song for the beat analysis served to the page by
`MusicFileServer.java` (only files under a folder the reader picked), and
the spectrum computed by the music renderer from what it renders
(`packages/visualizer/visualizer/spectrumFrames.ts`, the desktop analysers'
arithmetic), only while a spectrum is shown and the page is visible.

Android keeps at most 512 lasting read permissions an app (128 before Android
11) and drops the oldest for one more, without saying so. So a folder or file
picked inside a folder already allowed is read through that one
(`musicLibrary.ts`'s `reachPick`), a whole folder added later takes over the
picks inside it (`mergeSources`), a permission goes back once no set needs it,
and a pick past the limit is left out with a notice in the Songs dock. This
holds for the phone's own storage and cards, whose document ids are paths;
files from the picker's Audio, Recent or cloud views each take a permission.

How it got here, because each step was measured on a device:
1. In the WebView, the generator on the audio thread clicked under load:
   the output buffer was raised to the browser's maximum.
2. Render-ahead in a worker changed nothing for the gap on an app switch;
   diagnostics showed audio queued in the WebView and its OUTPUT stalling
   (six underruns, a second in all, with the player never dry).
3. Playing from a native queue fixed the switch, but playback stopped
   about 100 s into the background: the web page's JavaScript, worker
   included, is paused there, and the native queue ran dry ten seconds
   later. Hence rendering in the service itself.

Outputs are plain queues at absolute frame positions. A settings change is
spliced a margin past the playhead and crossfaded by the RENDERER from its
history of what it sent (50 ms). The generator and the mix are REWOUND to
that frame first, from a checkpoint the renderer keeps at every point of
its splice grid (about 85 ms), so everything the change does not touch
carries on sample for sample: turning one channel off removes that channel
and nothing else. Without the rewind they carried on from where rendering
ahead had got to, ten seconds later, and every gust, swell, peal and chime
pattern jumped at each change. A new room (size, foliage) is the
one expensive change -- about a tenth of a second to build, longer than a
splice's margin -- so it is built only once half a second is queued again,
then spliced in at the playhead (`soundscapeRenderAhead.ts`, THE ROOM). Every change of what is heard fades by
the named fades of `docs/fades.md` (a change of soundscape: an instant
fade-out, then a fresh voice rising over the short fade from its first
rendered sample, not from the moment of asking; schedule playback: the long
fade); on Android the playhead is read in the same
process at the moment of the change, so the margin only covers what the
device has already been handed (its buffer and one writer block).

**Measured against the Web Audio graph the mix replaced**, on the same
generator output for all six factory soundscapes (20 s each at 48 kHz): the
convolution equals the ConvolverNode's to within 1e-7 of full scale, and the
compressor, which uses Chromium's static curve and makeup gain
(`dynamicsCompressor.ts`), matches the node's loudness to 0.00 dB in every
100 ms window, with correlation 1.000.

Samples cross from the sandbox as 16-bit at half scale (`halfScalePcm.ts`;
the native side applies the volume and doubles them back), so a mix above
full scale before the volume is not clipped early. The sandbox needs a
WebView of about version 110; `soundscapeSandbox.test.ts` runs the shipped
bundle in a context with no web APIs, as the sandbox has none.

### One way in: the Transport

Everything that starts, stops, picks or switches what is heard reaches the sessions through `Transport.request(source, intent, detail, apply)`. That covers the page's plugins, the media session (lock screen, notification, headphones, Android Auto), the widget, the schedule's alarms, the timer running out, the audio connection's halts and lifts, and the app's move to and from the background. Each request runs the same steps in the same order:

1. One `transport:` line goes to the Playback log, with the output's depth and both sessions' state.
2. `Transport.decide` gives the outcome. A play from outside the app while disconnected only lifts the halt (LIFT_ONLY). Any other request of a listener (app, media, widget) first collapses a deep or draining device buffer, so it is heard now (PRESS). The schedule, the timer and the system never collapse it.
3. The caller's own code runs.

`TransportRulesTest` holds the rules as a table. `TransportContractTest` fails on a session verb, or a halt, depth or press of the output, called anywhere but inside a request. A Playback log line about a session with no `transport:` line before it is a way in that was missed. The page's own transport tap (`mixTransport.ts`'s `toggleMix`) makes the halt decision before it sends anything, and the desktop shares it.

## Launch

The app opens as one field, then an image on it, then the finished page. The system splash is `launch_background` alone (`#04070F`) with an empty icon: whether the system splash shows an icon at all is the LAUNCHER's choice, and many third-party launchers do not ask for one, so an icon there would appear on some phones and not others. The app's first frame is the launch overlay (`MainActivity`): `launch_image` (`drawable-nodpi/launch_image.webp`, 1500px wide, whose edges are the background colour) centred on the same colour, 80% of the screen's shorter side wide and as tall as its aspect ratio makes it, added to the decor view so it covers the system bars too. It stays until the page reports, through `LaunchPlugin`, that it shows the state it will keep: the theme is applied in a layout effect, so it is in place before the frame is painted, and `launchHandover.ts` reports two animation frames after the commit in which the playback mode is settled and, where a native session exists, followed once, so a session that outlived a recreated activity never shows stale controls first. The overlay then fades over 200ms. The bars' icons start light (over the overlay's dark field) and take the look's style once the overlay is released.

The page draws under both system bars from its first layout: `capacitor.config.ts` gives Capacitor's SystemBars the `initialViewportFitValueHint` of `cover`, which `index.html` declares. Without the hint Capacitor padded the WebView clear of the bars until the page had committed and it had read the meta tag, so the navigation bar's strip showed the bare window and filled in afterwards. The bars' icons follow the look's mode rather than the phone's night mode, because they sit over the page.

## Layout
Portrait (`android:screenOrientation` in the manifest): the panel is one
six-column grid laid out for a phone held upright. The one exception is an open
NOTE IN LANDSCAPE, which a button of the Editor's dock and of the keyboard's context bar asks for, and a hold
on the Reader's full screen button
(`wantsLandscape` in `MobileSoundscapeApp.tsx`, by way of `useDisplayMode.ts` and
`MainActivity.setMode`) and which is a real rotation by Android, unlike the turned
visualizer: so its home gesture is below the keyboard and the keys are heard and
felt natively as ever. What is drawn goes by how the screen stands
(`useWideScreen`), never by what was asked, since the turn comes some frames
later. It is one class, `is-landscape`, and one block of `mobile.css`: the note
between two side docks, each as wide as half the upright screen and out to the
screen's edge: a camera in it is ignored on purpose, or one dock would be the
narrower (`MainActivity.layOutUnderCamera`). The section bar is
split over their tops and the dock over their feet. What stands in a corner of the
screen is rounded as the screen is (`--screen-corner`, `screenCorners.ts`): the
reader sets how round, for the phone and not for a keyboard, since Android reports
far less than the eye sees; until then it is 35, or Android's radius where that is more. The keyboard is laid out as
upright and its halves moved into the corners (`keyboardLayout.ts`'s `split` and
`inCorners`), as large as upright unless it is too tall. The visualizer, the
keyboard's settings and every other tab are upright. Check:
`verifyPhoneLandscape.mjs`.

- `apps/soundscapes/src/` — the web app: `MobileSoundscapeApp.tsx` (the screen),
  `preferencesStore.ts` (localStorage, through the desktop's sanitizer),
  `backgroundAudioHost.ts` (the interface to the native side),
  `sessionEntries.ts` (what the media controls step through),
  `soundscapeFiles.ts` (export and import).
- `apps/soundscapes/android/` — the Capacitor Android project. The hand-written
  native code is in `app/src/main/java/com/thockdown/soundscapes/`: the
  plugin, the session, the service, the renderer, the output, the clip
  renderer and the shared sandbox. The launcher and notification icons are
  generated from `assets/icon.png`.
- `capacitor.config.ts` (this folder) — points Capacitor at both; run
  Capacitor commands from here.

## The session, regular mode and the schedule
On Android the soundscape belongs to a process-wide SESSION
(`SoundscapeSession.java`), not to the web page: it owns the renderer and
the output, outlives the page, the activity and the plugin, and is drawn by
a mediaPlayback foreground service (`SoundscapePlaybackService.java`) as a
notification and a lock-screen entry with previous, play/pause, next and
close.

Two things decide what is heard, combined in the session and nowhere else:
REGULAR MODE -- stopped, playing the soundscape the listener chose, or
paused on it -- and THE SCHEDULE, on or off, with the soundscape of its run
in progress. Regular mode playing or paused OVERRULES the schedule; stopped
hands over to it (its run's soundscape, or nothing, which ends the session).
Choosing a soundscape plays it in regular mode and never touches the
schedule; the power button plays and pauses, and a long press on it stops
regular mode; closing the app (the service's `onTaskRemoved`) stops it too;
pause always silences -- pausing the schedule's run makes it regular mode,
paused on that soundscape; a run's start ends a paused regular mode (a
forgotten pause must not silence tomorrow's run) but never a playing one.
A stop hands over within ten seconds, or fades out over two with no run in
progress (the schedule's own changes take a minute). A tap on the schedule's
button opens the schedule, a page of the dashboard; a hold toggles it. Its icon
is dimmed while the schedule is off and glows while what is heard is the
schedule's, from the moment of the hand-over, while the old soundscape is still
fading; the notification says "Playing", "Paused" or "Scheduled until
07:30".

The page drives regular mode while it runs: the engine's playback
(`nativeSoundscapePlayback.ts`) PLAYS the session on opening and PAUSES it on
closing; a stop is its own call, made first, so the engine's closing pause
that follows is ignored (and so is its fade-out to silence, which would
otherwise silence the schedule taking over). The page also PUBLISHES what
next and previous step through (`sessionEntries.ts`): every soundscape in the
listener's own order, as on the desktop (`orderedSoundscapePresets`; there are
no unsaved changes, an edit is written to the soundscape that plays), each with the
configuration the engine would send, so the session can switch with the
page paused. Changes the session makes itself (media controls, the
schedule, closing the app) are reported (`sessionChanged`), and the page asks
for the state at startup and on returning to the foreground; a stop's
outcome is returned to the call. The session reads the schedule's current run from the stored
schedule whenever it settles, never from a value carried between alarms,
so a restarted process or entries edited under a run are followed. The
schedule's events are at minutes of the WEEK from Monday 00:00, worked out
in `schedule.ts` from its entries, so the native side restates no rule. An
entry is a whole SOUND: where entries overlap the highest owns all of it, and
each event carries its MIX (each channel's gain, the phone's media volume,
the music's soundstage), which scheduled playback plays at whatever the live
volumes, channel switches and soundstage are (`DeviceVolume.java` sets the
phone's volume per entry and puts it back when no run is left, unless the
listener moved it meanwhile). The entry docked for editing is AUDITIONED:
heard as it would play, overruling everything, every edit at once, and the
sound before it brought back over the short switch fade when the dock
closes (`SoundscapeSession.audition`, `MusicSession.audition`). A song tapped
in the song sets is an audition too, played by `SongPreview.java` beside the
regular music, which is held where it is: never by the page, whose sound is
another app's to Android and takes the audio focus from the service. The
renderer skips a configuration identical to the one in force, so the page following the session changes
nothing audible.

Without the JavaScriptSandbox (a WebView older than about 110) the web
playback is used instead: it plays only in the foreground and has no
session, controls, clips or saving to files.

### Android Auto (and other media browsers)

All builds advertise the media browser. Android Auto controls navigation
after a playable tap. The older template prototype is unregistered.

- **Presets** starts with a protected snapshot of the phone settings at
  connection. Disconnect restores those settings without issuing Play.
  Saved presets store the mix, stage, scene, playback order, sets and
  filters. Selecting one keeps the current song if eligible. Its songs and
  soundstage reach the renderer as one change (`MusicSession.recall`), as a
  selection rather than the whole library; the page and the files follow.
- **Library** browses soundscapes, artists and albums, folders and sets.
- **Tags** narrows the active pool by genre, subgenre, grouping and
  Soundkeeper tags. The first row clears selected tags when present.

**Both CHANNELS are held
natively** (`MusicSession.setChannel`, `SoundscapeSession.setChannel`, whose
output volume passes through `heard()`), never in the page, because the car
acts with the page paused: the page's toggles follow them (`channel` events,
`SessionState.channel`). The car's PLAY is the app's transport
(`mixTransport.ts`'s `toggleMix`): it starts the music when its channel is
in, rather than only resuming music already open, and plays the soundscape;
"playing" is what is HEARD, so a soundscape switched out of the mix does not
read as playing, and is not rendered either (`OutputLane`, UNHEARD). A set or a filter chosen in the car switches the music in,
since its rules run in the music renderer. Play with no session plays the
soundscape last chosen, or the first. The song and
the place in it outlive the process too (`MusicPlace.java`: written on a
pause, the timer's end being one, another song and a seek, and every 15 seconds of playing), shown
paused by the next start and played on from there. Because the car may connect
before the page has run since the process started, the session STORES the
published list and the last choice (`saveLibrary`/`loadLibrary`). Before
anything has been published (a fresh install), it reads the factory
soundscapes from `factory-soundscapes.json`, written into the assets at build
time by `apps/soundscapes/scripts/writeFactoryLibrary.ts` from the same `sessionEntries` the
page publishes with. Bound with
no session, the service stays out of the foreground and reports STOPPED; a
session starting while bound still starts the service, so it outlives the
binding (`started`). Media3 was not used: its session wants a `Player`, and
ours is the renderer; the platform classes are what the service already
used for its session and notification. Test with Google's Desktop Head Unit.

#### Playback modes

The playback view has four menus. With music enabled, Next Song is
paired with Like in Mix or a jump to the next artist or folder. Mix
shows the signed rating before the title. In each menu
two contextual actions take the unreserved skip slots. The host decides
placement and overflow. Play/pause and hardware skips keep their normal
meaning: the skip actions are left out of the published state so the host
draws ours, and the platform drops the skip keys of a session without them,
so `MediaKeys.java` reads the keys itself. Every key that arrives is a
`media key:` line in the Playback log. The shared session also serves other surfaces such as the lock
screen. Repeating an active choice returns home, as does ten seconds of
inactivity.

| Menu | Left pair | Direct choices |
|---|---|---|
| Volume | Adjust by five percentage points | Music, soundscape, disable selected channel, reset both to 100% |
| Source | Rate in Mix, jump groups in Artist or Folder, step scenes in Soundscape | Mix, Artist, Folder, Soundscape |
| Soundstages | Cycle all factory and custom stages | Muted, Neutral, Crisp, Thocky |
| Timer and schedule | Adjust the selected duration | Start/disable timer, save duration, restore and start, toggle schedule |

Selecting a disabled channel enables it. Disabling preserves its volume.
Reset enables both channels. Stage shortcuts apply and exit immediately. The stage
name remains in brackets in the recording subtitle. Scene navigation preserves the music
order. Ratings change by one step without skipping. Group jumps wrap
through the active queue and start the first track in the adjacent group.

The queue's title names how the pool was built
(`packages/visualizer/shared/poolSources.ts`): the sets, then the artist
(album) or folder, the tags and the text filter where they narrow it, as in
`Set A | /electronic | <DnB>`, and the car's preset subtitles use the same rule
(`PoolSources.java`, held to the same cases). The phone always names the pool
under the playing song, and the play order button's icon is dimmed unless
something narrows it. A
tap on a pool list divider makes the same artist, album or folder choice the
car's Artists and Folders menus make; a choice no divider could draw (another
play order, or no song of the active sets under it) is dropped on the phone's
next catalog write.

Timer adjustments stop the timer. The title shows the live
countdown or, in the timer menu, the selected duration when idle. All four
direct timer actions return home. Restore starts a fresh interval, using
the current duration if none has been saved. Schedule uses the widget's
exact-alarm permission.

Music metadata requests artist and album on one line and the stage and
scene on the next. The host controls wrapping and glyph presentation.
Soundscapes, Sets and Filters mark selections with a black shogi piece.
Sets also mark inactive rows with a white piece.

The volume percentages use the phone's perceptual curve. Generated
`playback-options.json` supplies the same curve, timer durations, fades and
factory stages even before the phone UI opens.

Volume and Source use temporary titles and artwork. On the head unit
check cold start, queue order, tab retention, channel fades, stage exits,
timer preview, the ten-second timeout and phone synchronization.

### The home-screen widget

`HomeWidget.java`, a fourth view of the session beside the notification, the lock screen and the car, in plain RemoteViews (no Glance: the app has no Kotlin or Compose, and both would cost megabytes for a few rows of buttons). Four layouts handed to the launcher together, which picks one per size on Android 12+ (before it, the 4x1 at every size): 2x1 art, play, next; 2x2 art and play over the music and soundscape toggles; 4x1 adds the title and the line Android Auto shows under it (`SoundscapePlaybackService.shown`, the one definition both read); 4x2 adds a second row of music, soundscape, schedule, visualizer and next, on one grid of five cells with the first row so next sits under play; 4x3 adds the song's progress (a Chronometer the launcher ticks, a bar redrawn at each tenth of the song while the screen is on) and soundstage and soundscape steppers. A soundscape stepped while none is heard is only chosen, as on the dashboard (`SoundscapeSession.controlStep`). Updates are pushed only on change: `refreshIfRunning` and `sourceChanged`, which every state change already calls, call `HomeWidget.changed`, coalesced per main-thread turn and skipped when the drawn state is the same; `updatePeriodMillis` is 0. Transport taps go to the service as the notification's do, toggles and steppers come back as broadcasts; a widget tap is a user interaction, which is what allows either to start the foreground service. The art opens the dashboard's pool song list, the text the dashboard, the eye the visualizer (`MainActivity.LAUNCH_TARGET`, `LaunchPlugin.takeTarget`, `src/launchTarget.ts`). The schedule switches on from the widget only when exact alarms are granted; otherwise its button opens the app. A widget cannot load the app's fonts: it is drawn in the system font.

## Clips, export and import
- A CLIP is the current soundscape rendered OFFLINE, two minutes to an hour
  long (a drag up or down on the clip button steps through 2, 5, 15, 30 and
  60 minutes, shown while dragging and for two seconds after; the same
  `useStepDrag.ts` as the look button)
  (`ClipRenderer.java`): the same renderer in its own isolate of the shared
  sandbox (`SharedSandbox.java`, because a process can connect only one),
  stepped as fast as it renders, encoded to AAC in an .m4a (Opus files need
  Android 10; the app supports 8) and saved where the reader chose in the
  system's "Save as" dialog -- asked BEFORE rendering, so it does not
  interrupt a minute later, and cancelling it cancels the clip. At the
  soundscape's own level: the listener's volume is not part of it.
- EXPORT and IMPORT share one button in the Master row (a tap imports, a
  long press exports) and are the desktop's (`packages/soundscape/soundscapeFileActions.ts`)
  through a phone implementation of `SoundscapeFileApi`
  (`soundscapeFiles.ts`): saved through the system's "Save as" dialog (the
  Storage Access Framework, so the reader picks folder and name, as on the
  desktop) and opened with the system file picker. Not the share sheet,
  which only hands a file to another app.

## Tabs
The TAB BAR holds the tabs, the SECTION BAR below it the sections of the one
chosen (`mobileTabList.ts`; both are drawn as the desktop sidebar's rows, `sidebarFrame.css`).
Below the page is the DOCK, which starts with the CONTEXT BAR. The names are
working rule 8.2's.
What is shown is always one page, stored as such; its tab follows from
it. A tab without sections has a section bar of blanks and the info button.

- **Soundkeeper**: the desktop's sections (`SOUNDKEEPER_TABS`) but the schedules,
  opening on the Dashboard, and the info button in the section bar's last cell (a tap
  opens the user guide, "Help" below; a hold opens ThockQuest). The dashboard dock's
  schedule button leads to the schedules, a page of Soundkeeper without a place in
  the section bar, and a hold on its soundstage button to Soundstages. The Dashboard's
  context bar says how the pool was built, and a tap puts the two fields narrowing it there, the
  filter and the tags; in the other sections it explains the control touched last, and holds the
  field a name in the dock is typed in (`packages/interaction/barField.ts`). The audio outputs
  are behind a hold of play, the play presets behind a button of their own; the dock's places
  are `packages/visualizer/soundkeeper/dockGrid.ts`'s.
  The dock's blanks are places kept free.
- **Visualizer** starts the visualizer; it has no page. Its settings are
  Soundkeeper's Visualization section.
- **Notes**, for writing: a list of notes, or the open one. While it is shown its place in the tab
  bar is a plus: a new note, open in the Editor with the keyboard out (`createNote`; an open note
  that is still empty is that one). Its section bar is full: the
  lists (`noteSections.ts`: pinned, by date, by category, the Trash; a tap closes the
  open note), the note's button and the info button. One of them is lit, saying what is shown: a
  list, or with a note open its button alone, or the guide. The note's button goes back to the
  note last open (`openLast`) from a list, and a hold on it switches between the Editor and
  the Reader, a note being open or not; its icon says which. Notes open in that mode, a new one
  in the Editor. Over an open note the bar says its title instead (`OpenTitle`,
  `MobileTabs.tsx`): a tap on it shows the six buttons, and a tap on anything but the five leading
  elsewhere shows it again. What acts on the open note is in its
  dock; a card by date has Send to the Library and the Trash. By date and the Trash list cards, the pinned notes are the same cards in a grid of three,
  and by category is drawn as the pool's songs are (`NotesList.tsx`). A card says what was last
  written in the note, read from its newest undo step (`packages/notes/store/lastChange.ts`).
  Nothing pins a note yet: the section lists those with the tag `pinned`.
- **Library**, for reading: a list and an open file of its own, always in the
  Reader, never changed from there. Its section bar is made as Notes' is (`librarySections.ts`):
  pinned, by folder, by tag, the VAULT (the notes sent there, the last one first; they stand under their
  folder as well), the book last open, and the info button. Nothing pins or tags a book yet, so those two
  sections are empty. A card has a pen, which opens the note a text was sent from or makes one of it and opens
  that (`writeIn`), and that of a sent note a clock for its versions.
- **Layouts**, over **Keyboard**: the thumb keyboard's settings, with the keyboard
  and a strip to type in, whether a note is open or not. Both have the desktop's
  FACTORY PRESETS in the section bar, with its light and dark switch or its mute at the
  end, and in the context bar what the desktop docks:
  the active preset's icon, name, reset and restore or trash. Nothing of a layout
  can be changed on the phone yet, so the context bar only names it and its page is empty.
- **Options**: UI font, the library folder with the notes' backup, import and export, debugging, about.

The back gesture undoes one step at a time and leaves the app from the Dashboard alone.
`backStep` in `MobileSoundscapeApp.tsx` is the one list of those steps, and the only
one that asks Android for the gesture.

`node apps/notes/scripts/perf/verifyPhoneTabs.mjs` goes through all of them, and
`verifyPhoneBack.mjs` back out of each.

## Notes
NOTES are written and live in the app's own database; the LIBRARY is read, and is the
`.md` and `.txt` files of the folders and files the reader picked. Nothing the app does
in one shows in the other but by the reader's hand: Send to the Library puts a copy of a
note there, and the pen on a file's card makes a note of it (Copy to Notes of a whole folder's files) with the
pictures beside it, which then goes its own way. No file of the library is ever changed. `noteStore.ts` shows one of the two at a time, each with its own open text
(`showShelf`), in the same Reader (`MobileReader.tsx`, over
`packages/notes/reader/useReaderPane.tsx`) and Editor. The Library opens files in the
Reader only and borrows the Editor's frame for speed reading's boxes.

The Editor and the Reader are two modes of one note, a hold on the note's button in the section bar, or
Escape on a connected keyboard, switches between them. A note tapped in the list opens in
the one chosen last. While no note is open, both show the one list.

THE NOTE LAST OPEN is kept behind the lists (`NotesState.kept`), its text, undo history and built
page with it, so that it is back in the frame the note's button is tapped. It is saved as it is left,
and its page sleeps: `content-visibility: hidden` leaves it unstyled, not laid out and not drawn, and it has no keys
(`isShown` in `MobileReader.tsx` and `MobileEditor.tsx`). Its dock is not kept but its height is (`DockFrame`), or a text at its end would be
moved in the taller page. Whatever still moves the text stops as it is left. One note is kept, in the mode Notes is in, until another text opens,
in Notes or the Library, or it goes to the Trash. Whatever works on the open note asks `open`, which is null
meanwhile. `apps/notes/scripts/perf/measurePhoneNoteReturn.mjs` times the way back.

THE NOTE DATABASE is one SQLite file in the app's storage (`NoteDatabase.java`), with the
desktop's tables and rules (`packages/notes/store/`). Those are written against a
synchronous database, so they run in a worker (`notesDatabase.worker.ts`, `phoneNotes.ts`),
whose calls wait for their answers (`nativeSql.ts`); the page asks the worker
(`notesDatabase.ts`) and never waits. A call costs some 13 ms on Joe's phone however
little it asks (`apps/soundscapes/scripts/measureNoteDatabase.mjs`), so `sqlOverCalls.ts`
holds a transaction's writes back until its next question, and `phoneNotes.test.ts` holds
the common operations to their number of calls.
- THE LIST is filtered from memory (`packages/notes/store/noteIndex.ts`), last edited first;
  it stands still while a note from it is open. A note is called by its first line, and has
  no other name. Without archive, timeline and snapshots, on purpose (Joe, 2026-12-31): the
  filter takes the archive's place, and lasting undo the timeline's. The filter is one for all
  sections: words, in the dock's context bar as the Dashboard's pool line is (a tap puts the
  field there, a hold takes the filter off), and the desktop's months and years below it
  (`packages/notes/list/dateFilter.ts`).
- SAVING: 350 ms after an edit, at the latest a second after the first one while typing goes on, and when the note or the app is left. A
  text the database did not take is kept while the app runs and tried again, when the app or
  the note is left at the latest. `noteLoss.test.ts` edits, refuses writes and closes the app at
  random, sends notes to a folder that refuses files and restores versions, and holds that no text is lost, nothing in the library changes, and undo only ever leads to texts the note had.
- UNDO OUTLIVES THE APP (`noteUndo.ts`, over `packages/notes/editor/UndoHistoryScope.ts`'s
  `LastingUndo`): at least 1,000 steps a note, 1 MB of them stored, written with the text in one
  transaction and only the new ones. Steps are places in the text they were made in, so
  they count for exactly that text and are left out over any other. Typing after undoing
  past where the note was opened keeps the text from before as one step.
- THE LIBRARY FOLDER (`libraryFolder.ts`, chosen in the Options) is the one the app writes to.
  `NoteBackups.java` copies the database to its `Backup/`, at most once a day and when something
  changed: written under another name, read back, compared, looked through and only then
  named, the last one of each of the last three days with one kept, and only this database's own older ones deleted. The time in
  a name is past every other's there, so a clock set back does not make the last copy an old
  one. Choosing the folder in an app without a single note puts the newest copy with notes in
  the database's place, one of another database before its own older ones, unless one was written while it was fetched (`NoteDatabase.replaceEmpty`).
  Export writes all notes as Markdown files into a new folder there.
- SENDING A NOTE (`sentVersions.ts`) makes it a DOCUMENT of the library folder, one folder
  a note: `Trip plan/Trip plan 2026-12-31 14.05.md`, the pictures its versions show in
  `pictures/`, and a record of each version in `.thockdown/` (the note's ID, the version's
  number, hashes of the text and of its pictures). The records alone link the two, so the
  text says nothing of it, a renamed note still finds its document, and a backup put back
  brings the same IDs. Sending only ever adds files, each there whole or not at all
  (`NewFiles.java`), the text last: a version counts once its text is there, so what is cut
  off changes nothing, and the next sending makes it anew. A note the document has already
  adds nothing. The Library lists a document once, as its latest version, and its pen opens its note
  as it is now; without its records it is files like any other.
- VERSIONS of a document are listed from its card, each to be read, and to be restored by a
  long hold: the note then has that text as one more undo step (`storedUndoHistory.ts`'s
  `stepReplacing`), out of the Trash if it was there. One deleted for good is there again
  under its old ID, so its document stays its own. The worker writes it only over the text
  the step was made for (`phoneNotes.ts`'s `restore`).
- ANDROID'S OWN CLOUD BACKUP takes the app's settings and never the notes (Joe,
  2026-12-31; `res/xml/data_extraction_rules.xml`), so after a reinstall the settings may name
  folders the app has no access to: picking one again keeps its permission anew.
- WHAT WAS THERE BEFORE THE DATABASE (`oldNotes.ts`): picked folders and files are in
  the Library; edits that had not reached their file, and files the app kept itself,
  became notes.

A library file is read when it is opened and again whenever the app comes back to
the tab. The permissions are kept by `DocumentGrants`, the one owner of them, beside the
music's: Android keeps at most 512 for an app, and a folder counts as one.

- `noteLibrary.ts` is the Library's list (pure), `noteStore.ts` the state, `NotesList.tsx`
  the lists of notes, `NotesTab.tsx` the Library's, and the docks.
- Pictures and links a library file gives relative to itself work inside the
  picked folder (`packages/notes/reader/besideNote.ts`, which the desktop's
  external notes use too): `noteBeside` and `pictureBeside` in
  `noteLibrary.ts` find them. A file picked by itself has nothing beside it,
  since Android gives access to that file alone. After a link, the back
  gesture returns to the note it was in.
- A book is one file, and its CHAPTERS are its headings
  (`packages/notes/text/chapters.ts`, over the heading scan the desktop's
  generated Table of Contents uses). The dock names the one the reader is in;
  a tap on it lists them in place of the text (`NoteContents`), and a hold on
  previous or next goes between them (`noteStore.ts`'s `stepChapter`). Both
  only move the note's place, so they work whether its page is mounted or not.
- THE EDITOR (`MobileEditor.tsx`) is the desktop's own
  (`packages/notes/editor/CM6Editor.tsx`) in the frame every tab has, with a
  font setting of its own (`editorFont.ts`). It opens at the place the Reader
  left and the Reader at the Editor's, through the one place the store keeps
  (`notePlace`); the caret is kept apart, per note, while the app runs. **It
  is not a text field** (`EditorHost.input` is `'keys'`), so Android's
  keyboard never opens over it: the text only takes the focus, and a tap
  places the caret by the editor's own hand, since a browser does that for
  text fields alone.
- TYPING comes from a connected keyboard, as `keydown` on the text and nothing
  else (`packages/notes/editor/keyInput.ts`): a character goes through the
  editor's own input handlers, any other key through its keymaps, so the
  shortcuts and the rules for lists and tables are the desktop's. The app's
  own keyboard comes in by the same door (`pressKey`), as the
  accents typed with two keys do: Android puts those together for text fields
  alone, so `DeadKeys.java` does it while the Editor shows, taking the two
  keys before the page sees them (`connectedKeyboard.ts`).
- THE THUMB KEYBOARD (`src/thumbKeyboard/`) takes the place of the Editor's
  dock, one or the other (`keyboardShown` in `noteStore.ts`, kept over a
  start). `keyboardLayout.ts` works out its keys from the measures the reader
  sets (`keyboardShape.ts`), in percent of its width; `keyBar.ts` the KEY BAR;
  `keyboardKeys.ts` what the letters' keys
  type and what a slide makes of it; both are pure. WHERE A KEY STANDS, HOW LARGE
  IT IS DRAWN and HOW NEAR ITS MIDDLE A TOUCH MUST BE are apart: neither size
  moves a key (nor do `letterSize` and `radius`, which is the layout's while it is null), drawn keys may overlap, and a touch between the circles types
  nothing, on purpose. The circles are at most as large as the two nearest
  keys let them be. Where a half has no room for its keys, the
  keys of a line move together until it does. Android has the same rule for
  its sounds (`ThumbBoard.java`; `keyTouchCases.json` holds both to it).
  `ThumbKeyboard.tsx` draws the keys and types as the thumb lands. It knows
  nothing of what it types into: `Keys.tsx` gives it the reader's settings and
  the text, a field's or the Editor's. `KeyboardDock.tsx` puts it under the
  Editor, below a context bar of eight buttons (`KeyboardButtonRow.tsx`; one is
  a placeholder); a button of the Editor's dock puts it there, and one in the keyboard's own bar takes it away. The bar's first is
  the "123", which turns the letters to the numbers and back (`keyPage.ts`); a text field has it
  in its key bar, and the Keyboard tab only where the reader gave it a section. Its last one puts the text formats in the others' place, in two
  rows, the keys staying where they are; every other text field gets it from `FieldKeyboard.tsx` ("The
  keyboard for text fields", below). No touch size of the keys takes those away, since they lead to the settings. The letters' keys are turned to run along their
  lines, and what is drawn on them turns too unless the reader wants it
  upright (`slantedLetters`). THERE IS NO SHIFT: a thumb that slides on its key
  AMENDS the character, which is in the text since the thumb landed, so typing
  waits for no gesture. `keyDrag.ts` reads the slide in the key's own directions
  (along its line and across it, a quarter each, the right half mirrored; held to
  -90 to 90 degrees, or up would point down on a bent line), `amendmentFor` says
  what it means there, and `typedLetter.ts` keeps hold of the letter by its
  place, through whatever the other thumb types, until the thumb lifts. An
  amendment is one undo step with its letter (`EditorAdapter.amendTyping`).
  Android's back gesture is kept off the letters at the screen's sides
  (`ThumbBoard.slidesAtTheSides`), of which it heeds the lowest 200 dp a side.
  A key with two small characters of its own (`.` and `,`) types them by a slide up and down.
  THE KEY BAR at the foot has eight sections, each with a key the
  reader gave it: one to type with, a character, or something that is done to the
  Editor's text (idle in a text field). Neighbors with the same key are one. A
  section is stored as `{ tap }`, so that slides can join it. Backspace, Space and
  Enter cannot be given away, and the key to the other page may have a section as well. The bar is no matter of the shape: it
  lies flat, and a touch anywhere on a section counts, whatever the touch size.
  While keys are assigned (`barEdit` in `noteStore.ts`, `KeyBarOptions.tsx`) its
  sections stand apart and choose themselves instead of typing.
  WHERE A THUMB LANDED is marked in the layout's trail color (`tapMarks.ts`,
  drawn outside React and at the lift, so typing does not wait for it; the fade is
  `packages/look/fadingMark.ts`, which the desktop's typing trail shares).
  With a connected keyboard the Editor's dock stays, and it comes back without one;
  the Keyboard tab always shows it, since its settings are seen on it.
  A dock that grows brings a caret it
  would cover up above it (`MobileEditor.tsx`).
- ITS SETTINGS are the Keyboard tab, with the keyboard under them and a strip
  to type in above it. They are PRESETS (`keyboardPresets.ts`), each the whole of them:
  sound, shape, letters, key bar, tap marks and haptics; only the mute is apart. The factory ones are the desktop's
  keystroke sounds on the keyboard as it ships. What was set before there were
  presets became part of every one (`keyboardPresetsFrom`). What a keyboard ships with is
  `KEYBOARD_MEASURES` and `DEFAULT_KEY_BAR`, for the presets, their reset and the sliders alike. `readKeyboard` and
  `editKeyboard` in `noteStore.ts` are the active one's. The keyboard's own row leads
  there, the back gesture or the Notes tab back to the note, which is found as it was left (`KeyboardSettings.tsx`, shown by `MobileSoundscapeApp.tsx`). A page to be
  tried by typing puts the TYPING STRIP (`TypingStrip.tsx`) into its dock above
  the keyboard: the Editor's own editor over a text that starts empty and is
  kept nowhere. The note's editor is taken down meanwhile, so its place is made
  exactly what was on screen first (`keepNoteView`), and it comes back there.
  Whichever of the two is up has the keys (`keysOnText.ts`).
- ITS KEYS' SOUND AND FEEL (`src/thumbKeyboard/keyFeedback.ts`), set in the
  keyboard's own settings. The sounds are the desktop's
  Keystroke Sounds, whole (`packages/keystrokes`: presets, channels, mix, and the
  `TypingSoundManager`, which works out each press's VOICE). What plays a voice is
  a port (`keystrokeOutput.ts`): a browser plays it by Web Audio, the phone by an
  engine of its own, `libkeysounds.so` (`cpp/keySoundEngine.cpp` renders the same
  graph, held to the browser's by `keySoundEngine.test.ts`; `keySoundStream.cpp` is
  its low-latency AAudio output). The page's own sound is heard some 65 ms after it
  is asked for on Joe's phone, and the music's output is made seconds ahead.
  - THE TOUCH IS ANDROID'S. `MainActivity.dispatchTouchEvent` hands every touch to
    `KeySoundsPlugin.java` before the page has it, which plays the voice and the
    vibration of the key it lands on (`ThumbBoard.java`, the same rule as
    `keyAt`: both are held to `keyTouchCases.json`). The page says beforehand
    where the keys stand and what each sounds like next (`nativeKeySounds.ts`),
    and again after each press, change of page or of settings. It types as ever,
    and plays only Backspace's repeats itself.
  - WHERE THEY ARE HEARD: where the music is if that is a cable, otherwise on the
    phone's speaker, also while the music goes to Bluetooth or HDMI, where a
    click would arrive late (`KeySounds.java`). They follow the media volume.
  - HOW DEEP (`cpp/keySoundDepth.h`): the output starts one burst deep (4 ms on Joe's
    phone), gets one more where it ran dry in the middle of a sound, and gives it back
    once it has held for a while. It is open only while the
    keyboard is on screen, the app in front and a sound switched on.
  - WHAT IT COSTS: nearly all of it is the reverb, a room of up to 2.5 s convolved in
    blocks that grow with the distance into it, the work of each spread evenly over
    the callbacks (`Stretch` in `keySoundEngine.cpp`). `cpp/host/keySoundCost.cpp`
    times a callback on whatever machine it is built for.
  - MEASURE IT with the dashboard's Debugging log "Keyboard sound", or
    `adb logcat -s ThockdownKeys` once the keyboard was closed: milliseconds from
    the touch to the player and to the speaker, for each press; in logcat also what
    the callbacks took, each time the output ran dry, with whether the work or a
    late call was to blame, and where the main thread was when it stood still after a
    press (`StallWatch.java`).

  The vibration's settings are `src/haptics.ts`, the motor `Haptics.java`: its own
  short pulses where it has them. They follow the keyboard's own strength alone, not
  Android's setting for touch feedback (Joe, 2026-12-29).
- EDITING BY FINGER: a hold selects what a right click does on the desktop,
  word first, and the finger takes the selection with it from there
  (`packages/notes/editor/fingerSelection.ts`; before the hold is through, it
  scrolls). The dock's buttons work on the text the Editor installs in
  `editorActions.ts`: undo and redo press the keyboard's keys on it, cut, copy
  and paste send it the clipboard's events, with Android's clipboard behind
  them (`clipboard.ts`, `ClipboardPlugin.java`: a WebView lets no page read
  it), and the formats are the desktop toolbar's transforms.
- PAGE BY PAGE (`packages/notes/reader/readerPages.ts`, switched on here
  alone) is the same scrolled pane standing still at a line's top, with what
  has no room for a whole line left out by a `clip-path`. A page is worked out
  when it is shown, from where it starts; there are no page numbers, since a
  book is never laid out whole. `pageTouch.ts` is its fingers.
  Nothing scrolls there, so there is no scrollbar: two bars frame the page
  (`ReaderProgressBar.tsx`), the whole text above, the chapter
  below, each filled as far as the page shown ends. They count the source's
  characters (`readerOutline.ts`), which no font or screen changes, and going
  somewhere by them shows the page there at once, without a journey.
- FULL SCREEN goes through `useDisplayMode.ts` like the visualizer, and
  Android's bars are hidden the same way; the dock then lies over the text,
  which does not move, while a tap in the middle has it shown. The text ends
  where the dock does, clear of the hidden navigation buttons, whose height
  only the native side still knows (`MainActivity.navigationBarPx`).
- SPEED READING is the desktop's engine (`packages/notes/speedReading`): the
  page glides by itself, and a finger on the text holds it, for as long as it
  stays and through a swipe. In the Editor it is the desktop's row of
  boxes instead, drawn by the Editor itself on its own grid. They stand
  until they are played by the context bar's button (the session's `play`; the
  desktop's are only held), whose other end goes back. A cover over the
  text takes the fingers (one held there stops playing words, or reads on in
  standing ones), the text is read-only, no
  scrollbar stands beside it, and
  the row is as wide as the reader has it or the screen has room for
  (`boxesAcross`). The mode is `noteStore.ts`'s `speedReading` and belongs to
  the open note: switching the two reads on in the other one from the note's
  place, which the words keep as they go (`readerPlace.ts`'s `placeOfOffset`).
  Its end leaves the caret after the last words shown. Each runs its own
  session (`MobileReader.tsx`, `MobileEditor.tsx`), started once the note
  stands at its place, with a connected keyboard's keys on it as on the desktop
  (`speedReadingKeys.ts`). Previous and next then change the pace. The screen is
  kept on until the place has stood still for two minutes (`speedReadingWatch.ts`).
- `noteFiles.ts` is what a platform must supply; `nativeNotes.ts` and
  `NotesPlugin.java` supply it here.
- `node apps/notes/scripts/perf/verifyPhoneNotes.mjs` works the Library with
  fingers in a browser, over files of its own, `verifyPhoneNoteList.mjs` the list of
  notes, its filter and Trash, `verifyPhoneNoteSections.mjs` the lists of the section bar and what
  their cards say, `verifyPhoneBackup.mjs` the library folder,
  `verifyPhoneSending.mjs` sending notes there, the way back, and restoring versions,
  `verifyPhoneTyping.mjs` typing, saving and undo, `verifyPhoneEditor.mjs` the
  Editor, `verifyPhoneKeyboard.mjs` the thumb keyboard, `verifyPhoneFieldKeyboard.mjs` the same in text fields, `verifyPhoneBook.mjs` reads a
  book in it, `verifyPhoneProgressBars.mjs` goes through one by the two bars, and `verifyPhoneSpeedReading.mjs` speed reads one.
- `node apps/soundscapes/scripts/tryLosingNotes.mjs` tries to lose notes on a real
  phone, in a third app of its own beside the two (`-PsoundkeeperTrial=true`): closed
  while it is typed into, closed in the middle of sending and of backups, removed and installed anew.
  What the phone's storage does shows there alone. The device tests (`NoteBackupsTest`,
  `NoteDatabaseTest`) go with it: Gradle's own `connected...Test` removes the app it
  tested, and every note in it, so never run that for the app somebody uses.

## Help
**The user guide** is one document in sections (`guideText.ts`, the phone's
user-facing documentation: change it with every functional change), shown one
section at a time (`UserGuide.tsx`) in place of the page and its dock. The info
button, the last cell of the section bar, opens it at the section for what the
tab shows (`guideSectionOf`) and closes it; so do the back gesture and any
tab. Its dock goes to the section before or after, and its name lists all of
them with their entries. The page stays mounted under it, so folds and scroll
position are found again; an open note is closed and reopened at its place. Layouts and
Keyboard have no info button, their section bar being full of presets; the guide's
contents lead to their sections. ThockQuest keeps a help page of its own.

**The context bar's explanation** (`packages/visualizer/soundkeeper/InfoBar.tsx`) stands in
every section of Soundkeeper but the Dashboard, whose context bar says how the pool
was built. It says what the control touched last is, from the tooltip the
control carries, without its name and value; it holds text only, over its whole width, but for
a name being typed. It has two
lines: a control whose desktop tooltip is longer gets a `description`
(`tooltipContent.ts`).

**The number keys** (`packages/interaction/NumberKeys.tsx`) take the explanation's
place in the context bar while a number field (`NumberField.tsx`: the equalization's Hz, dB and
shape) is typed into. The first tap on a field explains it, the second enters
it; Android's keyboard stays away. A number field anywhere gets them where
something mounted draws them (`useNumberKeysPlace` in `numberKeysRegister.ts`; on the
phone the context bar), and is an ordinary text field where nothing does (the
desktop).

**The keyboard for text fields** (a filter, a name, a tag, a search) is the app's own
thumb keyboard (`src/thumbKeyboard/FieldKeyboard.tsx`). In the dock it takes the
place of what is below the field, which stays where it is; over the visualizer it lies on its foot.
Its shape and key bar are its own (`FIELD_SETUP`), made to fit there, and not the reader's to set;
sound, feel and colors are theirs. ANDROID'S KEYBOARD
NEVER COMES UP: `src/typedField.ts` sets `inputMode` to `none` on every field as it
takes the focus. It has no bar above the keys: the "123" is in its key bar. It finds the field by the focus alone, so a new field needs
nothing. A key is offered to the field as a `keydown` first, so what the field does
with Enter stands; an Enter it has no use for leaves it, as the back gesture does (from a name
that is already taken, the second one, giving the change up).
WITH A KEYBOARD CONNECTED there is none; `KeyboardPlugin.java` tells of one coming
or going, also in the middle of a text (`src/connectedKeyboard.ts`). In a turned
visualizer the keys sound by way of the page, since Android's side knows them only
upright. Keys drawn on the page carry `ON_SCREEN_KEYS`
(`packages/interaction/onScreenKeys.ts`), so that a press on them does not leave the field.

`verifyPhoneGuide.mjs`, `verifyPhoneInfoBar.mjs` and `verifyPhoneNumberKeys.mjs`
in `apps/notes/scripts/perf/` try them.

## Touch
The page does not scroll under a finger: its scrollbar (`PageScrollbar.tsx`,
the desktop's track and thumb, worked from a fingertip-wide column at the
right edge; the WebView's own scrollbar is switched off in `MainActivity`)
scrolls it, so every other drag belongs to the
control it starts on -- nearly everything on the page is dragged or held.

A SLIDER (`packages/interaction/CompactScrollbarSlider.tsx`, its rules in
`sliderTouch.ts`) under a finger: the first tap makes it the active one, which
changes nothing but reads its value in place of its name; further taps step it,
down on the left half and up on the right; a hold sets it to the place held; a
drag follows the finger and gives the default on the tenth of the track around
it. Beside the value a mark says on which side of the default it is. A press on
anything else ends it. Sliders without a default (the volumes, the song's
position) have neither the mark nor the catch. The mouse keeps the desktop's
rules. `node apps/notes/scripts/perf/verifyPhoneSliders.mjs` tries it.

A picked-up soundscape is put down by a press on anything that does
not act on it (anything without `data-pick-target`), which then does what it
always does.

The panel's right-button gestures have touch equivalents in the panel itself
(`SoundscapeControls`, on `pointerType === 'touch'`): a long press turns a
channel on or off, a double tap solos it, a drag up or down out of an enabled
one changes its volume (the desktop's wheel, in the same 5% steps), a long press marks a custom
soundscape for deletion, a long press on the save button resets the
channels.

## Google Play
The store build is separate from the sideloaded one: an Android App Bundle
signed with the Play UPLOAD key (repository secrets `PLAY_UPLOAD_KEYSTORE_BASE64`,
a PKCS12 keystore with alias `upload`, and `PLAY_UPLOAD_KEYSTORE_PASSWORD`),
which Google checks before re-signing the app with its own key. Run
`.github/workflows/release-android.yml` by hand; it builds nothing until
`ci.yml`, run on that same commit as its first job, is green. The version is
`apps/soundscapes/package.json`'s and the versionCode is derived from it
(major x 10000 + minor x 100 + patch, in `app/build.gradle`), so every build
of a commit carries the same numbers and Play, which requires each upload to
be higher than the last, needs a new version for a new upload. The commit that
sets the version also adds its `## <version>` entry to
`apps/soundscapes/CHANGELOG.md`; the workflow refuses a version without one,
refuses a version already tagged on another commit, and tags the commit it
built as `soundscapes-v<version>` once the bundle exists. Download
the artifact, unzip it, upload the `.aab`. The privacy policy the listing
links to is `apps/soundscapes/PRIVACY.md`. The app has no INTERNET permission: it loads
its own files and renders on the device, and declaring none keeps the data
safety answers true by construction.

## iOS
iOS will need the session implemented with an AVAudioSession in the playback
category and the renderer in JavaScriptCore, behind the same plugin
interface.

## Build
- Browser, for the interface: `npm run dev -w thockdown-soundscapes`.
- APK without Android Studio: on the phone, open
  `https://github.com/MorbusM59/thockdown-notes/releases/download/android-latest/thockdown-soundscapes.apk`
  (rebuilt by `.github/workflows/ci.yml` on every push to `main` that passes
  `npm run verify`). Any other build's
  APK is the zipped `thockdown-soundscapes-debug-apk` artifact on its
  workflow run.
- Every CI build is signed with the app's one key (repository secrets
  `ANDROID_KEYSTORE_BASE64`, a PKCS12 keystore with alias `soundscapes`,
  and `ANDROID_KEYSTORE_PASSWORD`), so a new APK installs as an update.
  The build fails without them. Lose the key and the next install needs
  an uninstall first.
- Locally, with the Android SDK: `npm run build -w thockdown-soundscapes`, then
  `cd apps/soundscapes/android && ./gradlew assembleDebug` (or open `apps/soundscapes/android` in
  Android Studio).
