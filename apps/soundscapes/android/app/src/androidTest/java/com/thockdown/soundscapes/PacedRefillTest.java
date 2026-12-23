package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * THE PACED REFILL (MusicRenderer's PACE_DUTY), through a real renderer, its
 * sandbox and a real AudioTrack. A song chosen while the visualizer reads the
 * music (the lane responsive) must be heard about as soon as one chosen with
 * nothing on screen, which refills flat out; the lane must never run dry
 * while the rest of the lead is filled at the paced rate; and with nothing on
 * screen the whole lead must still arrive in one burst. How fast the device
 * and the sandbox render is the platform's, which no reading of the code can
 * check. The figures are sent as status lines for the CI log.
 */
@RunWith(AndroidJUnit4.class)
public class PacedRefillTest {
    private static final int SOURCE_RATE = 44100;
    private static final int SONG_SEC = 60;
    /** How much later a paced change may be heard than a flat-out one: under a frame's worth of slack at the change's own scale. */
    private static final long LATENCY_SLACK_MS = 150;
    /** How long the lane is watched after a change is heard. */
    private static final long WATCH_MS = 6000;
    /** Below this the lane counts as run dry: one writer block. */
    private static final long DRY_FRAMES = 1024;

    private volatile Integer heardId = null;
    private volatile long heardAtNanos = 0;
    private final StringBuilder report = new StringBuilder();

    @Test
    public void pacedChangeIsHeardAsSoonAndNeverRunsDry() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        Uri first = song(context, "paced-a.wav", 220);
        Uri second = song(context, "paced-b.wav", 330);
        Uri third = song(context, "paced-c.wav", 440);
        JSONArray songs = new JSONArray()
            .put(entry(1, first)).put(entry(2, second)).put(entry(3, third));
        JSONObject catalog = new JSONObject()
            .put("songs", songs)
            .put("sets", new JSONArray().put(new JSONObject().put("slot", 100).put("name", "Test").put("icon", JSONObject.NULL)))
            .put("folders", new JSONArray())
            .put("activeSetIds", new JSONArray().put(100));

        MusicRenderer[] holder = new MusicRenderer[1];
        OutputLane lane = AudioOutput.openLane(() -> { if (holder[0] != null) holder[0].wake(); });
        MusicRenderer renderer = new MusicRenderer(context, lane, catalog.toString(), "{}", listener());
        holder[0] = renderer;
        try {
            AudioOutput.setBackground(false);
            lane.setVolume(1f, 0.01);
            JSONObject stage = new JSONObject()
                .put("eqGainsDb", new JSONArray(new double[31]))
                .put("reverbAmount", 0.3).put("size", 0.3).put("foliage", 0).put("width", 1);
            renderer.setStage(stage.toString());
            waitHeard(null, 20000);
            Thread.sleep(3000);

            // Both changes render the spectrum, so the only difference between
            // them is the pacing (the lane's responsive switch).
            renderer.setSpectrum(64);
            Thread.sleep(1000);
            // Nothing on screen reads the music: flat out, the lead in one burst.
            lane.setResponsive(false);
            // The pool's first pick may be any of the three: each change goes to a song not heard now.
            long[] burst = change(renderer, lane, other(heardId, -1), "burst");
            long burstMs = burst[0];
            int burstFrom = heardId;
            long burstFull = burst[1];

            // The visualizer reads it: paced past the floor.
            lane.setResponsive(true);
            Thread.sleep(1000);
            long pacedMs = change(renderer, lane, other(heardId, burstFrom), "paced")[0];

            Bundle status = new Bundle();
            status.putString("stream", "paced refill:" + report + "\n");
            InstrumentationRegistry.getInstrumentation().sendStatus(0, status);
            assertTrue("a paced change was heard " + pacedMs + " ms after the press, a flat-out one " + burstMs + " ms;" + report,
                pacedMs <= burstMs + LATENCY_SLACK_MS);
            assertTrue("with nothing on screen the lead did not arrive in one burst;" + report,
                burstFull >= 8L * lane.sampleRate);
        } finally {
            renderer.close();
            lane.close();
        }
    }

    /** A song of the three that is neither `heard` nor `also`. */
    private static int other(int heard, int also) {
        for (int id = 1; id <= 3; id += 1) if (id != heard && id != also) return id;
        throw new AssertionError("no song left");
    }

    /** Choose `songId`, return how long until it is heard and the most queued after, and watch the lane for WATCH_MS after, failing if it runs dry. */
    private long[] change(MusicRenderer renderer, OutputLane lane, int songId, String name) throws Exception {
        long pressed = System.nanoTime();
        renderer.choose(songId, true);
        waitHeard(songId, 10000);
        long latencyMs = (heardAtNanos - pressed) / 1_000_000;
        long least = Long.MAX_VALUE;
        long most = 0;
        long until = System.nanoTime() + WATCH_MS * 1_000_000L;
        StringBuilder fill = new StringBuilder();
        long nextMark = System.nanoTime();
        while (System.nanoTime() < until) {
            long queued = lane.queuedFrames();
            least = Math.min(least, queued);
            most = Math.max(most, queued);
            if (System.nanoTime() >= nextMark) {
                fill.append(' ').append(String.format(java.util.Locale.US, "%.1f", (double) queued / lane.sampleRate));
                nextMark += 1_000_000_000L;
            }
            Thread.sleep(10);
        }
        report.append(' ').append(name).append(": heard after ").append(latencyMs).append(" ms, least queued ")
            .append(least * 1000 / lane.sampleRate).append(" ms, queued s per second:").append(fill).append(';');
        assertTrue(name + ": the lane ran dry (" + least + " frames);" + report, least > DRY_FRAMES);
        return new long[] { latencyMs, most };
    }

    private void waitHeard(Integer songId, long timeoutMs) throws InterruptedException {
        long until = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < until) {
            Integer heard = heardId;
            if (heard != null && (songId == null || heard.equals(songId))) return;
            Thread.sleep(5);
        }
        throw new AssertionError("song " + songId + " was never heard;" + report);
    }

    private MusicRenderer.Listener listener() {
        return new MusicRenderer.Listener() {
            @Override public void onHeard(Integer songId, double seconds, long frame) {
                if (songId != null && !songId.equals(heardId)) heardAtNanos = System.nanoTime();
                heardId = songId;
            }
            @Override public void onSpectrum(String batchesJson) { }
            @Override public void onRotation(String rotationJson) { }
            @Override public void onQueue(String queueJson) { }
            @Override public void onCatalogEdited(String catalogJson) { }
            @Override public void onFailure(String message, Integer unopenedSong) { report.append(" failure: ").append(message).append(';'); }
            @Override public void onPoolEmptied() { }
            @Override public void onRanOut(int songId) { }
            @Override public void onFileTags(int songId, JSONObject tags, android.graphics.Bitmap cover) { }
        };
    }

    static JSONObject entry(int id, Uri uri) throws Exception {
        return new JSONObject().put("id", id).put("filePath", uri.toString()).put("setIds", new JSONArray().put(100))
            .put("likes", 0).put("title", "").put("artist", "").put("album", "").put("durationSec", SONG_SEC);
    }

    /** A SONG_SEC stereo 16-bit WAV of a sine at `hz`, in the app's files. */
    static Uri song(Context context, String name, double hz) throws Exception {
        File file = new File(context.getFilesDir(), name);
        int frames = SOURCE_RATE * SONG_SEC;
        int dataBytes = frames * 4;
        ByteBuffer header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        header.put("RIFF".getBytes()).putInt(36 + dataBytes).put("WAVE".getBytes())
            .put("fmt ".getBytes()).putInt(16).putShort((short) 1).putShort((short) 2)
            .putInt(SOURCE_RATE).putInt(SOURCE_RATE * 4).putShort((short) 4).putShort((short) 16)
            .put("data".getBytes()).putInt(dataBytes);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(header.array());
            ByteBuffer block = ByteBuffer.allocate(SOURCE_RATE * 4).order(ByteOrder.LITTLE_ENDIAN);
            for (int second = 0; second < SONG_SEC; second += 1) {
                block.clear();
                for (int n = 0; n < SOURCE_RATE; n += 1) {
                    short value = (short) (Math.sin(2 * Math.PI * hz * ((long) second * SOURCE_RATE + n) / SOURCE_RATE) * 8000);
                    block.putShort(value).putShort(value);
                }
                out.write(block.array());
            }
        }
        return Uri.fromFile(file);
    }
}
