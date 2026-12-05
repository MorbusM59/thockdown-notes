# Fades (Thockdown Soundkeeper, Android)

The rules every change of what is heard follows on the phone. Specified by
Joe on 2026-12-05; the desktop app is not covered yet. Code and help text
name fades by the names below and by nothing else.

## The four fades

| Name | Length | What it is for |
|---|---|---|
| **none** | 0 | Sound streams chained seamlessly: one song's last sample is followed by the next song's first, with no gap and no overlap. |
| **instant** | 10 ms | As snappy as possible; only long enough that the cut does not click. |
| **short** | 250 ms | A camera pan from one sound scene to the next. |
| **long** | 15 s | A gentle ease between two states that should not be noticed. |

A fade is a **fade-in** (from nothing), a **fade-out** (to nothing) or a
**crossfade** (between two streams; short or long only).

**Any fade-out to nothing is instant.** Where a rule below would fade out
to nothing over a short fade, the fade-out is instant.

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

This holds through any chain of entries: each entry's loudness is reached
as phone level times app level, with the phone at the highest level any
entry of the chain has needed so far.

## Songs chained with no gap

MP3 and AAC encoders add silence at both ends of a file. It is recorded in
the file (the LAME header of an MP3; the edit list or iTunSMPB tag of an AAC)
and trimmed at decode time, so two tracks of one album play straight
through.
