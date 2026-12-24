# TODO

- [ ] Grid wave, CSS fallback only (no WebGL2): the turning band layer is the scene's diagonal wide, but its kept shift can reach one wave length (up to 128 boxes), so at large shifts a corner of the scene falls outside it and shows no band where one should be. Found comparing it with `GridWaveCanvas.tsx`, which has no edge. The layer would need the diagonal plus two wave lengths.
- [ ] Beat map: before a long break the bar tracker drifts up to 0.1s off the beat for a few beats while its look-ahead ends inside the break (plans a second apart alternate between two paths). The synthetic breakbeat test in `apps/notes/src/sound/beatMap.test.ts` is skipped until fixed. Also: ~20s warm-up on testsong.
- [x] Align edit and render viewport (scroll-sync rewrite: single persisted `anchorBlockIndex` per note/snapshot, mode-agnostic restore, see `docs/editor-contract.md`)
- [x] Add render-mode in-note search
- [x] Sort date menu by edited
- [x] `verifyScrollSync.mjs` / `seedLargeNoteAndReload` timing out on a restored note (both now go through `perfHarness.mjs`'s `ensureEditMode`, which switches the pane rather than waiting for a hidden one; `verifyScrollSync` also starts its own dev server now instead of expecting one at a hardcoded 5174, which was the other reason it never ran)
- [x] A mode-toggle round trip did not return edit to where it was, and after a scrollbar jump it missed by a mile (26,208px). Fixed; `apps/notes/scripts/perf/verifyModeToggleRoundTrip.mjs` is the gate and its header carries the whole investigation, including two recorded negative results. In short: `estimateSize`'s top two tiers are empty at the exact moment of a toggle into render view, the flat per-block guess answered instead, and `virtualizer.measure()` was needed to make react-virtual stop using the measurements it had already cached from that guess. The preview went from landing at 8% to 44% of where the reader was.

- [x] Held-arrow caret travel skipped lines at chunk boundaries. Fixed. A height-map revision changes heights ABOVE the viewport, which moves where the caret sits on screen; CM6 compensates to hold its OWN anchor still, which is not the reader's caret, and the cage reconcile then accepted the result because it only asked "is the caret inside the cage" -- a question a caret flung from the top edge to the bottom still answers yes. It now remembers which edge the reader is travelling along, watches the caret rather than only `scrollTop` (a revision can move the caret while leaving `scrollTop` untouched, which produced no trace entry at all), and restores that edge. Top edge only: downward travel cannot be displaced by a revision above it and needed no correction -- correcting it anyway broke it. `apps/notes/scripts/perf/verifyArrowUpTextMovement.mjs` is the gate; its header carries the investigation and the measurement traps, and `thockdown:debug-cage-state` turns on a per-keypress trace (also buffered on `window.__cageTrace`).

- [x] **The caret was restored imprecisely across a mode toggle.** Fixed, with the render-view landing it depended on. The intermittency was render view's landing: a toggle restore that ran before the note's split had arrived found no block, gave up, and told the settle gate it was done (so an empty pane was revealed and never landed), and a landing made while the split was still arriving was thrown away when the pane flipped from continuous to windowed. When the landing DID succeed, its own scroll was misread as the reader moving (the source line asked for, 429, against the block line read back, 410), and the trip back rebuilt edit from render view with its caret-at-the-end fallback. A landing the pane cannot serve yet is now parked until the blocks cover it and the pane's layout is final (`PreviewScrollToSourceLineFn`'s `whenReady`), the gate is told only when it lands, and the restore records the line the pane reads back. `verifyModeToggleRoundTrip.mjs` now asserts the caret. After a GENUINE scroll in render view, the trip back now puts the caret at the end of the line being looked at, where the old fallback put it at the end of the whole note.

- [x] **"The adventure loses its top stack frame across a reload" -- not a defect.** What the repro saw after the reload (`I [Camp]`, "What would you like to do?") is the entry screen, which `core/director.ts`'s `enterEntryScreen` deliberately pushes ON TOP of the persisted stack every time the view opens; Continue pops back to the exact screen underneath. The stack itself survives `sanitizeGameSave` unchanged. `encounterLoop.test.ts`'s "a reload mid-run" now pins the whole round trip -- walk a run, JSON round-trip it through the sanitizer, open the view, press Continue, and land on the same stage with the same choices -- across three seeds. The stage the repro used (`stages/underConstruction.ts`) is unregistered and already parked in `docs/pending-review-and-removal.md`.
- [x] Cosmetic only: ~19 of the `apps/notes/scripts/perf/verifyCM6*.mjs`/`measureCM6*.mjs` scripts still set the now-vestigial `localStorage['thockdown:cm6-editor-spike'] = '1'` flag before launching. Stripped from all 20 files that set it; confirmed no reader exists anywhere in `src/` or `electron/`. `apps/notes/scripts/perf/cm6-spike/` itself stays — `measureCM6Spike.mjs` still uses it to measure bare CM6 as a floor reference, which is exactly the instrument the input-pipeline plan's open "what is the small-note floor made of" question needs.

