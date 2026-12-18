# Failure log

Every regression this project has had, grouped by the KIND of failure, so that work touching an area with a known history can be checked against it quickly. The rule that governs this file is [working-rules.md](collab/working-rules.md) 2.2:

- **Before working**, search this file for the areas and paths you will touch. A hit means research before building: read the details, name in your plan which past failure the change could repeat, and say what would catch it.
- **After a regression**, add an entry under its kind (or a new kind): date, symptom, cause, the commit that **introduced** it, the commit that **fixed** it, the paths, and the lesson. Find the introducing commit with `git log -S`, `git blame` or a bisect; "not traced" means it was looked for and could not be found, and is a gap a later session may close.

Entries are one paragraph each. An area with a long history keeps its full narrative in its own document (beat sync: [beat-sync-history.md](beat-sync-history.md), which also has the checklist for that area) and is indexed here.

Seeded 2026-12-15 from beat-sync-history.md and the incidents recorded in CLAUDE.md. Most of those were recorded without the introducing commit, so their "introduced" field says "not traced".

## Two clocks or timelines disagree
A number is read on one timeline (decoded media time, the player element's time, the frame handed to the output, the frame actually heard) and used on another.
- **2026-10-24 · mp3 analysis offset by the encoder delay.** Introduced 0403a77b (analysing the decoded track); fixed 45f383d0. Mediabunny keeps an mp3's encoder padding, Chromium drops it. Paths: visualizer analysis decode. Lesson: name the timeline; check a decoder's timestamps against the player's.
- **2026-11-20 · Desktop pulse 170 ms late.** Introduced: not traced; fixed by `outputLatencySec`, deleting `BEAT_DELAY_OFFSET_MS`. `outputLatency` already contained the buffer and was counted twice; a clamped calibration test hid it. Paths: `desktopMusicListening.ts`. Lesson: a constant offset that "fixes" sync hides a double count.
- **2026-11-26 · Phone sync varied from try to try.** Introduced: not traced; fixed #160 (01e50a99). Reports were timed by arrival, not by the frame's presentation timestamp. Paths: `nativeClock.ts`, native music reports.
- **2026-11-27/28 · Visuals seconds ahead with deep buffers.** Introduced: the deep background buffer (not traced to a commit); fixed ebadc071, 2ffcd587, 1b90ce20, 11f1737c (#180), a80c3e52 (#181). The reported position named the frame handed over, not heard. Paths: `MusicRenderer.reportedFrame`. Lesson: every buffer-depth change is a sync change.
- **2026-11-29 · Visuals ran on through a headphone disconnect.** Introduced: not traced. The page's clock ran on `playing`; a halt changed nothing it read. Fixed by an `audible` field. Paths: `nativeMusicListening.ts`, `AudioOutput` halt listeners.
- **2026-12-04 · Foreground track kind moved reported latency (caught before landing, #219 closed).** Lesson: a track's kind is a sync change as much as its depth.

## Seeking lands somewhere other than asked
- **2026-11-29 · Deep jump in a constant-bitrate mp3 put the beat map elsewhere.** Introduced 0bab063 (fast mp3 seek, landed by a `--dry-run` that was ignored), reverted b1cc5b5; real fault `MediaExtractor.seekTo` using the Info-frame table, fixed #191 (`Mp3Layout.java`). A desktop-only proof passed sample for sample. Paths: `SongDecoder`, mp3 seek.
- **2026-12-07 · Jump in a variable-bitrate mp3 played 1.2 s ahead.** Introduced: the gap #191 left open; fixed by `Mp3FrameIndex`. Paths: `SongDecoder`, `Mp3FrameIndex`. Lesson: when sound and visuals disagree only after a jump, play from the start first.

## The phone's byte path differs from a desktop server
- **2026-11-25/26 · Long tracks lost their beat map.** Introduced: not traced; fixed eb94650f, 694360bf, e36712d3 (#163). The WebView cut long range bodies, the file server walked from byte 0, and the WebView applied the Range a second time. Paths: `MusicFileServer`. Lesson: only an emulator test proves the WebView's range handling.

## Audio starts with stale sound, clicks or cracks
- **2026-12-18 · A first soundscape play from nothing was silent until pause and play.** Introduced: the page's play entering through `SoundscapeSession.enter`, whose fresh-output branch never set a volume (a new lane plays at 0, and the page's volume message was dropped while there was no output); every other caller of `open` set it by hand. Fixed by `open` setting the output's gain itself. Paths: `SoundscapeSession.open`, `OutputLane`. Lesson: a value every caller must set after construction belongs in the constructor.
- **2026-12-05 · Lane fades ran over audio queued before the splice.** Introduced: each feature fading the lane its own way; fixed by one transition path per lane. Paths: `MusicSession.change`, `SoundscapeSession.change`, `LaneFade`.
- **2026-12-05 · Schedule changes spiked and stuttered.** One change landed at three moments. Fixed by making the change in silence. Paths: `OutputLane.fadeOutThen`, `DeviceVolume`.
- **2026-12-05 · A skip cut the old song out in two steps.** The cut's resync replayed the old queue. Paths: `AudioOutput.cutFor`, `OutputLane.holdSilent`.
- **2026-12-06 · A jump cracked and faded in twice; the fix silenced playback and was reverted the same day.** The cut handed over less audio than the splice margin. Paths: `MusicRenderer.cutTo`.
- **2026-12-07 · Starting from silence played leftover buffer.** Six ways back from silence; fixed by one way in, `OutputLane.enter`. Lesson: how sound starts must be a single function.
- **2026-12-08 · Scheduled run in the background reported playing and stayed silent.** The AudioTrack's default start threshold waited for a full deep buffer. Paths: `AudioOutput.play`.
- **2026-12-09 · Click at every picked song's start.** Lane ran dry right after the cut. Fixed by a ready chunk. Paths: `MusicRenderer.firstBatchSec`.
- **2026-12-10 · Click at a pick with music alone.** The device flush's own ramp chopped the song. Fixed by an S-curve splice; `cutFor` deleted. Lesson: a fade removes a click only if the faded audio is heard.
- **2026-12-16 · A settings change's first audio landed behind the playhead (found by reading, not reported as such).** Introduced: the renderers' batched steps (twelve chunks rendered before any was written), present since the renderers' first version (not traced past the workspace move, a3eed8a). The first chunk of a change waited for half a second more audio to be rendered, 60 to 130 ms on a desktop CPU against a splice margin of about 160 ms, so on a phone the output had often passed the splice frame: the part behind the playhead, crossfade included, was dropped and the new audio cut in mid-stream, heard late and possibly as a click. Fixed by handing out DUE chunks alone (`renderAhead.ts`'s `runRenderTasks`, `DUE_LEAD_SEC`); a late write is now logged ("lane write landed N ms behind the playhead"). Paths: `soundscapeSandbox.ts`, `musicSandbox.ts`, `SoundscapeRenderer`, `MusicRenderer`. Lesson: a render-ahead's urgency is set by the frame a chunk starts at, not by how many chunks a call returns.
- **2026-12-18 · A timer's long fade-out ended in an audible cut.** Two causes. The fade was timed in the MIX, which is heard the output's lead later, so at the timer's end the pause dropped the device buffer with the fade's last stretch still in it; and the fade was linear in gain, falling from -20 dB to nothing in its last tenth. Introduced: the timer's fade timed by wall clock against the mix (not traced past the named fades, PRs 235/236). Fixed by starting and ending the timer's fade one output lead early (`SoundscapeSession.runCountdown`) and by ONE fade curve for every fade, linear in the gain's cube root (`fades.ts`, `Fades.java`, `LaneFade`). Paths: `SoundscapeSession`, `LaneFade`, `MusicPlayerService`, `audioOutputBus.ts`, `renderAhead.ts`. Lesson: a fade that must be silent at a moment is placed by when it is HEARD, and a fade's end is judged in dB, not in gain.
- Introducing commits for this group are not traced; the details are in beat-sync-history.md under the same dates.

## Requests take different routes and drift apart
- **2026-12-10 · An in-app pick heard 6 s late.** Only presses from outside the app collapsed the deep buffer. Fixed by one Transport for every request. Paths: `Transport.request`, `AudioOutput.interact`.
- **Persisted settings reverted on restart (five separate times).** Hand-rolled immediate saves and two persists in one handler. Introduced: not traced. Paths: `App.tsx` (`persistMenuStateNow`). See CLAUDE.md, "State persistence".
- **A setting silently dropped by the main process (a whole release for `isDoubleSizeMode`).** A field missing from `sanitizeMenu`'s allowlist. Paths: `apps/notes/electron/stateService.ts`. The browser mock does not catch it.

- **2026-12-17 · Song filter: list and playback disagreed, an empty pool lost the song, Android Auto's "Filter off" restarted at the library's first song.** Four routes applied a filter (field blur, toggle, list tap, the car) and two rules moved the song (`playFirstRemaining`, the pool-following effect / `followPool`); the draft was never reset, and an empty pool purged the song so a refill started over from the pool's head. Introduced: not traced. Fixed: this change (draft only during text entry, one pool rule per app, an empty pool plays the song out and pauses with it kept). Paths: `poolFilterDraft.ts`, `AudioControls.tsx`, `MusicRenderer.java`. Lesson: one rule decides what plays after a pool change; a field never commits on blur.

## A press or hover the browser infers wrongly
- **Pressed look stuck after a right-click.** Chromium clears `:active` only on a primary release. Fixed by `pressTracking.ts`. Paths: `packages/interaction/pressTracking.ts`.
- **Window-level press listeners dead on controls that cancel the pointer event (hit twice: pressed look, cursor click response).** Mouse events are suppressed after a cancelled pointer event. Rule: window-level press listeners use pointer events.
- **Hover not updated when content moves under a still pointer.** Fixed by `hoverTracking.ts`; the escape ring keeps its own re-resolve.

## Focus lands where it cannot be used
- **2026-12-17 · The phone's song filter field kept the keyboard after it was left.** A press never moves focus (`focusOwnership.ts`), and only the visualizer's field blurred itself on a press outside; the dashboard's stayed focused, so every later tap raised the soft keyboard. Introduced: not traced. Fixed by `useLeaveFieldOnPressOutside.ts`, shared by both fields. Lesson: every field that suppressing the press-focus applies to needs its own way out.
- **A sidebar press took the keyboard off the escape ring.** Buttons are focusable by default. Fixed by `focusOwnership.ts`.
- **Tab handled by the wrong owner after find-and-replace opened.** A rule depended on listener registration order. Fixed by asking who holds the keyboard.

## The app goes blank on start or on opening a panel
- **Options blanks the window when an `OptionsSliderRows` rows list does not add up.** Usually a find-and-replace matching another section's identical list. Paths: `SidebarOptionsPanel.tsx`. Check: open Options in the real Electron app.
- **Blank app after a hook change.** A `const` ref read before its declaration (temporal dead zone); `tsc` does not catch it. Check: smoke-load the app.

## Work that scales with the note runs on the main thread or is kept
- **26 s first open of a 2 MB note.** A full parse in a React render. Fixed by the partial split; held by `previewBlockSplit.contract.test.ts`. Paths: `PreviewBlockSplit.ts`.
- **+267 MB after 120 characters on a 2 MB note.** Note text held as React state and kept by closures. Fixed by `useDisplayedNoteText.ts`; gate `measureTypingRetention.mjs`.

## Scrolling pays for content in the frame it arrives
- **2026-12-16 · Phone song lists showed empty cards and hitched under a fling.** Introduced a3eed8a (song cards `content-visibility: auto`, which then also reached the pool list's cards); the finger's scroll followed the pool list a frame late, a swipe hit-tested every move with no capture, and the coast read `scrollTop` back after each write. Fixed f0296cb (finger through `scrollWrites`), 761eae7 (pool list: reused cards keyed by slot, no skipped rendering, captured swipe, position kept by the scroller code) 083eda4 (set list: `windowedRows.tsx`, `rowWindow.ts`), and the follow-up making every scroll follower read before any writes (`scrollWrites.ts`'s `followScroll`: no forced layout left in a scroll frame). Measured in phone emulation at 6x CPU: tasks over 16 ms per five flings ~66 → ~37 (pool), ~79 → ~38 (Songs tab). Paths: `PoolSongList.tsx`, `MusicLibraryPanel.tsx`, `touchScroll.ts`, `library.css`. Lesson: on a list whose card heights are known ahead, place cards from arithmetic and reuse their elements; never let the browser decide on arrival what to render.

## The main thread redoes work: a read after a write, or everything for a change to one
- **2026-12-16 · Launch restyled the whole page about 80 times.** Long-standing (in the history since a3eed8a). `applyDocumentTheme` read each border/shadow token's computed value right after writing the previous one on `<html>`; a custom property on the root is inherited by the whole document, so each read was a full restyle (~1.7 s at 6x CPU on the phone; the desktop pays the same). The read order also scaled `--btn-border-*` (which refer to `--color-border-dark-*`) twice, at launch only. Fixed 233210d: read every base, then write. Paths: `packages/look/loadoutTheme.ts`. Lesson: never read computed style in a loop that writes style; read everything first.
- **2026-12-16 · A Soundscapes-tab slider step cost ~190 ms at 6x.** Long-standing. One edited soundscape changed the preset list, which rebuilt EVERY soundscape's configuration for the media controls (a tone table is 12,800 filter evaluations), re-created the schedule as a new object (events recomputed, stored, re-sent natively) and rebuilt the schedule's soundscapes. Fixed f950b29 (tables cached per input in `soundscapeDsp.ts`, configurations per settings object in `sessionEntries.ts`, schedule replaced only when a named soundscape is gone and sent only when its payload changed). Paths: `MobileSoundscapeApp.tsx`, `sessionEntries.ts`, `soundscapeDsp.ts`. Lesson: derive per item and cache by the item's identity; an effect that always returns a new object re-runs everything downstream.
- **2026-12-16 · The first touch after launch walked every stylesheet rule twice.** Introduced 36d2d33 (state-attribute targets read on first use). Fixed b1bcbb6: one walk, at idle. Paths: `stateAttributeTargets.ts`.

## State believed after the thing it describes is gone
- **The User Guide control lit and dead after its slot closed.** Occupancy entries from unmounted slots were believed. Fixed by filtering to live slots at the read. Paths: `slotOverlay.ts`.
- **A superseded design doc read as current produced two false "code contradicts design" findings.** Paths: `docs/adventure-game-design.md`. Lesson: check which version of a document you hold.
