package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.net.Uri;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A song that cannot be opened (its file is gone) is never replaced by
 * another when the listener PICKED it: the renderer stops and names it, and
 * no other song is heard. The next song in turn is passed over instead. Both
 * on a renderer's first song and over one that plays.
 */
@RunWith(AndroidJUnit4.class)
public class PickedSongTest {
    private static final int GONE = 2;

    private final List<Integer> heard = new CopyOnWriteArrayList<>();
    private final CountDownLatch stopped = new CountDownLatch(1);
    private volatile Integer unopened = null;
    private volatile String failure = null;

    @Test
    public void aPickThatCannotOpenStopsOverThePlayingSong() throws Exception {
        play(renderer -> { }, renderer -> {
            waitHeard();
            int playing = heard.get(0);
            renderer.choose(GONE, true);
            assertStopped();
            for (int song : heard) assertEquals("only the song already playing was heard", playing, song);
        });
    }

    @Test
    public void aPickThatCannotOpenStopsAFreshStart() throws Exception {
        play(renderer -> renderer.cueChosen(GONE, true), renderer -> {
            assertStopped();
            assertTrue("nothing was heard: " + heard, heard.isEmpty());
        });
    }

    @Test
    public void theNextInTurnIsPassedOver() throws Exception {
        play(renderer -> renderer.cueChosen(GONE, false), renderer -> {
            waitHeard();
            assertTrue("another song plays: " + heard, heard.get(0) != GONE);
            assertNull("the music did not stop: " + failure, failure);
        });
    }

    private void assertStopped() throws InterruptedException {
        assertTrue("the renderer never stopped; heard " + heard, stopped.await(20, TimeUnit.SECONDS));
        assertEquals("the song named (" + failure + ")", Integer.valueOf(GONE), unopened);
    }

    private void waitHeard() throws InterruptedException {
        long until = System.currentTimeMillis() + 20_000;
        while (heard.isEmpty() && System.currentTimeMillis() < until) Thread.sleep(10);
        assertTrue("no song was heard: " + failure, !heard.isEmpty());
    }

    private interface Step {
        void run(MusicRenderer renderer) throws Exception;
    }

    /** A renderer over three songs, the second one's file gone: `cue` before its first stage, `then` after. */
    private void play(Step cue, Step then) throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Uri gone = Uri.fromFile(new File(context.getFilesDir(), "picked-gone.wav"));
        JSONObject catalog = new JSONObject()
            .put("songs", new JSONArray()
                .put(PacedRefillTest.entry(1, PacedRefillTest.song(context, "picked-a.wav", 220)))
                .put(PacedRefillTest.entry(GONE, gone))
                .put(PacedRefillTest.entry(3, PacedRefillTest.song(context, "picked-c.wav", 440))))
            .put("sets", new JSONArray().put(new JSONObject().put("slot", 100).put("name", "Test").put("icon", JSONObject.NULL)))
            .put("folders", new JSONArray())
            .put("activeSetIds", new JSONArray().put(100));
        MusicRenderer[] holder = new MusicRenderer[1];
        OutputLane lane = AudioOutput.openLane(() -> { if (holder[0] != null) holder[0].wake(); });
        MusicRenderer renderer = new MusicRenderer(context, lane, catalog.toString(), "[]", listener());
        holder[0] = renderer;
        try {
            AudioOutput.setBackground(false);
            lane.setVolume(1f, 0.01);
            cue.run(renderer);
            renderer.setStage(new JSONObject()
                .put("eqGainsDb", new JSONArray(new double[31]))
                .put("reverbAmount", 0.3).put("size", 0.3).put("foliage", 0).put("width", 1).toString());
            then.run(renderer);
        } finally {
            renderer.close();
            lane.close();
        }
    }

    private MusicRenderer.Listener listener() {
        return new MusicRenderer.Listener() {
            @Override public void onHeard(Integer songId, double seconds, long frame) { if (songId != null) heard.add(songId); }
            @Override public void onSpectrum(String batchesJson) { }
            @Override public void onRotation(String rotationJson) { }
            @Override public void onQueue(String queueJson) { }
            @Override public void onCatalogEdited(String catalogJson) { }
            @Override public void onFailure(String message, Integer unopenedSong) {
                failure = message;
                unopened = unopenedSong;
                stopped.countDown();
            }
            @Override public void onPoolEmptied() { }
            @Override public void onRanOut(int songId) { }
            @Override public void onFileTags(int songId, JSONObject tags, android.graphics.Bitmap cover) { }
        };
    }
}
