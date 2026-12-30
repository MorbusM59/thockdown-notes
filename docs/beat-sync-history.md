# Beat sync: history and the rules it taught

**Read this before changing anything on the sync path.** Beat sync (what the visualizer, the caret and the grid beat show lining up with what is heard) has been won back step by step, and several of those gains were lost to a change made for some other reason. This document is that history. The checklist at the end is what every change on the path goes through, and **a sync-path change needs Joe's OK on the plan before it is built** (Joe, 2026-11-29). Joe tests on the phone from `android-latest`, so a change lands on main once its emulator tests are green and he checks it there.

## The sync path

The path runs from a decoded sample to the frame Joe sees. A change to any of these is a sync-path change:

- **The analysis's timeline**: `packages/visualizer/sound/musicDecodeStream.ts` (decoding, seeking, the mp3 encoder-delay shift from `mp3EncoderDelay.ts`), `musicAnalysis.ts` (when a resync decodes afresh), `beatMap.ts`, `drumScore.ts`.
- **The heard clock**: `musicBeat.ts` (`heardLagSec`, the follower, masking), `musicTempo.ts`, the beat delay and its per-device storage.
- **The phone's clock**: `apps/soundscapes/src/nativeClock.ts` and `nativeMusic*`, and natively `MusicRenderer.java`'s reported frame and the output's timestamps (`heardNanos`, `sentNanos`).
- **What the analysis reads**: `MusicFileServer.java`'s ranges, through the WebView.

**Mediabunny is pinned to exactly 1.62.1** (`apps/notes/package.json`). From 1.64.0 it reads the LAME tag itself and starts an mp3's timestamps before zero by the encoder and decoder delay, which `musicDecodeStream.ts` already subtracts (`mp3EncoderDelay.ts`): with both, every tagged mp3's beats would be off by that delay, about 25 ms. Updating it means taking our own shift out in the same change, a sync-path change with the checklist below.

## Incidents

Each entry gives what changed, what Joe saw, the root cause, the fix, and the lesson.

### 2026-10-24 · The analysis's timeline was not the element's (45f383d0)
- **Change:** the visualizer stopped playing a silent copy and analysed the decoded track instead (0403a77b).
- **Cause:** Mediabunny keeps an mp3's encoder padding and Chromium drops it, so the two timelines differ by the LAME delay.
- **Fix:** restamp every mp3 sample by `mp3EncoderDelaySec`.
- **Lesson:** "time" means a specific timeline. Name which one, and check a decoder's timestamps against the player's, not against themselves.

