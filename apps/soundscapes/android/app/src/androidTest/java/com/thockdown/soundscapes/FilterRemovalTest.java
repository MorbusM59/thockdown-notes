package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Removing a filter never changes what plays (MusicRenderer.followPool),
 * through a real renderer, its sandbox and a real AudioTrack. The filter is
 * set while paused and leaves the song out, so the renderer lets that song go
 * and waits for the pool; a song started since ends the wait, and the filter
 * removed afterwards leaves it playing.
 */
@RunWith(AndroidJUnit4.class)
public class FilterRemovalTest {
    private volatile Integer heardId = null;
    private volatile String failure = null;
    private final CountDownLatch letGo = new CountDownLatch(1);

    @Test
    public void theSongPlayingStaysWhenTheFilterSetInAPauseIsRemoved() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        // Folder order, so the pool's own pick is always the first file.
        JSONObject catalog = new JSONObject()
            .put("songs", new JSONArray()
                .put(PacedRefillTest.entry(1, PacedRefillTest.song(context, "filter-a.wav", 220)).put("title", "First"))
                .put(PacedRefillTest.entry(2, PacedRefillTest.song(context, "filter-b.wav", 330)).put("title", "Second")))
            .put("sets", new JSONArray().put(new JSONObject().put("slot", 100).put("name", "Test").put("icon", JSONObject.NULL)))
            .put("folders", new JSONArray()).put("activeSetIds", new JSONArray().put(100))
            .put("playMode", "folder").put("filter", filter("", false));
        MusicRenderer[] holder = new MusicRenderer[1];
        OutputLane lane = AudioOutput.openLane(() -> { if (holder[0] != null) holder[0].wake(); });
        MusicRenderer renderer = holder[0] = new MusicRenderer(context, lane, catalog.toString(), "[]", listener(lane));
        lane.setEntrant(renderer::reEnter);
        try {
            AudioOutput.setBackground(false);
            lane.setVolume(1f, 0.01);
            renderer.setStage(new JSONObject().put("eqGainsDb", new JSONArray(new double[31]))
                .put("reverbAmount", 0.1).put("size", 0.3).put("foliage", 0).put("width", 1).toString());
            waitHeard(1);

            lane.pause();
            renderer.changeCatalog(change(filter("Second", true)));
            assertTrue("the paused song was not let go", letGo.await(10, TimeUnit.SECONDS));
            // Play, as MusicSession.play does from a pause.
            lane.enter(OutputLane.RESUME_SEC, null);
            renderer.resume();
            waitHeard(2);

            renderer.changeCatalog(change(filter("", false)));
            Thread.sleep(3000);
            assertEquals("removing the filter changed the song", Integer.valueOf(2), heardId);
            assertEquals(null, failure);
        } finally {
            renderer.close();
            lane.close();
        }
    }

    private static JSONObject filter(String query, boolean enabled) throws Exception {
        return new JSONObject().put("query", query).put("enabled", enabled);
    }

    /** A filter as the page sends it (musicLibrary.ts's CatalogChange). */
    private static String change(JSONObject filter) throws Exception {
        return new JSONObject().put("fields", new JSONObject().put("filter", filter))
            .put("without", new JSONArray()).put("songs", new JSONArray()).toString();
    }

    private void waitHeard(int songId) throws InterruptedException {
        long until = System.currentTimeMillis() + 20_000;
        while (System.currentTimeMillis() < until) {
            if (Integer.valueOf(songId).equals(heardId)) return;
            Thread.sleep(5);
        }
        throw new AssertionError("song " + songId + " was never heard, but " + heardId + "; failure " + failure);
    }

    private MusicRenderer.Listener listener(OutputLane lane) {
        return new MusicRenderer.Listener() {
            @Override public void onHeard(Integer songId, double seconds, long frame) { heardId = songId; }
            @Override public void onSpectrum(String batchesJson) { }
            @Override public void onRotation(String rotationJson) { }
            @Override public void onQueue(String queueJson) { }
            @Override public void onCatalogEdited(String catalogJson) { }
            @Override public void onFailure(String message, Integer unopenedSong) { failure = message; }
            @Override public void onPoolEmptied() {
                // As MusicSession does.
                lane.pauseAndEmpty();
                letGo.countDown();
            }
            @Override public void onRanOut(int songId) { }
            @Override public void onFileTags(int songId, JSONObject tags, android.graphics.Bitmap cover) { }
        };
    }
}
