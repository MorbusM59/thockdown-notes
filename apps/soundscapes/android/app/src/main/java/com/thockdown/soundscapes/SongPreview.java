package com.thockdown.soundscapes;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * A SONG PREVIEWED in the song sets (docs/soundkeeper-session.md, N2): one
 * song of the library, heard by itself from its start, whatever the pool and
 * the channels hold. It is an AUDITION that plays a song: the sessions are
 * held by the same calls as for a soundscape being edited and come back by
 * the same ones (`endAudition`), so returning from Songs and returning from
 * Soundscapes are one path.
 *
 * It has a renderer and a lane of its own in the app's one output, over a
 * library of that song alone with no set active. So nothing of the regular
 * music is touched (its song and place, its order, its history), and the song
 * runs out with nothing after it (MusicRenderer's onRanOut), which ends the
 * preview. In the app's own output it is heard under the audio focus the app
 * already holds: played by the web page, it took that focus FROM the app, and
 * the output stood halted, shown as disconnected, after every preview
 * (docs/failure-log.md, 2027-01-01). A device that goes away during it halts
 * everything, as at any other time.
 */
final class SongPreview {
    interface Listener {
        /** The preview `take` ended by itself: its song is over or could not be played, or a control outside the app took over. */
        void onOver(int take);
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Listener listener;
    /** Read by the output's writer and the main thread without the lock. */
    private static volatile MusicRenderer renderer;
    private static OutputLane lane;
    /** The tap being heard; 0 for none. */
    private static int take = 0;
    /** The song heard, for the tests. */
    private static Integer heardSong;

    private SongPreview() {
    }

    static synchronized void setListener(Listener next) {
        listener = next;
    }

    static synchronized void clearListener(Listener was) {
        if (listener == was) listener = null;
    }

    /** The song heard in the preview, or null. */
    static synchronized Integer heardSong() {
        return heardSong;
    }

    /** Hear `songId` for the tap `nextTake`, at `gain` through `stageJson`, in place of the one before. The sessions are already held. */
    static void play(Context context, int songId, int nextTake, float gain, String stageJson) {
        JSONObject song = MusicSession.get(context).song(songId);
        synchronized (SongPreview.class) {
            if (take == nextTake) {
                if (lane != null) lane.setVolume(gain, Fades.timeConstantFor(Fades.SHORT_SEC));
                return;
            }
            take = nextTake;
            if (song == null) {
                PlaybackLog.add("song preview: no song " + songId);
                over(context, nextTake);
                return;
            }
            if (renderer == null) open(context, songId, song, gain, stageJson);
            else {
                lane.setVolume(gain, Fades.timeConstantFor(Fades.SHORT_SEC));
                renderer.setCatalog(libraryOf(song));
                renderer.choose(songId, true);
            }
        }
        AudioConnection.get(context).lend();
    }

    private static void open(Context context, int songId, JSONObject song, float gain, String stageJson) {
        OutputLane opened = AudioOutput.openLane(() -> {
            MusicRenderer current = renderer;
            if (current != null) current.wake();
        });
        opened.setEntrant(() -> {
            MusicRenderer current = renderer;
            if (current != null) current.reEnter();
        });
        opened.refillInBursts(false);
        opened.setVolume(gain, 0);
        opened.fadeFrom(0f, 1f, Fades.INSTANT_SEC);
        lane = opened;
        MusicRenderer[] self = new MusicRenderer[1];
        renderer = self[0] = new MusicRenderer(context, opened, libraryOf(song), "[]", new MusicRenderer.Listener() {
            private void ended(String why) {
                synchronized (SongPreview.class) {
                    if (renderer != self[0]) return;
                    PlaybackLog.add("song preview: " + why);
                    over(context, take);
                }
            }

            @Override
            public void onHeard(Integer songId, double seconds, long frame) {
                synchronized (SongPreview.class) {
                    if (renderer == self[0]) heardSong = songId;
                }
            }

            @Override
            public void onRanOut(int songId) {
                ended("song " + songId + " is over");
            }

            @Override
            public void onFailure(String message, Integer unopenedSong) {
                synchronized (SongPreview.class) {
                    if (renderer != self[0]) return;
                    ended(message);
                    // Its renderer has stopped: another tap opens its own.
                    close();
                }
            }

            @Override
            public void onPoolEmptied() {
                ended("nothing to play");
            }

            @Override public void onSpectrum(String batchesJson) { }
            @Override public void onRotation(String rotationJson) { }
            @Override public void onQueue(String queueJson) { }
            @Override public void onCatalogEdited(String catalogJson) { }
            @Override public void onFileTags(int songId, JSONObject tags, android.graphics.Bitmap cover) { }
        });
        renderer.cueChosen(songId, true);
        renderer.setStage(stageJson);
    }

    /** A library (musicLibrary.ts's MusicCatalog) of `song` with no set active: it is played as chosen, and nothing follows it. */
    private static String libraryOf(JSONObject song) {
        try {
            return new JSONObject().put("songs", new JSONArray().put(song)).put("sets", new JSONArray())
                .put("folders", new JSONArray()).put("activeSetIds", new JSONArray()).toString();
        } catch (org.json.JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    /** The preview `ended` is over by itself: regular playback comes back, unless another tap came first. Posted: a renderer reports on its own thread, which the end closes. */
    private static void over(Context context, int ended) {
        MAIN.post(() -> {
            synchronized (SongPreview.class) {
                if (take != ended) return;
            }
            Transport.request(context, Transport.Source.SYSTEM, Transport.Intent.AUDITION, "end, song over", () -> endAudition(context, true));
        });
    }

    /** Whether a preview is heard that a control outside the app, asking for `intent`, ends first. */
    static synchronized boolean yieldsTo(Transport.Intent intent) {
        if (take == 0) return false;
        switch (intent) {
            case PLAY:
            case PAUSE:
            case STOP:
            case PICK_SONG:
            case STEP_SONG:
            case SEEK:
            case PICK_SOUNDSCAPE:
            case STEP_SOUNDSCAPE:
                return true;
            default:
                return false;
        }
    }

    /**
     * THE END OF EVERY AUDITION, whatever it played: what was heard before it
     * comes back. `tell`: the page did not ask for it, so it is told.
     */
    // Runs inside a Transport request (TransportContractTest).
    static void endAudition(Context context, boolean tell) {
        int ended;
        Listener told;
        synchronized (SongPreview.class) {
            ended = take;
            told = listener;
        }
        end(context);
        SoundscapeSession.get(context).endAudition();
        MusicSession.get(context).endAudition();
        DeviceVolume.endAudition(context);
        if (tell && ended != 0 && told != null) told.onOver(ended);
    }

    /** The preview falls silent over the instant fade-out and closes; the output it was lent goes back. */
    static void end(Context context) {
        synchronized (SongPreview.class) {
            if (take == 0) return;
            take = 0;
            heardSong = null;
            close();
        }
        AudioConnection.get(context).takeBack();
    }

    private static void close() {
        if (renderer == null) return;
        MusicRenderer closing = renderer;
        OutputLane leaving = lane;
        renderer = null;
        lane = null;
        leaving.fadeOutThen(Fades.INSTANT_SEC, () -> MusicSession.closeLater(closing, leaving));
    }
}