### 2026-11-20 · The pulse was 170 ms late on desktop
- **Symptom:** every visual signal was uniformly late. Joe had hand-set the delay to about −200 ms.
- **Cause:** the heard lag added `baseLatency` and `outputLatency`, but Chromium's `outputLatency` already includes the 8192-frame buffer, so it was counted twice. The tap test clamped negative lags to 0, so it reported "agrees" when it didn't.
- **Fix:** take `max(baseLatency, outputLatency)` (`desktopMusicListening.ts`'s `outputLatencySec`), delete `BEAT_DELAY_OFFSET_MS`, and keep calibration signed.
- **Lesson:** a constant offset that "fixes" sync is hiding a double count or an omission. A test that clamps its own error can't fail.

### 2026-11-25/26 · Long tracks on the phone lost their beat map
- **Cause:** the WebView cut long range bodies short (eb94650f).
- **Cause:** the file server walked from byte 0 to each range's start (694360bf).
- **Cause:** the WebView applied the Range itself on top of the server's, so the byte at 4096 came from 8192. That made the beats wrong, not just slow (#163, e36712d3, caught by `MusicFileServerRangeTest` on the emulator).
- **Lesson:** the phone's byte path is not a desktop HTTP server. A test against a Node server proves nothing about the WebView's Range handling. Only the emulator test does.

### 2026-11-26 · Phone sync moved from try to try (#160, 01e50a99)
- **Cause:** the page timed the native position by when the report arrived, and that position was what was handed to the output, not what was heard.
- **Fix:** every report carries the track's presentation timestamp (`heardNanos`) and `sentNanos`, and `nativeClock.ts` maps them by the least delivery seen.
- **Lesson:** time a report by its frame's presentation timestamp, never by when it arrived.

### 2026-11-27/28 · Reported position named the handed-over frame (ebadc071, 2ffcd587, 1b90ce20, 11f1737c / #180, a80c3e52 / #181)
- **Symptom:** with deep buffers (screen off, 4 s and more) the visuals and the lock screen ran seconds ahead.
- **Fix:** report the position with the frame it describes (`MusicRenderer.reportedFrame`). `MusicReportClockTest` on the emulator asserts that the reported frame's latency holds within 30 ms.
- **Lesson:** every buffer-depth change (deep background buffer, collapse on a press) is a sync-path change, even when it was made for battery or responsiveness.

### 2026-11-29 · Fast mp3 seek put the beat map elsewhere in the song (0bab063, reverted b1cc5b5)
- **Change:** constant-bitrate mp3s jumped to a frame by byte arithmetic instead of Mediabunny's walk from the file start, to make the first beats appear sooner on long mixes.
- **Symptom:** after a deep jump on the phone, the beat map was completely out of sync, as if it were somewhere else in the song.
- **Verification that missed it:** `apps/soundscapes/scripts/verifyMp3Seek.mjs` compared the jump against a full decode, sample for sample, on desktop Chromium through a Node range server, on the three reference songs and five encodings. It found zero differences.
- **Cause:** not the analysis. With Joe's own file layout (CBR 192 kbit/s, a LAME Info frame, a 369 KB cover tag), the jump is sample-exact, and the offset stayed after the revert. The phone PLAYER was off: `SongDecoder`'s `MediaExtractor.seekTo` seeks such a file by the Info frame's 100-step table of contents (about 25 s a step there), landing about 8.5 s late at 1:21:30 while stamping the samples with the time asked for. The analysis was right and the music was elsewhere.
- **Fix (#191):** `SongDecoder` reads a constant-bitrate mp3 from the exact frame (`Mp3Layout.java`, the analysis's arithmetic), stamping each packet with its frame's time in the whole file. `Mp3DeepJumpTest` on the emulator checks jumps into a 25-minute Info-tagged file against a decode from the start, sample for sample. What is dropped from a jumped stream is counted in decoded frames, because the codec trims samples at every stream's start (1,512 in the fixture) and stamps cannot say which decoded frame is which. Variable-bitrate (Xing) files still use the platform's seek.
- **Lessons:**
  - The change was proposed for speed and landed by mistake before Joe saw the offsets (`npm run land -- --dry-run` ignored the flag and landed; unknown flags are now refused, #189).
  - A desktop-only proof, however exact, is not a proof for the phone (see the 2026-11-26 Range incident).
  - A harness that runs the code under test as its own reference can only see self-inconsistency, not a wrong position that both sides share.
  - Speed is never a reason to touch the timeline without a device check.
  - "The visuals are off" does not say which side is wrong. Check the player's position against an independent decode as well as the analysis's.

### 2026-11-29 · The page's clock ran on through a disconnect
- **Symptom:** with headphones switched off in the visualizer, the visuals and the progress bar ran on silently; the output itself had halted at the heard frame (logcat: "halted: track paused") and resumed from it.
- **Cause:** a halt (AudioConnection's disconnected state) deliberately leaves the play state alone, and the page's clock ran on `playing` from the last report; nothing reported at the halt.
- **Fix:** the music's report carries `audible` (playing and not halted) beside `playing`, and `MusicSession` reports when a halt takes effect and when it ends (`AudioOutput.addHaltListener`, told after the flush rewound the lanes and after the track plays again). `nativeMusicListening.ts` runs its clock and its heard gain on `audible`; the buttons keep `playing`. `OutputHaltTest` on the emulator checks the frozen frame and the resume from it.
- **Lesson:** a state that stops what is heard without stopping what plays must reach every clock that extrapolates; two names for two facts, never one flag read two ways.

## Before touching sync

1. **Name the timeline.** Say which clock each number is on: decoded media time, the element's time, the handed-over frame, or the heard frame. A change must not move one relative to another unless that move is the point.
2. **Read this history** for the area you touch, and say which past incident your change could repeat.
3. **Discuss the plan with Joe and get his OK before building** (the plan gate, working-rules 2.1: a sync change alters what is seen). Name the timeline it touches, the incident it could repeat, and the test that would catch it.
4. **Write down what would show the change is wrong**, then use an instrument that can see it. For anything the phone runs, that means the emulator (`apps/soundscapes/android/deviceTests.sh`), not desktop Chromium or a Node server. Say what the instrument cannot see.
5. **The reference must be independent** of the code under test: the player's own timestamps, Joe's ground-truth grids in `/mnt/project-files/beatmap/` (51 ms earlier than Joe's player), or a full decode from the file's start.
6. **Deep jumps are a standard case:** start, a few seconds in, minutes in, and near the end of a long file (an hour or more), for every format the phone plays.
7. **No tuning offsets.** A constant that makes sync look right is a bug being hidden.
8. **Land on main once the emulator tests are green**, as its own commit so it can be reverted alone, and tell Joe it is in `android-latest` for his device check. Speed or cleanup alone never justifies a sync-path change.
9. **Add an entry here** for every regression: what changed, the symptom, the cause, the fix, and the lesson; and index it in [failure-log.md](failure-log.md) with the commit that introduced it.

### 2026-12-04 · Song steps: the foreground buffer and a flush when music plays alone (#221, #222)
- **Change:** the foreground device buffer is the platform's minimum, not twice it (#221; it had been 0.16 s on one route and 0.66 s on another, same headset). A music step flushes the device buffer through the existing resync when no other lane is heard (`AudioOutput.cutFor`), and the next song's file is opened ahead (`MusicRenderer.prepareNext`) (#222).
- **Rejected first:** a PERFORMANCE_MODE_NONE foreground track (#219, closed) moved the reported frame's latency by 70 to 90 ms against the power-saving tracks; `MusicReportClockTest` caught it.
- **Lesson:** a track's KIND is a sync-path change as much as its depth: keep one kind across foreground and background.

### 2026-12-05 · One transition path: changes fade from their own first frame
- **Symptom:** opening a schedule entry in the dock (the audition) played what was queued of the old music again, swelling back in, before a messy change to the entry's sound. Every new feature that changed what plays (pick from a pause, scheduled run, audition) paired a renderer change with a lane fade in its own way.
- **Cause:** a change is SPLICED a margin past the playhead, but the lane fades that went with it started at the moment of asking, so they ran over the old audio still queued before the splice. A new song set (`setPoolSet`), a seek and a hand-back also skipped the decode-first cut that steps use.
- **Fix:** each lane has ONE transition path. `MusicSession.change` and `SoundscapeSession.change`: with something heard, only the renderer's cut crosses over (its own crossfade, from the splice); with nothing heard, the lane is held silent (`OutputLane.holdSilent`) and rises from the first frame the renderer writes after its change (`armEntry`, `LaneFade`, tested by `LaneFadeTest`). Every music change ends in `MusicRenderer.cutTo`. The `startingSong` gate, an earlier one-feature version of the same idea, is deleted.
- **Timeline:** the lane's fade is now on the HANDED-OVER frame of the change's first audio, which is the same frame its reported position is measured from. Nothing moves the reported frame or the heard clock.
- **Lesson:** a gain that goes with a content change belongs to the frame the change starts at, never to the moment it was asked for. A new feature calls the transition path. It does not fade the lane itself.

### 2026-12-05 · Schedule changes are made in silence
- **Symptom:** after the entry above, opening and closing a schedule entry in the dock still spiked in volume and stuttered, several times per change.
- **Cause:** one change landed at three moments: the lane's volume (and the phone's, `DeviceVolume`) moved at once over the old audio, the soundstage was spliced into the old song, and the cut landed later with a device-buffer flush.
- **Fix:** a change that brings its own volume (a scheduled run, an audition, its end) fades what is heard out over half its time (`OutputLane.fadeOutThen`); when the heard gain reaches zero the session makes the WHOLE change (soundstage, volume, phone volume via `DeviceVolume.atSilence`, then the cut) and the new audio rises over the other half from its first frame. A listener's own pick or soundscape switch still crosses at the splice. `LaneFadeTest.outThenInIsOneVee`.
- **Timeline:** unchanged; the reported frame and heard clock are untouched.
- **Lesson:** a change made while audio is heard must be one event, or each of its parts is heard.
- **Follow-up (same day):** leaving the dock still spiked when no music had played before the audition: the music simply faded out (no transition), so nothing deferred the phone volume's restore, which landed at once under the fading audition. `DeviceVolume` now waits while a lane is FADING OUT (`AudioOutput.anyFadingOut`), looked at again whenever a lane falls silent, pauses or closes, and otherwise changes at once (waiting for no audio at all, the first version, never applied an entry's volume while it played). Emulator test: `SilentChangeTest`.

### 2026-12-05 · The named fades
- **Change:** every fade takes one of `docs/fades.md`'s four lengths (`Fades.java`, `packages/audio/fades.ts`, held equal by `fades.test.ts`). The splice crossfade (`renderAhead.ts`'s `CROSSFADE_SEC`) is the INSTANT fade, 10 ms instead of 50 ms; a soundscape switch is an instant fade-out and a short rise (no longer a 2 s crossfade); a pause is instant out, a resume short in; schedule events fade over the long fade (15 s) instead of 10% of the play time.
- **Timeline:** fades are gains on frames already placed; no position, clock or report moves.

### 2026-12-05 · Gapless songs and long crossfades
- **Change:** an AAC song ends where its audio ends: `SongDecoder` drops the frames past the media duration less the priming (the platform trims the priming but played the padding, a gap between album tracks). MP3s were already exact (the platform trims LAME's delay and padding). `GaplessDecodeTest` decodes two files cut from one tone to exactly their frames. A scheduled entry-to-entry change and a timer handing over to a run are LONG crossfades: the music on two renderers and lanes (`MusicSession.crossfadeTo`), the soundscape by its renderer's own transition. The phone volume only steps up within a run, made up in the mix (`DeviceVolume.trim`, `ScheduleChainVolumeTest`).
- **Timeline:** the trim only removes frames after a song's last real frame, so no position inside a song moves; the next song simply starts sooner, by the padding. During a music crossfade the outgoing renderer's reports are ignored and the incoming one reports from its own first frame, as on any new renderer.

### 2026-12-05 · A skip cut the old song out in two steps
- **Symptom:** between songs (a skip, a pick) the old song went down in two distinct steps before the new one began, rather than one cut.
- **Cause:** a cut with the music heard alone flushes the device buffer (`AudioOutput.cutFor`): the track's volume ramps to zero (step one), and the resync REWINDS every lane to the frame heard, so the old song's queued audio played again, opening through the 30 ms seam, until the renderer's splice a margin later crossfaded to the new song (step two).
- **Fix:** the resync of a cut holds that lane silent (`OutputLane.holdSilent`, instant fade) instead of replaying it: its old queue is dropped, and the new song rises from its first written frame (`armEntry` in `MusicRenderer.cutTo`). Other resyncs still rewind and replay.
- **Timeline:** unchanged; the playhead is the frame heard, as before, and the new song is written at the same splice frame and reported from it.

### 2026-12-06 · A jump within a song cracked and faded in twice
- **SUPERSEDED, reverted the same day:** the fix below left the music silent after a pick on the device (fade 0, queue ever more negative). Reverted to restore playback; the crack is open again.
- **Symptom:** a seek (also a skip or pick, by the same path) cracked and then faded in twice, in a five-minute song as in a long one. The Debugging log showed the lane's queue going NEGATIVE (-2048, -3584 frames) right after each jump.
- **Cause:** three things. The cut handed over only `FIRST_BATCH_SEC` (0.1 s) of new audio against a 0.107 s splice margin, so the lane ran dry right after the cut; running dry stopped the waveform mid-cycle (the crack). The renderer's splice then crossfaded from its history of the OLD position, which the output had already dropped, mixing old audio into the new start (the second fade-in). And a listener's own cut faded nothing out: it relied on the device flush, which only happens when music plays alone.
- **Fix:** every cut (`MusicRenderer.cutTo`) fades out over the instant fade (`OutputLane.fadeOutForCut`) WHILE the new audio opens and decodes; it waits for BOTH, a ready batch covering the margin plus one refill (`committedSec + SPLICE_SLACK_SEC + DECODE_BATCH_SEC`) and the fade at silence (`OutputLane.awaitFadedOut`, signalled by the writer, bounded for a halt), then holds the lane (`holdForCut`, keeping a session transition's entry time) and cuts; the sandbox starts the new audio clean (`fromSilence`, `RenderAheadEngine.enterFromSilence`) and the lane's one instant fade raises it from its first frame. A lane running dry now fades out over the instant fade and rises from its next written frame (`LaneFade.starving`), so an underrun is never a crack.
- **Timeline:** unchanged. The new audio is written at the same splice frame and reported from it; only the silence before it is as long as the decode takes.
- **Lesson:** a cut needs a ready signal on both sides, audio enough to outlast the margin and the old audio silent, and a fade that leaves the output must not be crossfaded back from the renderer's memory of it.

### 2026-12-06 · Desktop long crossfades on two music elements
- **Change:** `MusicPlayerService.play(path, crossfadeSec)` moves the playing element to `outgoing`, ramping its own lane gain to silence over the crossfade while the new element rises on its own lane; both feed the one EQ/reverb/width chain. Plan OK'd by Joe 2026-12-06.
- **Timeline:** the element's time is read only from the INCOMING element (`currentTime`, `trackUrl`, the analysis and the beat clock), from its first frame, as the phone's incoming renderer reports; the outgoing element is never read and its `ended` is ignored. Nothing moves the heard clock (`heardLagSec`). Checked headless in Chromium with two tones: the clock reads the new element from 0.00, the old tone falls through the fade and is gone once it closes, and a pause mid-crossfade silences both.

### 2026-12-07 · A jump in a variable-bitrate mp3 played 1.2 s ahead of its position
- **Symptom:** in a 13-minute VBR mp3 (LAME 3.93, a Xing frame, 32 to 256 kbit/s), after two jumps the loud entry the file has at 45.38 s was heard at a reported 44.2 s, and the visuals, placed by the reported position, drew the quiet intro over it: "the first big beats register as zero". Played from the start, it lined up.
- **Cause:** the gap #191 left open on purpose. `MediaExtractor.seekTo` still seeked Xing files by their 100-step table of contents, landing away from the time while stamping it. The beat trace's score put the entry at 45.41 s, matching the file. Two changes to the loudness gain made the same day (`peakWindow.ts`) were not the cause: Joe had reported the zero before them.
- **Fix:** `Mp3FrameIndex` walks a Xing file's frame headers ONCE per song, in the background when the song is started or prepared as the next, keeping every 32nd frame's byte (a few dozen KB for a two-hour mix; 17 ms for the 13-minute file on a desktop JVM, which matched an independent walk frame for frame). `SongDecoder` takes the frame from it and reads from there exactly as for a constant file (`Mp3Layout.constant` tells the two apart). A jump asked while the index is still being built WAITS for it (Joe: a visualizer seconds behind helps nobody), so the sound follows a moment later but in the right place; the build time is in the Playback log (`frame index: N frames in X ms`). `Mp3DeepJumpTest` checks the same five jumps into a 25-minute Xing file built from `seed-vbr.mp3` (a synthetic LAME VBR encode), sample for sample, and requires the exact path; its first jump comes before anything built the index.
- **Confirmed:** Joe on android-latest, 2026-12-07: "beat matches exactly now".
- **Lesson:** when the visuals and the sound disagree only after a jump, play from the start first: it splits the player from the analysis in one listen.

### 2026-12-07 · Starting from silence: one way in
- **Symptom:** playback started from silence (a resume, a lifted halt, a pick or a scheduled run from a pause) played leftover buffer content first, in many situations, for as long as anyone can remember.
- **Cause:** six ways back from silence, and only the cut rendered fresh audio. A resume played the lane's queue rendered before the pause (and a setting changed meanwhile only from a splice a margin in), a fade-in ran over it, a lifted halt rewound and REPLAYED it, and when every lane held, the AudioTrack was paused without a flush and played what it held on `play`. Each earlier fix closed one of the ways in.
- **Fix:** `OutputLane.enter` is the one way in (`setPaused(false)` is gone; `holdSilent` is the output's cut's alone, held by `EntryContractTest`): drop the queue, hold the fade, have the renderer render again from the playhead (`RenderAheadEngine.enter`, `musicEnter`/`soundscapeEnter`), rise from the first frame written. A lifted halt enters every playing lane (`enterAfterHalt`); every lane holding flushes the device (`resync(false)`), and every start opens the seam. Plan OK'd by Joe 2026-12-07.
- **Timeline:** positions do not move. A resume re-renders the same frames (rewound to the checkpoint at the first grid point at or past the playhead, under 6 ms on), so the reported frame and the heard clock are as before; the flush on every-lane-holding rewinds the held playheads to the frame actually heard, as a halt already did. `musicVoice.test.ts` checks the re-render is sample for sample; `CleanEntryTest` checks the old queue is never mixed after a pause or a halt.
- **Lesson:** a rule about how sound starts must be a single function, or each new feature finds another door.

### 2026-12-08 · A scheduled run in the background reported playing and stayed silent
- **Symptom:** with the app in the background (closed with a card up, or paused), a scheduled run showed as playing on the lock screen and nothing was heard until the app was left again, up to two minutes later. A manual press, the app in front and a cold start all worked.
- **Cause:** a streaming AudioTrack sounds only once its buffer is filled to its START THRESHOLD, the whole buffer unless set. In the background the buffer is the deep `DEEP_BUFFER_SEC` (4 s), the track had been flushed when every lane held, and the renderers render only a lead ahead of the playhead: the track waited for a fill that waited for the track to move. The Playback log showed it: the track PLAYING, both channels' audio ready in under 2 s, then a write blocked until the buffer was full, and the song heard right after. A press escaped it because `interact` collapses the depth first; the app in front and a fresh track are shallow.
- **Fix:** `AudioOutput.play` is the one place a track starts. From Android 12 every track is built with its start threshold at the shallow depth (`setStartThresholdInFrames`); before it, a track starting deep starts at the shallow depth and deepens after `INTERACTIVE_HOLD_SEC`, as after a press. Once sounding, the buffer is as deep as before. `DeepStartTest` feeds a lane one second ahead in the background and requires its playhead to move, from a fresh output and after a pause. Plan OK'd by Joe 2026-12-08.
- **Timeline:** unchanged. The heard clock still maps from `playedNanos`, set at the same point before `play`; only when sound begins changed, and it now begins with the shallow depth queued, as in the foreground.
- **Lesson:** a platform default that decides WHEN sound starts is part of the start path; name it and set it, or the depth it depends on becomes a hidden condition.
- **Follow-up (2026-12-08):** a song tapped with no renderer open (the first play after an update, "no song" shown) played a moment of the pool's first song. `choose` opened the renderer through `play` and only then chose, so whenever the renderer's thread ran its first stage before the choice reached it, `startFirst` started the pool's pick on the fresh, audible lane and the device heard it before the cut. The renderer now opens WITH the chosen song (`MusicRenderer.cueChosen`), so nothing else is rendered.
- **Follow-up (2026-12-08):** a pause with the soundscape in the mix clicked. The flush made as every lane fell silent cut off the device while it was still playing their fade-out. The device buffer is now flushed when a lane is played again, with the track paused, which is silent.

### 2026-12-09 · The click at a song's start: a ready chunk before the cut
- **Symptom:** a sharp click at the start of every song picked from the list or stepped to with next, its sound depending on the song (some twice, some none). The crack left open by the 2026-12-06 revert.
- **Cause:** the cut handed over 0.1 s of the new song against a 0.107 s splice margin, so the lane ran dry right after the cut and the waveform stopped mid-cycle.
- **Fix (Joe's plan, OK'd 2026-12-08):** the first batch is a READY CHUNK, the output's commitment plus the splice slack plus one refill (`MusicRenderer.firstBatchSec`), decoded before the cut; the lane's existing entry raises it from its first frame over the instant fade. A separate commit adds a safety net: a lane about to run dry fades its last instant fade's worth to nothing and rises from its next written frame (`OutputLane.mixInto`, `starveFrames`), logged as "lane ran dry". The reverted parts (waiting for the old song to fade out, `fromSilence`) stay out.
- **Timeline:** unchanged. The new song is written at the same splice frame and reported from it; only the cut lands as much later as the decode takes, the old song playing on.

### 2026-12-10 · An in-app pick waited behind the deep buffer: one way in (Transport)
- **Symptom:** back in the app with music and a soundscape playing, a song picked in the app was written to the output 1.4 s after the tap and heard 6.3 s after it.
- **Cause:** returning to the app DRAINS the deep background buffer rather than flushing it (a flush is a hiccup), and only a press from outside the app (lock screen, notification, car, widget) collapsed it (`AudioOutput.interact`). With the soundscape heard, a music cut cannot flush the device itself (`cutFor`), so the pick's splice landed behind about four seconds of queued sound. The same rule was present on some ways in and missing on others, which is the pattern behind most recent start defects.
- **Fix:** every way playback is started, paused, picked or switched now goes through `Transport.request(source, intent)` (step 1 and 2 of Joe's consolidation plan, https://claude.ai/artifact/P1xumwtX8iGsNK8xQ6qhu2): it logs a `transport:` line with the output's depth and both sessions' state, and applies the press rule for every LISTENER source (app, media, widget), not for the schedule or the system. The scattered `interact()` calls are deleted. `PressCollapseTest` (emulator): a request of the app's leaves a draining output shallow with what is written heard within a second; the schedule's leaves a deep one deep.
- **Timeline:** a collapse is the existing resync (the track flushed, every lane rewound to the frame heard); `MusicReportClockTest` already covers the reported frame across `interact`. Nothing new moves the reported frame or the heard clock; what changes is that the collapse now happens for in-app requests too.
- **Lesson:** a rule about WHO asked belongs where every request passes, not in each caller.

### 2026-12-10 · The click at a pick: no device flush, an S-curve splice
- **Symptom:** picking a song while music played alone gave a sharp click at the cut.
- **Cause:** with music the only lane, a cut flushed the device buffer (`AudioOutput.cutFor`), and the platform's few-millisecond volume ramp at a flush chopped the song. With the soundscape on, the cut was the renderer's 10 ms LINEAR splice crossfade, whose corners are also audible. A fade-out before the flush cannot help: the flush discards the faded audio still in the buffer.
- **Fix (Joe's OK 2026-12-10):** `cutFor`, `cutLane` and `OutputLane.holdSilent(double)` are deleted; every cut is the splice crossfade, now an S-curve (smoothstep, weights summing to one) over the instant fade, eased to 50 ms (`Fades.INSTANT_SEC`, `FADE_INSTANT_SEC`).
- **Timeline:** a music-alone cut is heard after the queued shallow buffer rather than at once (the same latency the soundscape-on case always had); no reported frame or heard clock moves, because no flush or resync happens.
- **Lesson:** a fade only removes a click if the faded audio is actually heard.

### 2026-12-16 · A setting edited after a return is a press (Joe's OK 2026-12-16)
- **Symptom:** a soundscape setting, a soundstage or a volume touched in the first seconds back in the app was heard only once the draining background buffer (up to 4 s) had played out.
- **Change:** those edits are Transport requests of their own intent, `SETTING`, from the app, so the press rule collapses a deep or draining buffer first (`AudioOutput.interact`), as for a pick. Shallow already, the press does nothing and the request is not logged (a slider sends one per step).
- **Timeline:** the collapse is the existing resync that `MusicReportClockTest` covers across `interact`; nothing new moves the reported frame or the heard clock.

### 2026-12-10 · A second decoder: formats the phone cannot read (Joe's OK 2026-12-05)
- **Change:** WMA, AIFF, APE, WavPack, Musepack, DSD (DSF, DFF), TTA, and ALAC on phones without its decoder, are decoded by the app's own FFmpeg build (`FallbackSongDecoder`, `app/src/main/cpp/songFallback.c`). Which decoder reads a song is asked once per song (`SongFormats`), never tried and switched after a failure; every other format stays on `SongDecoder`.
- **Timeline:** one decoder for both sides. Playback reads the fallback's PCM, and the analysis reads the SAME decoder's PCM as a WAV (`FallbackWavStream`, served by `MusicFileServer`), since the WebView cannot decode these formats either. In a WAV a byte is a sample, so a range request lands exactly, and Mediabunny decodes PCM with no encoder delay to restamp. DSD is decoded at 88.2 kHz.
- **Seeks are exact by test, not by trust:** reading from frame s equals the whole-file decode from s. ASF (WMA) packet timestamps are the packet's, not its first sample's, and landed tens of samples off, so a WMA seek decodes from the start and counts (about 0.4 s for five minutes on a desktop CPU; more on a phone). The decoder is reopened at every seek, because a flush left DSD's filter state in place.
- **Tests:** `apps/soundscapes/android/ffmpeg/testSongFallback.sh` on the host, and `FallbackDecodeTest` on the emulator (each format's seeks against its whole decode, and the WAV fetched by range through a real WebView against the played samples). APE and Musepack have no encoder in FFmpeg and are covered by neither: their seeks rest on their demuxers' timestamps, like the formats that passed.
- **Could repeat:** 2026-11-29 (the player elsewhere than the analysis). Ruled out by construction here, since both read one decoder, and by the tests against an independent whole decode.

### 2026-12-24 · The heard frame is counted past the head's 32 bits
- **Change:** `AudioOutput.head()` extends the track's 32-bit playback head to a full count, reset where the track is flushed or replaced, and `heardNanos` reads the track, its base and its timestamp under the output's lock in one step, the timestamp's frame extended the same way.
- **Timeline:** unchanged for the first 24 h 51 min of a track: the count is then the head's own. Past it, the heard frame carries on where it jumped back by 2^32 before.
- **Tests:** `AudioOutputClockTest` (the wrap, the sign bit, a reading slightly behind the last); `MusicReportClockTest` on the emulator covers the reported frame as before.
