# Soundkeeper session rules

What the soundscape session does with play, pause, the timer and the schedule. **The phone's
`SoundscapeSession.java` is the reference**: these rules are written from what it does today, and
the desktop implements the same rules in TypeScript. A change of behaviour starts HERE, with a rule
and a case in `packages/visualizer/schedule/sessionCases.json`, and reaches both apps together.
Fade names are `docs/fades.md`'s.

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
- **P7** A change of soundscape while PLAYING is a crossfade (short); from silence, a fade in.

## Navigation by tab (Joe 2026-12-11)
Something PICKED to play now is played by the tab it was picked in (`mixTransport.ts`'s `playFrom`,
called by both apps; `mixTransport.test.ts`).
- **N1** DASHBOARD (its pool list, and the visualizer's song list of the same pool) is regular
  playback: a pick is navigation like next and previous. From silence it starts the mix as play does
  (P1), the soundscape with it; while anything is heard only the song changes.
- **N2** SONGS is the music alone: the music channel switches in and the soundscape's out.
- **N3** SOUNDSCAPES is the soundscape alone: the soundscape channel switches in, the music's out,
  and the soundscape plays.

## Timer
- **T1** The timer counts while the listener's own play is under way: soundscape regular PLAYING,
  or the listener's music playing.
- **T2** It counts the whole duration from a start, a change of soundscape, or a resume. Pause ends
  the countdown (no remaining time is kept).
- **T3** At the end it fades out over the timer's fade and regular mode becomes STOPPED, handing
  back to the schedule. The music ends with it, over the same fade.
- **T4** If a scheduled run is in force at the timer's end, the timer's fade is at least the long
  fade and crossfades into that run, finishing at the timer's end.
- **T5** Undoing (a resume, a pick) before the end cancels a fade under way, back to full over the
  short fade.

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
