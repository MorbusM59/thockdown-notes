package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A NEW PROCESS HAS THE LISTENER'S SONG BACK, paused where it was: a session
 * made afresh over a stored place (MusicPlace) reports it before a renderer
 * is open, with the warm renderer open, and after the app was left without
 * playing, which lets that renderer go.
 */
@RunWith(AndroidJUnit4.class)
public class MusicPlaceRestoreTest {
    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private MusicSession session = null;
    private volatile Integer song = null;
    private volatile double seconds = -1;

    @Before
    @After
    public void forget() {
        if (session != null) {
            // Left first: a session in front opens a renderer again after a stop.
            session.setForeground(false);
            session.stop();
        }
        MusicPlace.write(context, null);
    }

    @Test
    public void theStoredPlaceIsShownPausedAndKept() throws Exception {
        assertNull(MusicPlace.read(context));
        MusicPlace.write(context, new MusicPlace(2, 1.5));
        session = new MusicSession(context);
        session.setCatalog(new JSONObject()
            .put("songs", new JSONArray()
                .put(PacedRefillTest.entry(1, PacedRefillTest.song(context, "place-a.wav", 220)))
                .put(PacedRefillTest.entry(2, PacedRefillTest.song(context, "place-b.wav", 330))))
            .put("sets", new JSONArray().put(new JSONObject().put("slot", 100).put("name", "Test").put("icon", JSONObject.NULL)))
            .put("folders", new JSONArray()).put("activeSetIds", new JSONArray().put(100)).toString());
        session.setListener(new MusicSession.Listener() {
            @Override public void onHeard(Integer songId, double at, long frame, int sampleRate, boolean playing, boolean audible, long heardNanos) {
                song = songId;
                seconds = at;
            }
            @Override public void onSpectrum(String batchesJson) { }
            @Override public void onFailure(String message, Integer unopenedSong) { }
            @Override public void onStage(String id) { }
            @Override public void onCarSetting(String key, int value) { }
            @Override public void onCatalog(String catalogJson) { }
            @Override public void onSelection(String selectionJson) { }
            @Override public void onChannel(boolean on) { }
            @Override public void onRotation(String rotationJson) { }
        });
        assertShown("with no renderer");
        session.setStage(new JSONObject().put("eqGainsDb", new JSONArray(new double[31]))
            .put("reverbAmount", 0.3).put("size", 0.3).put("foliage", 0).put("width", 1).toString());
        session.setForeground(true);
        assertShown("as the warm renderer opens");
        Thread.sleep(3000);
        assertShown("with the warm renderer ready");
        session.setForeground(false);
        assertShown("after the app was left");
        session.setForeground(true);
        Thread.sleep(3000);
        assertShown("on the return");
        MusicPlace kept = MusicPlace.read(context);
        assertEquals(2, kept.songId);
        assertEquals(1.5, kept.seconds, 0.01);
    }

    private void assertShown(String when) {
        song = null;
        session.tell();
        assertEquals(when, Integer.valueOf(2), song);
        assertEquals(when, 1.5, seconds, 0.05);
        assertEquals(when, 1.5, session.heardPosition(), 0.05);
    }
}