- [ ] Write a design-philosophy document -- a separate thing from the User Guide, and explicitly not user instructions. Read as a sales pitch for an app that is not for sale: what this app's design actually commits to, worked examples of those commitments being honored, and the blend of features that makes it unlike its neighbours. Home for everything that is interesting-but-not-instructional: the scroll bridge and the Declaration passing on it (credited in Options > Advanced > About), why there are no context menus anywhere, why chapters cannot do what folders do. Some of this exists in scattered form in `docs/guiding-vision.md` (agent-facing) and in the interaction/workflow contracts under `docs/` -- this would be the outward-facing counterpart.


## Split-view rough edges (carried over from split-view handover doc)
- [x] `editorStageRef` (App.tsx) was one shared ref across all sections for the background-texture-sizing `ResizeObserver`. Deleted rather than made per-section: every texture is one repeating 512px tile (`useTextureSurface` always generated at `TEXTURE_REPEAT_TILE_SIZE`; the stylesheets repeat it), so the sizes that observer measured -- app grid, sidebar and stage -- were never read, and all it did was re-render `App` during a window resize. The hook no longer takes a size.
- [x] `pendingViewportRestoreRef`/`isApplyingInitialViewportRef` were shared across sections. Deleted rather than split: their only writer was `seedInitialViewport`, which nothing called, so both were permanently null/false and every branch reading them was unreachable -- including the guard in `queueAppStateSave` and the pending-restore branch of `onViewportChange`.
- [x] **Thunder was the soundscape worklet's most expensive layer while it pealed.** `renderThunder` (`packages/soundscape/soundscape-generator.js`) now renders rumble-major: the block is cut at each peal start, each peal's rolls are stepped into scratch, each rumble runs its stretch in one loop with its three filters' state in locals (`renderPealSegment`), and the mix, contrast and output high-pass follow in one pass. Two overlapping peals went from 32% to 13% of real time at 48 kHz in the vitest harness, and the output is **bit-identical** to the sample-major walk (10.2M samples compared across two sample rates, an odd block size, full contrast both ways, and peal removal -- which is why spent peals are swapped out in the order the walk would have removed them, and why a sample with no peal present still skips the contrast follower and the high-pass). What remains is the layer's real arithmetic plus the contrast's per-sample `pow`; cutting either would change samples.

- [x] **Regression scripts failed intermittently: the harness leaked dev servers.** `perfHarness.mjs` started Vite through `npm run` in a shell, so on Windows the server sat at the end of a wrapper chain (cmd, npm, cmd, Vite) that `taskkill /T` on the outer shell did not end -- and `stop()` fired that kill without waiting, so a script exiting straight after could take the kill with it. A surviving server held its port, and the next script on that port waited only for SOMETHING to answer there, so it ran against the stale server (old code) while its own Vite exited on `--strictPort` unnoticed. That was `verifyEditRowGrid`'s missing `.cm-scroller` and `verifyTagBarSuggestionFit`'s missing bridge: a page that stopped being the app. Vite is now spawned directly (Node running `vite/bin/vite.js`), so the process held IS the server and `stop()` ends it on every platform, and readiness waits for that process to announce its own port. Several scripts still share a port, which only matters if two run at once -- and that now fails loudly.
- [x] **A large note's render-view scrollbar thumb froze at its first instalment's size.** `isThumbRatioSettled` answered true from the first answer, and the scrollbar commits the thumb's size on the first settled answer, keyed on the full text's length -- so a ratio taken over the blocks delivered so far was held for good (20px where 10px was right on a 400,000-character note). It is settled once the split is complete. `verifyPreviewCharThumb` found it once its setup was fixed.

- [x] **Learn the wheel's notch size only from deltas that look like notches** (`packages/interaction/wheelNotch.ts`). The unit used to be the smallest delta ever seen, so one fast trackpad swipe taught a small notch and every later mouse-wheel click scrolled several rows and turned the escape ring several cells. It now shrinks only to a delta the standing unit is a near-whole multiple of (100 -> 50 yes, 100 -> 27 no); the trackpad-then-mouse sequence is a test. Still open, unconfirmed: whether Chromium scales deltaY with page zoom, so a notch learned in double size would scroll 1x twice as far.




