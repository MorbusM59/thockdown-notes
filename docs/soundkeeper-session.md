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
- **N1** DASHBOARD (its pool list, and the visualizer's song list of the same pool) is regular
  playback: a pick is navigation like next and previous. From silence it starts the mix as play does
  (P1), the soundscape with it; while anything is heard only the song changes.
- **N2** SONGS previews the tapped library file independently of the pool, channel switches
  and transport. Another tap replaces the preview. Leaving Songs, or the previewed song's end,
  returns regular playback as it was before the tap, as leaving the editor does (N3): the same song
  at the same place, playing or paused (Joe, 2027-01-01). Regular playback is held still meanwhile
  and keeps its state: the timer counts on, and its end during a preview leaves it paused (T3).
  - An output that disconnects or loses its focus during a preview halts as at any other time, and
    the return does not lift it: play does.
  - A song tapped while the output is halted is heard; the return halts regular playback again.
  - A control outside the app (lock screen, headphones, car, widget) ends the preview and then acts
    on regular playback, which is what it shows.
- **N3** SOUNDSCAPES previews the soundscape being edited. Edits are saved. Leaving the editor
  returns to the original playback selection and play state.
- **N4** A soundscape picked from Android Auto's list switches the soundscape channel in and plays
  it as regular playback (P7).

## Play presets (phone, car and desktop)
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
- **T3** The timer's end is the same event as the listener's pause (P2): it fades out over the
  timer's fade, then the soundscape and the music are PAUSED, and the next play carries on with the
  same song at the same place (Joe, 2027-01-01). With a scheduled run in force regular mode becomes
  STOPPED instead and the run is heard; unlike a pause, the timer's end never switches the schedule
  off. The fade is timed by when it is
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
The desktop follows S3, T2, T6 and P7 since 2026-12-21 (Joe chose the phone's rules for all three).
- **P8, N4, L2** Do not apply: the desktop always has a soundscape selected and has no car.
- **L1** holds; the desktop keeps its own six slots (`playPresetSlots.ts`, the same rules and shared
  cases as `ListeningPresets.java`). With no regular STOPPED on the desktop, a different soundscape
  while paused is simply selected, and the next play opens it. A recall also unmutes the music
  (the phone has no mute). During a scheduled run it changes the listener's own settings, heard
  once the run ends (R2).
- **R2** The desktop plays one entry at a time. During a run the sets, filter and tags shown are the
  listener's own, as on the phone, and changing them is heard once the run ends.
