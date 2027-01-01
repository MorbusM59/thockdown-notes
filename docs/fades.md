# Fades (Thockdown Soundkeeper, Android)

The rules every change of what is heard follows on the phone. Specified by
Joe on 2026-12-05. The desktop app follows the same table (Joe, 2026-12-21;
see "On desktop" at the end). Code and help text
name fades by the names below and by nothing else.

## The four fades

| Name | Length | What it is for |
|---|---|---|
| **none** | 0 | Sound streams chained seamlessly: one song's last sample is followed by the next song's first, with no gap and no overlap. |
| **instant** | 50 ms | As snappy as possible; only long enough that the cut does not click. |
| **short** | 250 ms | A camera pan from one sound scene to the next. |
| **long** | 15 s | A gentle ease between two states that should not be noticed. |

A fade is a **fade-in** (from nothing), a **fade-out** (to nothing) or a
**crossfade** (between two streams; short or long only).

## The curve

Every fade, of every length and kind, on the phone and the desktop, follows
ONE curve (Joe, 2026-12-18): the gain moves **linearly in its cube root**.
From full to nothing that is `(1 - t)^3`, from nothing to full `t^3`, where
`t` runs 0 to 1 over the fade. Its loudness falls about evenly, it is at
-60 dB with a tenth of the fade left and lands on zero with no slope, so the
end of a fade is never heard as a cut. (A linear gain, used before, falls
from -20 dB to nothing in its last tenth, which was heard as a cut at the
end of a long fade.) A fade asked for mid-fade starts from the level
reached, on the same rule.

A **crossfade** between two unrelated streams pairs the falling side's
`(1 - t)^3` with its equal-power partner `sqrt(1 - (1 - t)^6)` on the rising
side, so the two together keep the loudness even.

