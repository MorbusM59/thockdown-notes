package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.os.Bundle;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A listening preset's songs and soundstage, recalled as one change
 * (MusicRenderer.recall) through a real renderer, its sandbox and a real
 * AudioTrack: the song changes when the new pool does not hold it, with and
 * without startHome after it, and stays when it does. How long each change
 * took to be heard is sent as a status line for the CI log.
 */
@RunWith(AndroidJUnit4.class)
public class PresetRecallTest {
    private volatile Integer heardId = null;
    private volatile String failure = null;

    @Test
    public void aRecallChangesTheSongOnlyWhenItsPoolDoes() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        JSONObject first = PacedRefillTest.entry(1, PacedRefillTest.song(context, "recall-a.wav", 220));
        JSONObject second = PacedRefillTest.entry(2, PacedRefillTest.song(context, "recall-b.wav", 330))
            .put("setIds", new JSONArray().put(200));
        JSONObject catalog = new JSONObject().put("songs", new JSONArray().put(first).put(second))
            .put("sets", new JSONArray().put(set(100)).put(set(200))).put("folders", new JSONArray())
            .put("activeSetIds", new JSONArray().put(100)).put("filter", new JSONObject().put("query", "").put("enabled", false));
        MusicRenderer[] holder = new MusicRenderer[1];
        OutputLane lane = AudioOutput.openLane(() -> { if (holder[0] != null) holder[0].wake(); });
        MusicRenderer renderer = holder[0] = new MusicRenderer(context, lane, catalog.toString(), "[]", listener());
        try {
            AudioOutput.setBackground(false);
            lane.setVolume(1f, 0.01);
            renderer.setStage(stage(0.1));
            waitHeard(1, 20000);
            Thread.sleep(2000);

            long asked = System.nanoTime();
            renderer.recall(selection(200), stage(0.4), true);
            waitHeard(2, 10000);
            long followedMs = (System.nanoTime() - asked) / 1_000_000;
            Thread.sleep(2000);

            asked = System.nanoTime();
            renderer.recall(selection(100), stage(0.2), false);
            renderer.startHome(true, () -> {});
            waitHeard(1, 10000);
            long startedMs = (System.nanoTime() - asked) / 1_000_000;
            Thread.sleep(2000);

            renderer.recall(null, stage(0.5), false);
            renderer.startHome(true, () -> {});
            Thread.sleep(3000);
            assertEquals("a preset with the same songs changed the song", Integer.valueOf(1), heardId);
            assertEquals(null, failure);
            Bundle status = new Bundle();
            status.putString("stream", "preset recall: heard after " + followedMs + " ms, with a start " + startedMs + " ms\n");
            InstrumentationRegistry.getInstrumentation().sendStatus(0, status);
        } finally {
            renderer.close();
            lane.close();
        }
    }

    private static JSONObject set(int id) throws Exception {
        return new JSONObject().put("slot", id).put("name", "Set " + id).put("icon", JSONObject.NULL);
    }

    private static String selection(int set) throws Exception {
        return new JSONObject().put("activeSetIds", new JSONArray().put(set))
            .put("filter", new JSONObject().put("query", "").put("enabled", false)).put("playMode", "mix").toString();
    }

    private static String stage(double reverb) throws Exception {
        return new JSONObject().put("eqGainsDb", new JSONArray(new double[31]))
            .put("reverbAmount", reverb).put("size", 0.3).put("foliage", 0).put("width", 1).toString();
    }

    private void waitHeard(int songId, long timeoutMs) throws InterruptedException {
        long until = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < until) {
            if (Integer.valueOf(songId).equals(heardId)) return;
            Thread.sleep(5);
        }
        throw new AssertionError("song " + songId + " was never heard, but " + heardId + "; failure " + failure);
    }

    private MusicRenderer.Listener listener() {
        return new MusicRenderer.Listener() {
            @Override public void onHeard(Integer songId, double seconds, long frame) { heardId = songId; }
            @Override public void onSpectrum(String batchesJson) { }
            @Override public void onRotation(String rotationJson) { }
            @Override public void onQueue(String queueJson) { }
            @Override public void onCatalogEdited(String catalogJson) { }
            @Override public void onFailure(String message, Integer unopenedSong) { failure = message; }
            @Override public void onPoolEmptied() { }
            @Override public void onRanOut(int songId) { }
            @Override public void onFileTags(int songId, JSONObject tags, android.graphics.Bitmap cover) { }
        };
    }
}
