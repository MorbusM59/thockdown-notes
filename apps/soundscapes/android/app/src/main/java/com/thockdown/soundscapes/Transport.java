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
 * In order, for every request: it is logged to the Playback log with the
 * state it found (a Playback log line about a session or the output with no
 * `transport:` line before it is a way in that was missed); the halt gate
 * (liftsInstead); the press rule (isPress); then the caller's own code.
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
        if (liftsInstead(context, source, intent)) {
            // Play while disconnected (or after a lost focus) resumes the halted
            // output on the route available, and changes nothing else (AUDIO DEVICE).
            AudioConnection.get(context).resume(-1);
            return;
        }
        if (isPress(source, intent)) AudioOutput.interact();
        apply.run();
    }

    /**
     * THE HALT GATE: a play pressed outside the app (lock screen,
     * notification, car, widget) while the output is halted only lifts the
     * halt. The app's own transport tap makes the same decision before it
     * sends anything (mixTransport.ts's toggleMix, the orb and the play button
     * alike), so a play the page sends is already the outcome of that rule
     * and is carried out as sent.
     */
    private static boolean liftsInstead(Context context, Source source, Intent intent) {
        if (intent != Intent.PLAY || context == null) return false;
        if (source != Source.MEDIA && source != Source.WIDGET) return false;
        return !AudioConnection.get(context).isConnected();
    }

    /**
     * THE PRESS RULE: what a listener asks for is heard now, not after the
     * seconds a deep background buffer holds, so every listener request
     * collapses the device buffer to the foreground's depth first
     * (AudioOutput.interact; nothing to do when it is shallow already).
     * Whoever asked: a song picked in the app after a return from the
     * background waited behind ~4 s of buffer while the same pick from the
     * lock screen did not, because only the media controls applied the rule.
     * Not for the timer (it changes nothing heard when set), the schedule or
     * the system (battery: nobody is waiting on them), nor while the output is
     * halted, which a lift resyncs anyway.
     */
    static boolean isPress(Source source, Intent intent) {
        boolean listener = source == Source.APP || source == Source.MEDIA || source == Source.WIDGET;
        return listener && intent != Intent.TIMER && !AudioOutput.isHalted();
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
