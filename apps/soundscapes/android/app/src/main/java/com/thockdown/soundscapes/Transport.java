package com.thockdown.soundscapes;

import android.content.Context;

/**
 * THE ONE WAY IN for everything that starts, stops, picks or switches what
 * is heard: the page's plugins, the media session (lock screen,
 * notification, headphones, Android Auto), the home-screen widget, the
 * schedule's alarms, the output's halts and the app's move to and from the
 * background. Each asks with a SOURCE (who asked) and an INTENT (what for).
 *
 * Why one: every earlier "slow" or "click" defect of playback start was one
 * of the preparatory steps (the halt gate, collapsing a deep device buffer
 * on a listener's press, starting the service, deciding the target state)
 * present on some ways in and missing on others; fixing one way in at a time
 * kept breaking another. The plan (Joe, 2026-12-10,
 * https://claude.ai/artifact/P1xumwtX8iGsNK8xQ6qhu2) moves those steps here,
 * one at a time, so they run in the same order for every request.
 *
 * Stage 1 (this): a pass-through. Every request is logged to the Playback
 * log with the state it found, then runs exactly what its caller ran
 * before. A Playback log line about a session or the output with no
 * `transport:` line before it is a way in that was missed.
 *
 * Lock order: a request is made with no session lock held, except SYSTEM
 * requests, which may come from inside the audio connection; those read
 * only the output's state, never a session's.
 */
final class Transport {
    private Transport() {
    }

    /** Who asked. A listener's sources are APP, MEDIA and WIDGET. */
    enum Source { APP, MEDIA, WIDGET, SCHEDULE, SYSTEM }

    /** What for. */
    enum Intent {
        PLAY, PAUSE, STOP,
        PICK_SONG, STEP_SONG, SEEK,
        PICK_SOUNDSCAPE, STEP_SOUNDSCAPE,
        CHANNEL, STAGE, CATALOG, AUDITION, TIMER,
        SCHEDULE_EVENT, SCHEDULE_STATE,
        HALT, LIFT, BACKGROUND, FOREGROUND
    }

    private static volatile Context app;

    /** A request from `source` for `intent` (`detail` names its argument, or ""), carried out by `apply`. */
    static void request(Context context, Source source, Intent intent, String detail, Runnable apply) {
        if (context != null && app == null) app = context.getApplicationContext();
        if (PlaybackLog.isOn()) PlaybackLog.add("transport: " + source + " " + intent + (detail.isEmpty() ? "" : " " + detail) + " [" + state(source) + "]");
        apply.run();
    }

    /** The state a request found: output (halted, depth), music and soundscape. */
    private static String state(Source source) {
        String output = AudioOutput.describe();
        Context context = app;
        if (source == Source.SYSTEM || context == null) return "output " + output;
        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        String musicState = !music.isActive() ? "none" : music.isPlaying() ? "playing" : "paused";
        String soundscapeState = !soundscape.isActive() ? "none" : soundscape.isAudible() ? "playing" : "silent";
        return "output " + output + ", music " + musicState + ", soundscape " + soundscapeState;
    }
}