Defined once in `packages/audio/fades.ts` (`fadeLevel`, `crossfadeIn`, and
`fadeParam` for a Web Audio gain) and `Fades.java` (`level`, `crossfadeIn`,
used by `LaneFade` and the phone's pause and channel-off fades). A pause or
channel-off runs for the full instant interval from the current gain to zero.
Exceptions are the exponential glide for a setting and a renderer splice, which
blends two copies of the SAME audio and so must sum to one (an S-curve).

**Any fade-out to nothing is instant.** Where a rule below would fade out
to nothing over a short fade, the fade-out is instant.

A fade that must be silent at a moment (a timer's end) is placed so that
it is HEARD reaching silence then: a fade made in the phone's mix is heard
the output's lead later (`AudioOutput.mixLeadSec`), so it starts and ends one
lead early.

## Which case gets which

| Situation | Out | In |
|---|---|---|
| A song ends naturally into the next | none | none |
| A song skipped, picked, or a position changed within it | instant | instant |
| A soundscape started, stopped or switched | instant | short |
| A pause and its resume, of any kind (the pause button, a disconnected output, a call) | instant | short |
| Play pressed on the combined stream | | music instant, soundscape short |
| A channel switched off or on | instant | that part's own rule |
| The song pool changes under the playing song | instant | short |
| Opening or closing a schedule entry in the dock (its audition) | instant | short |
| Schedule playback starts | | long, starting at the start time |
| Schedule playback ends with nothing after it | long, ending at the stop time | |
| One schedule entry follows another | long crossfade, complete AT the new entry's start time | |
| A timer ends and schedule playback takes over | long crossfade, complete when the timer ends | |
| A timer ends with nothing after it | timer of 10 minutes or less: instant; longer: long, ending when the timer ends | |
| A timer starts playback | | instant |
| A volume, soundstage or soundscape setting edited | applied with no delay, over a short glide | |

- **The combined stream** (music and soundscape together) is treated as a
  soundscape. When only one part of it changes, that part follows its own
  rule.
- **A fade at a time stamp is placed so that it is COMPLETE at that time
  stamp**: a schedule entry is at 100% at its start time, and silent at its
  stop time.
- **A change arriving in the middle of a fade** continues from the level the
  fade has reached; it never restarts from full or from zero.
- There is no other fade length. The older rule, a fade of 10% of the play
  time up to 5 minutes, is gone.

## The phone's volume

A schedule entry sets the phone's own (media) volume. The phone's volume is
one level for the whole phone and cannot be crossfaded, so:

- **It only ever moves up, and only at the start of a transition.**
- **The new entry is quieter:** the phone stays where it is; the app's own
  volume makes up the difference.
- **The new entry is louder:** the phone steps up to it the moment the
  transition begins, and in the same step the app's volume drops by exactly
  as much, so nothing heard changes. The crossfade then runs on the app's
  volume alone.
- **Schedule playback ends:** the phone goes back to where the listener had
  it, unless they changed it themselves meanwhile.
- **The listener's own music or soundscape plays:** the schedule does not
  set the phone. When theirs ends and the run enters from silence, the phone
  is set then. A run that already sounded beside theirs has no such silence
  and keeps the phone where it is until its next entry. Nor has a run a timer
  crossfades theirs into: the phone stays where it is and the app's own
  volume makes up the difference. A volume the run had set before the
  listener began stays until the run ends, and is put back then.

This holds through any chain of entries: each entry's loudness is reached
as phone level times app level, with the phone at the highest level any
entry of the chain has needed so far.

How it is built: `DeviceVolume.prepare` decides a raise from the schedule's
alarm BEFORE the sessions make their change, so every scheduled lane's gain
(`DeviceVolume.trim`, the entry's wanted level against the level the phone
holds, never above 1) is already the one that goes with the new phone level;
the phone itself steps once the audio mixed with those gains reaches the ear
(`AudioOutput.mixLeadSec`), so the step and the gain change are heard
together. Whether a run is heard at all, and alone, is asked of the two
sessions each time (`DeviceVolume.runHeard`). `ScheduleChainVolumeTest` walks a chain of three entries.

## How a long crossfade is built

- **Music:** two streams. The playing renderer and its lane fade out over
  the whole fade while a fresh renderer and lane play the new entry's set and
  rise over the same span; the old pair closes once silent
  (`MusicSession.crossfadeTo`). Anything the listener does meanwhile ends the
  fade-out at once, by the instant fade.
- **Soundscape:** the renderer crosses its two voices over the whole fade
  (`SoundscapeRenderer.transition`), and the lane's gain moves from the old
  entry's to the new one's over the same span.
- Both start when the entry-to-entry alarm fires, one long fade before the
  new entry's start, so they are complete at it. A timer with a run due at
  its end starts its fade one long fade early for the same reason, whatever
  its own fade would be.

## Starting from silence
Nothing queued before a silence is ever heard after it. Every way a lane becomes heard again (a resume, a pick or a scheduled run from a pause, an audition, a lifted halt) is ONE call, `OutputLane.enter`: the lane drops its queue past the playhead, holds its fade at zero, and its renderer renders again from there, either the caller's change (a cut, a restart) or, for a plain resume, the same stream with the settings as they are now (`RenderAheadEngine.enter`: the voice rewound to its checkpoint at the first grid point past the playhead, nothing crossfaded from the history). The fade rises from the first frame written. When every lane has held, the output flushes the device buffer before it plays again (never while the fade-out still plays), and every start opens THE SEAM, which empties the limiter's lookahead. A new lane has nothing queued and needs none of this. `EntryContractTest` keeps sessions from assembling an entry of their own; `CleanEntryTest` (emulator) checks a resume and a lifted halt never mix the old queue.

A soundscape at volume 0 (its channel switched out, its slider at the bottom) is not paused but HOLDS: nothing is rendered while nobody hears it. Turned up, its lane stays held until its renderer has rendered from the frame it stopped at (the same request as a plain resume), and the volume glides up from there (`OutputLane`, UNHEARD). A run a timer hands over to is then not crossed into but starts at the timer's end. `UnheardLaneTest` (emulator) checks it.

## Songs chained with no gap

MP3 and AAC encoders add silence at both ends of a file. It is recorded in
the file (the LAME header of an MP3; the edit list or iTunSMPB tag of an AAC)
and trimmed at decode time, so two tracks of one album play straight
through.

## On desktop

The listener's own changes follow the table: the music player
(`MusicPlayerService.play`) crosses a song changed while one is heard over
the INSTANT fade on two lanes, starts a song from silence by the INSTANT fade
and resumes by the SHORT one; a song that ended runs into the next with none
(not gapless: the element's own padding stays). A pause, a stop and a seek
fade out by the INSTANT fade. The soundscape's live playback
(`soundscapeLivePlayback.ts`) stops by the INSTANT fade, starts by the SHORT
one, and takes a listener's change of soundscape as INSTANT out, then SHORT
in. Not yet the table's: a pool change under the playing song is a pick
(instant in, not short), and the channel switches keep their own glides.

The desktop draws the whole-output fades on one master gain after the duck
(`packages/soundscape/audioOutputBus.ts`'s `setOutputMaster`, which ramps from
the level reached, so a change mid-fade carries on), driven by `App.tsx`: a
run fades in LONG from its start time, a change of entry moves the master
over LONG, and a run ending with nothing after it, or a timer longer than
`TIMER_SHORT_MAX_SEC` ending with nothing after it, fades out LONG so as to be
silent at that moment. The LONG crossfades are built the phone's way: the music on two streams
(`MusicPlayerService.play`'s `crossfadeSec`: the playing element moves to
`outgoing` and falls to silence on its own lane gain while the new one
rises on its own; position, duration, the beat clock and the analysis read
only the incoming element, from its first frame; anything the listener does
meanwhile cuts the outgoing one by the instant fade), the soundscape by the
engine's own transition (`SoundscapeEngine.apply`'s `switchSec`), the entry's
soundstage gliding over the same span. One entry following another is heard
from LONG before its start, so the crossfade is complete AT it; a channel the following entry leaves out
falls to silence over that same LONG fade. A timer
handing over to a run hands over a LONG fade before its end, so that
crossfade too is complete at the timer's end.