## Needs a decision (found in the pre-v0.7.0 sweep, not changed without consent)

- [x] **`usePreviewWindow.tsx`'s ResizeObserver effect listed `range`** and re-subscribed on every window move. It is now keyed on the container ELEMENT, held as state through a callback ref. That was also half of the real fix below: the window's arrival is what runs its first pass. (The scroll-listener effect still lists `range`. It re-subscribes a passive listener, which forces no layout, so it is left alone.)


## Found investigating "reopening a large external file freezes the app"

- [x] **Render view, every reopen: a 3-4s main-thread freeze.** The pane showed its scroller before it mounted the block window, and the window's adjustment passes, running against that scroller with no window to measure, grew the range by a screenful of blocks per pass until it covered the whole document. The whole document was then rendered in one commit: ~22,000 nodes laid out synchronously. A pass now declines while no window is mounted, and the window's arrival runs the first real pass (`usePreviewWindow.tsx`, `containerEl`). The gate is `apps/notes/scripts/perf/verifyExternalReopenWindow.mjs`, which fails without the fix. Edit mode was never affected.
- [x] **Typing retained one copy of the document per keystroke, permanently** (+267 MB after 120 characters on a 2 MB note). Chains of stale render scopes kept every old copy: memoized callbacks keep the scope they were created in, and every scope held the text because it was React state passed down as a string. The text now lives in one store per section, read through `readEditorText()` and keyed on `editorTextVersion`. Kept derived strings are detached. Note summaries no longer carry content. See `docs/editor-input-pipeline-plan.md`, "What a keystroke may retain". The gate is `apps/notes/scripts/perf/measureTypingRetention.mjs` (0.13 MB per cycle of 20 keystrokes and a save, down from ~44 MB).
- [x] **A save sent the whole note back over IPC.** `saveNote` now returns a summary without content (`noteLifecycleService.ts`'s `withoutContent`, and the browser mock alike); the renderer puts the text it saved into the note-content store itself (`withSavedNote`), and App's `setNotes` keeps the previous list when only content changed (`keepIfUnchanged`), so a save still does not re-render the list. The store therefore holds the editor's text, not the database's sanitized copy -- the same on every path that types, since typing produces clean text.
- [x] **Importing a 2 MB external note cost ~400 ms of synchronous main-process work.** Note text now lives in a plain `note_content` table keyed by note id; the FTS5 index was never searched. The import writes the text once (~585 → ~330 ms for import+close with 300 notes).
- [x] **Each open of an external note hashed its whole text with SHA-256.** Nothing read the hash. It is removed, and activation fetches only the from-disk baseline (`notes:get-from-disk-baseline`).
- [x] **Render-view regression scripts failed in setup** (`verifyScrollBridge`, `verifyModeToggleRoundTrip`): after a reload the slot mounts in edit view and App's state restore switches it to the persisted mode afterwards, so `ensureEditMode` looked too early, pressed nothing, and then watched the restore hide the editor. `perfHarness.mjs`'s `reloadInMode` now hands the wanted mode across the reload (an init script writes it into the mock's store, since the page's own `beforeunload` save would overwrite a write made before). Both scripts pass. `verifyTagBarSuggestionFit`'s squeeze check failed because its fixed 420px squeeze stopped being one after the tag bar's layout changed (12px off a row with 22px of slack); the squeeze is now derived from the measured slack. The product behaviour was fine.

- [x] **Mobile schedule: assign by MARKING a soundscape.** Built as PICKING UP: a long press on a soundscape picks it up without playing it, and every slot tap fills a slot with it until a tap on it puts it down (`SoundscapeControls`' `onPickPreset`, `ScheduleGrid.tsx`).
- [ ] **Visualizer glaze: radial sources shake on the kick (Joe, 2026-10-31, "could").** The linear stacks are endless and take drift and snare pushes; the radial sources deliberately stay in place and only sway softly. A small shake on the kick tracker's hits is the one response Joe floated for them.


## Code flaw sweep (2026-12-23), worst first

Found by reading the code; each is checked against a failing test before it is fixed, and its line is deleted when the fix lands.

Fixed ones are gone from the list (see the failure log). These wait for a decision by Joe:

- [ ] On Windows, a note naming an image or file on another computer (`\\host\share`, `file://host/`) makes Windows contact it, with remote images off. Such images are shown on purpose today. (`main.ts`, `serveLocalImage`; `networkIsolation.ts`)
- [ ] The dependencies have known security advisories, Vite's dev server among them. A lockfile change, so it goes through a PR.
- [ ] A failed export or image import says so only in the console. Where should the reader see it?
- [ ] An external file loses its emoji, wide characters and tabs when a note made from it is edited and saved, because the editor's grid cannot hold them.
- [ ] End on a wrapped row draws the caret at the start of the next row; a second End goes on to the paragraph's end.
- [ ] Phone: a tap that stops a coasting list also presses the item under it.
- [ ] Replace all in the Reader also changes link targets, which are not shown there.
- [ ] The Reader shows HTML comments and tags as text.

### The phone's native side (needs a pull request; found by reading, none tried on a device)

Java files are in `apps/soundscapes/android/app/src/main/java/com/thockdown/soundscapes/`.

- [ ] After another app has played, the first play only lifts the halt, and a picked song or a scheduled run is silent: losing focus halts even when nothing was heard. (`AudioConnection.java`; reproduced against stand-ins)
- [ ] A scheduled run sets the phone's volume while the listener's own music plays. (`DeviceVolume.java`, `SoundscapeSchedule.java`)
- [ ] A song whose decoder throws midway stops the music instead of ending that song. (`MusicRenderer.java`)
- [ ] Songs added from the file picker's Audio, Recent, Downloads or Drive view are dropped, because only the address is kept and it has no extension. (`musicLibrary.ts`, `mobileMusicPlayer.ts`; reproduced)
- [ ] Adding more than 512 files may silently take the oldest folder's permission. (`MusicPlugin.java`; needs a device to settle)
- [ ] A soundscape picked while the output is halted is lost, and the old one is heard under its name. (`SoundscapeSession.java`, `OutputLane.java`; reproduced against stand-ins)
- [ ] Playback started during a call stays silent after it, and a granted request can leave the notification at "Disconnected". (`AudioConnection.java`)
- [ ] Sound stops after 24 h 51 min of unbroken playing: the 32-bit playback head wraps. (`AudioOutput.java`; reproduced against stand-ins)
- [ ] HE-AAC songs may end halfway: the end is counted at the file's stated rate. (`SongDecoder.java`; one file on a device settles it)
- [ ] APE, WavPack, Musepack, DSD and TTA files never appear, because the pickers ask for `audio/*`. (`MusicFolders.java`, `MusicPlugin.java`)
- [ ] Play does nothing during a scheduled run's closing fade. (`SoundscapeSession.java`)
- [ ] The calibration loop may play on after the app is left. (`MusicPlugin.java`, `MainActivity.java`)
- [ ] The music dies with the WebView's renderer process. (`MainActivity.java`)
- [ ] A changed clock or time zone moves the alarm and the volume but not what plays. (`ScheduleReceiver.java`)
- [ ] Rebuilding the audio track releases the old one while other threads read it. (`AudioOutput.java`)

### ThockQuest (found by playing the pure model by script)

- [ ] Holding Space at "level" plays past death into a new run. (`useAdventureEscapeMenu.ts`)
- [ ] "Continue previous adventure" can open a run that was given up. (`gameState.ts`)
- [ ] A saved screen that cannot be drawn is a dead end. (`director.ts`)
- [ ] A Wisp in the ember wastes has 0 Health. (`monsters.ts`)
- [ ] Swapping +Health items heals. (`gameState.ts`)
- [ ] "Injured" and "maimed" leave permanent Health percentages, level and pack size out of the maximum. (`modifiers.ts`, `monsters.ts`)
- [ ] A run cannot be replayed from its seed, and the dice fall into a short loop. (`director.ts`, `rng.ts`)

In files pull request #276 is changing, so they wait for it:

- [ ] The player's Combo, Poison, Mark, Setup, Counter and Thorns are never passed to the fight. (`stages/combat.ts`)
- [ ] Health in the fight and on the run drift apart. (`stages/combat.ts`)
- [ ] A Doom on the opening action leaves only "Withdraw". (`stages/combat.ts`)
- [ ] Monsters' Dodge effects are shown but never rolled. (`model/combat.ts`)
- [ ] Every fight opens on round 2, so moves on a fight's first action never fire. (`stages/combat.ts`)
- [ ] A prepared attack ignores the move its cell names. (`stages/combat.ts`)
- [ ] The stat point screen takes a point for a stat at its cap, and its predictions leave out build, species and gear. (`stages/statPoints.ts`)
- [ ] Prepare names a spell that is dealt again before it is used; the stun line names the wrong side; an omen overwrites the spoils line; the fight's status line is gone after Continue. (`stages/combat.ts`, `stages/combatLog.ts`, `stages/encounterSelect.ts`, `director.ts`)
