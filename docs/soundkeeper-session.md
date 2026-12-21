# Soundkeeper session rules

What the soundscape session does with play, pause, the timer and the schedule. **The phone's
`SoundscapeSession.java` is the reference**: these rules are written from what it does today, and
the desktop implements the same rules in TypeScript (`apps/notes/src/sound/soundkeeperSession.ts`,
its cases in `soundkeeperSession.test.ts`, each named by rule; the schedule's are shared,
`packages/visualizer/schedule/scheduleCases.json`, run by both apps). A change of behaviour starts
HERE, with a rule and a case, and reaches both apps together. Fade names are `docs/fades.md`'s.
Resynced with the phone on 2026-12-21; where the desktop does not yet follow a rule, the last
section says so.

## State
- **S1** Regular mode is one of STOPPED, PLAYING, PAUSED. What is heard comes from one source:
  REGULAR (regular mode PLAYING or PAUSED), SCHEDULE (regular STOPPED and a scheduled run in force),
  or NONE.
- **S2** Regular PLAYING or PAUSED overrules the schedule: a run in force is suspended, not heard.
- **S3** The music and soundscape channel switches are persisted. A channel switched off plays
  silent; a scheduled run ignores the channel switches, the live volumes and the live soundstage.

## Play and pause
- **P1** Play starts regular PLAYING (from STOPPED or PAUSED). From silence it fades in.
- **P2** Pause during regular PLAYING moves to PAUSED.
- **P3** Pause while a scheduled run is heard (regular STOPPED) switches the schedule OFF, visibly,
  and silences the run.
- **P4** PAUSED left alone for 30 minutes (`PAUSE_STOP_MS`) becomes STOPPED, handing back to the
  schedule over the long fade (`HANDOVER_FADE_SEC`).
- **P5** Stop (or the app closed) is STOPPED: the schedule's run, if any, is heard; else the session ends.
- **P6** A scheduled run that begins while regular mode is PAUSED takes over: regular becomes STOPPED.
- **P7** A change of soundscape while PLAYING is instant out, short in; from silence, a short fade
  in. The soundscape already in force, chosen again by anyone, is NO change: nothing fades and the
  timer keeps counting.
- **P8** Play with nothing heard and no session plays the soundscape heard last; with none, the
  factory default (Stormy Night); with that gone, the first soundscape listed.

## Navigation by tab (Joe 2026-12-11)
Something PICKED to play now is played by the tab it was picked in (`mixTransport.ts`'s `playFrom`,
called by both apps; `mixTransport.test.ts`).
- **N1** DASHBOARD (its pool list, and the visualizer's song list of the same pool) is regular
  playback: a pick is navigation like next and previous. From silence it starts the mix as play does
  (P1), the soundscape with it; while anything is heard only the song changes.
- **N2** SONGS is the music alone: the music channel switches in and the soundscape's out.
- **N3** SOUNDSCAPES is the soundscape alone: the soundscape channel switches in, the music's out,
  and the soundscape plays.
- **N4** A soundscape picked from Android Auto's list switches the soundscape channel in and plays
  it as regular playback (P7).

## Play presets (phone and car; not on the desktop yet)
- **L1** A preset applied WITHOUT play (a tap on the phone) sets the channels, volumes, soundstage,
  library and soundscape together. A different soundscape while PLAYING is changed as in P7; while
  PAUSED, regular mode becomes STOPPED (handing back to the schedule, P5) and the next play opens
  the preset's soundscape. Nothing starts.
- **L2** A preset applied WITH play (the car) chooses its soundscape and plays it (P7), or plays
  what is in force when it is the same one.

## Timer
- **T1** The timer counts while the listener's own play is under way: soundscape regular PLAYING,
  or the listener's music playing.
- **T2** It counts the whole duration from a start, a change of soundscape, or a resume. Pause ends
  the countdown (no remaining time is kept).
- **T3** At the end it fades out over the timer's fade and regular mode becomes STOPPED, handing
  back to the schedule. The music ends with it, over the same fade. The fade is timed by when it is
  HEARD: it reaches silence as heard at the timer's end (on the phone it is made in the mix one
  output lead early, because the end drops the device buffer).
- **T4** If a scheduled run is in force at the timer's end, the timer's fade is at least the long
  fade and crossfades into that run, finishing at the timer's end.
- **T5** Undoing (a resume, a pick) before the end cancels a fade under way, back to full over the
  short fade.
- **T6** Changing the timer while the listener's own play is under way (T1) counts the whole new
  duration from now. Setting the duration and fade it already has is no change.

## Schedule
- **R1** Schedule entries are the rows of `soundscapes-schedule` (`schedule.ts` computes week-minute
  events): a stop earlier than the start runs into the next day; the day toggle is the START day;
  start equal to stop is the whole day; overlapping active entries: the HIGHER row wins.
- **R2** Entries never mix: the winning entry owns all sound (no set = no music), at its own mix
  (device volume, music volume, soundscape volume, soundstage).
- **R3** One run moving to the next entry is a crossfade over the run's fade, finished at the new
  entry's start.
- **R4** With regular STOPPED and no run in force, the session ends (fading out what is heard).
- **R5** Opening an entry in the dock auditions it (short fade); closing restores what played.

## Where the desktop differs (2026-12-21)
Each is a desktop change of behaviour and waits for Joe (working rules 2.1).
- **S3** On the desktop regular play is derived from what is HEARD (`App.tsx`'s `regularHeard`), so
  switching the soundscape channel out while no music plays pauses regular mode and ends the
  timer's countdown; on the phone a channel switched out plays silent and the session keeps
  PLAYING.
- **T2** A change of soundscape while playing does not restart the desktop's countdown
  (`soundscapeChanged` exists and is tested but nothing calls it).
- **T6** Any new timer value restarts the desktop's countdown, the same values included.
- **P7** The desktop's change of soundscape is not yet instant out, short in (step 5 of the desktop
  integration plan adopts the phone's fade table).
- **P8, N4, L1, L2** Do not apply: the desktop always has a soundscape selected, has no car, and has
  no play presets yet.
