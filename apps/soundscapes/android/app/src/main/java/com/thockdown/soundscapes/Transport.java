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
 * `transport:` line before it is a way in that was missed); then decide()
 * says whether it only lifts a halt, collapses a deep buffer first, or just
 * runs; then the caller's own code runs. TransportContractTest keeps every
 * way in coming through here.
 *
 * Lock order: a request is made with no session lock held, except SYSTEM
 * requests, which may come from inside the audio connection; those read
 * only the output's state, never a session's.
 */
final class Transport {
    private Transport() {
    }

    /** Who asked. A listener's sources are APP, MEDIA and WIDGET; the timer running out is TIMER. */
    enum Source { APP, MEDIA, WIDGET, SCHEDULE, TIMER, SYSTEM }

    /** What for. */
    enum Intent {
        PLAY, PAUSE, STOP,
        PICK_SONG, STEP_SONG, SEEK,
        PICK_SOUNDSCAPE, STEP_SOUNDSCAPE,
        CHANNEL, STAGE, SETTING, CATALOG, AUDITION, TIMER,
        SCHEDULE_EVENT, SCHEDULE_STATE,
        HALT, LIFT, BACKGROUND, FOREGROUND, RESTORE
    }

    private static volatile Context app;

    /** A request from `source` for `intent` (`detail` names its argument, or ""), carried out by `apply`. */
    static void request(Context context, Source source, Intent intent, String detail, Runnable apply) {
        if (context != null && app == null) app = context.getApplicationContext();
        // A SETTING comes once per slider step: logged only when its press has a buffer to collapse.
        if (PlaybackLog.isOn() && (intent != Intent.SETTING || AudioOutput.wouldCollapse())) PlaybackLog.add("transport: " + source + " " + intent + (detail.isEmpty() ? "" : " " + detail) + " [" + state(source) + "]");
        // A song previewed gives way to what a control outside the app asks of regular playback, which that control shows.
        if (context != null && (source == Source.MEDIA || source == Source.WIDGET) && SongPreview.yieldsTo(intent)) SongPreview.endAudition(context, true);
        boolean connected = context == null || AudioConnection.get(context).isConnected();
        switch (decide(source, intent, connected, AudioOutput.isHalted())) {
            case LIFT_ONLY:
                // Play while disconnected (or after a lost focus) resumes the halted
                // output on the route available, and changes nothing else (AUDIO DEVICE).
                AudioConnection.get(context).resume(-1);
                return;
            case PRESS:
                AudioOutput.interact();
                apply.run();
                return;
            default:
                apply.run();
        }
    }

    /** What a request does before (or instead of) its own code. */
    enum Step { LIFT_ONLY, PRESS, APPLY }

    /**
     * THE RULES every request goes through, as a pure function of who asked,
     * what for, and the output's state (TransportRulesTest holds the table).
     *
     * THE HALT GATE (LIFT_ONLY): a play pressed outside the app (lock screen,
     * notification, car, widget) while the output is disconnected or has lost
     * focus only lifts the halt. The app's own transport tap makes the same
     * decision before it sends anything (mixTransport.ts's toggleMix, the orb
     * and the play button alike), so a play the page sends is already the
     * outcome of that rule and is carried out as sent.
     *
     * THE PRESS RULE (PRESS): what a listener asks for is heard now, not after
     * the seconds a deep background buffer holds, so every listener request
     * collapses the device buffer to the foreground's depth first
     * (AudioOutput.interact; nothing to do when it is shallow already).
     * Whoever asked: a song picked in the app after a return from the
     * background waited behind ~4 s of buffer while the same pick from the
     * lock screen did not, because only the media controls applied the rule.
     * A SETTING the listener edits (a soundscape setting, a soundstage, a
     * volume) is a press as well (Joe, 2026-12-16): one touched in the
     * seconds after a return was heard only once the draining background
     * buffer had played out, where docs/fades.md applies it with no delay.
     * Not for the timer being set (it changes nothing heard), the schedule,
     * the timer running out or the system (battery: nobody is waiting on
     * them), nor while the output is halted, which a lift resyncs anyway.
     */
    static Step decide(Source source, Intent intent, boolean connected, boolean halted) {
        boolean outside = source == Source.MEDIA || source == Source.WIDGET;
        if (intent == Intent.PLAY && outside && !connected) return Step.LIFT_ONLY;
        boolean listener = outside || source == Source.APP;
        if (listener && intent != Intent.TIMER && !halted) return Step.PRESS;
        return Step.APPLY;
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
