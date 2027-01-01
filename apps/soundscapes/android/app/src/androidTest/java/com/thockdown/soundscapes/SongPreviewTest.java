package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * LEAVING A SONG PREVIEWED IN THE SONG SETS BRINGS REGULAR PLAYBACK BACK AS
 * IT WAS (docs/soundkeeper-session.md, N2): the same song at the same place,
 * playing or paused as before, the soundscape with it, and the output
 * connected, or still halted if it was. Through the app's own sessions, real
 * renderers, a real AudioTrack and the system's audio focus. The regular song
 * is the pool's last in folder order, so a pool started over shows.
 */
@RunWith(AndroidJUnit4.class)
public class SongPreviewTest {
    private static final int SONG = 3;
    private static final int PREVIEWED = 1;
    private static final int SHORT = 4;
    private static final int MISSING = 5;

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final MusicSession music = MusicSession.get(context);
    private final SoundscapeSession soundscape = SoundscapeSession.get(context);
    private final AudioConnection connection = AudioConnection.get(context);
    private final String stage = stage();
    private volatile int over = 0;
    private final SongPreview.Listener listener = take -> over = take;

    @Before
    public void playTheLastSong() throws Exception {
        PlaybackLog.setOn(context, true);
        PlaybackLog.clear();
        SoundscapeSchedule.save(context, new JSONObject("{\"enabled\":false,\"masterVolume\":1,\"events\":[],\"entries\":[]}"));
        // What a test run before this one left on disk: its timer, and the place of its song.
        soundscape.setTimer(0, 0);
        music.stop();
        connection.resume(-1);
        JSONObject unset = PacedRefillTest.entry(SHORT, shortSong());
        music.setCatalog(new JSONObject()
            .put("songs", new JSONArray()
                .put(PacedRefillTest.entry(PREVIEWED, PacedRefillTest.song(context, "preview-a.wav", 220)))
                .put(PacedRefillTest.entry(2, PacedRefillTest.song(context, "preview-b.wav", 330)))
                .put(PacedRefillTest.entry(SONG, PacedRefillTest.song(context, "preview-c.wav", 440)))
                // In no set that plays: a preview is not bound to the pool.
                .put(unset.put("setIds", new JSONArray().put(101)))
                .put(PacedRefillTest.entry(MISSING, Uri.parse("file:///nowhere/gone.wav")).put("setIds", new JSONArray().put(101))))
            .put("sets", new JSONArray().put(set(100)).put(set(101)))
            .put("folders", new JSONArray()).put("activeSetIds", new JSONArray().put(100))
            .put("playMode", "folder").toString());
        music.setStage(stage);
        music.setChannel(true);
        soundscape.setChannel(true, false);
        SongPreview.setListener(listener);
        music.choose(SONG, true);
        await("the song is heard", () -> music.isPlaying() && Integer.valueOf(SONG).equals(music.heardSong()) && music.heardPosition() > 2);
    }

    @After
    public void stop() {
        SongPreview.endAudition(context, false);
        SongPreview.clearListener(listener);
        connection.resume(-1);
        AudioOutput.setHalted(false);
        soundscape.setTimer(0, 0);
        soundscape.controlStop();
        music.stop();
        PlaybackLog.setOn(context, false);
    }

    @Test
    public void whatPlayedPlaysOnFromItsPlace() throws Exception {
        SoundscapeSession.Entry scene = soundscape.entries().get(1);
        soundscape.controlPlayFrom(scene.id);
        Thread.sleep(500);
        double before = music.heardPosition();
        long asked = System.nanoTime();
        preview(PREVIEWED, 1);
        Bundle status = new Bundle();
        status.putString("stream", "song preview: heard after " + ((System.nanoTime() - asked) / 1_000_000) + " ms\n");
        InstrumentationRegistry.getInstrumentation().sendStatus(0, status);
        assertTrue("regular playback lost its play state", music.isPlaying());
        assertEquals("the screen names another song", Integer.valueOf(SONG), music.heardSong());
        // Another tap takes its place.
        preview(2, 2);
        Thread.sleep(3000);
        assertTrue("the preview halted the output", connection.isConnected());
        leave();
        assertNull(SongPreview.heardSong());
        assertBack(before, true);
        assertEquals(SoundscapeSession.Regular.PLAYING, soundscape.state().regular);
        assertEquals(scene.id, soundscape.state().currentId);
        assertEquals("the page was told of an end it asked for", 0, over);
    }

    @Test
    public void whatWasPausedIsStillPaused() throws Exception {
        music.pause();
        Thread.sleep(500);
        double before = music.heardPosition();
        preview(PREVIEWED, 1);
        Thread.sleep(2000);
        leave();
        Thread.sleep(1000);
        assertFalse("paused music was started", music.isPlaying());
        assertEquals(Integer.valueOf(SONG), music.heardSong());
        assertEquals(before, music.heardPosition(), 0.1);
        music.start();
        assertBack(before, true);
    }

    @Test
    public void aSongThatEndsGivesTheMusicBackByItself() throws Exception {
        double before = music.heardPosition();
        preview(SHORT, 7);
        await("the preview ends with its song", () -> over == 7);
        assertBack(before, true);
    }

    @Test
    public void aSongThatCannotBeOpenedGivesTheMusicBack() throws Exception {
        double before = music.heardPosition();
        audition(MISSING, 3);
        await("the preview ends", () -> over == 3);
        assertBack(before, true);
    }

    @Test
    public void aDeviceGoneDuringThePreviewKeepsEverythingHalted() throws Exception {
        double before = music.heardPosition();
        preview(PREVIEWED, 1);
        disconnect();
        await("the output is disconnected", () -> !connection.isConnected() && AudioOutput.isHalted());
        leave();
        Thread.sleep(1500);
        assertFalse("the return lifted the halt", connection.isConnected());
        assertTrue(AudioOutput.isHalted());
        assertEquals(before, music.heardPosition(), 1);
        connection.resume(-1);
        assertBack(before, true);
    }

    @Test
    public void aPreviewWhileDisconnectedIsHeardAndRegularPlaybackStaysHalted() throws Exception {
        disconnect();
        await("the output is disconnected", () -> !connection.isConnected() && AudioOutput.isHalted());
        Thread.sleep(500);
        double before = music.heardPosition();
        preview(PREVIEWED, 1);
        assertTrue(connection.isConnected());
        leave();
        await("the output is halted again", () -> !connection.isConnected() && AudioOutput.isHalted());
        Thread.sleep(1000);
        assertEquals("regular playback ran on", before, music.heardPosition(), 0.5);
        connection.resume(-1);
        assertBack(before, true);
    }

    @Test
    public void theTimerEndingDuringThePreviewLeavesTheMusicPaused() throws Exception {
        soundscape.setTimer(6, 1);
        double before = music.heardPosition();
        preview(PREVIEWED, 1);
        await("the timer ends", () -> !music.isPlaying());
        assertEquals("the preview ended with the timer", Integer.valueOf(PREVIEWED), SongPreview.heardSong());
        soundscape.setTimer(0, 0);
        leave();
        Thread.sleep(1000);
        assertFalse("the timer's pause was undone", music.isPlaying());
        assertEquals(Integer.valueOf(SONG), music.heardSong());
        music.start();
        assertBack(before, true);
    }

    @Test
    public void aPauseFromOutsideEndsThePreviewAndPausesTheMusic() throws Exception {
        double before = music.heardPosition();
        preview(PREVIEWED, 4);
        Transport.request(context, Transport.Source.MEDIA, Transport.Intent.PAUSE, "test", () -> SoundscapePlaybackService.pauseAll(context, true));
        assertNull(SongPreview.heardSong());
        assertEquals("the page was not told", 4, over);
        Thread.sleep(1000);
        assertFalse(music.isPlaying());
        music.start();
        assertBack(before, true);
    }

    /** As BackgroundAudioPlugin.audition does for a song the page sends. */
    private void audition(int songId, int take) {
        Transport.request(context, Transport.Source.APP, Transport.Intent.AUDITION, "songs", () -> {
            soundscape.audition(null, 1);
            music.audition(null, 0.8f, stage);
            DeviceVolume.audition(context, "songs", -1);
            SongPreview.play(context, songId, take, 0.8f, stage);
        });
    }

    private void preview(int songId, int take) throws Exception {
        audition(songId, take);
        await("the preview is heard", () -> Integer.valueOf(songId).equals(SongPreview.heardSong()) && AudioOutput.isHeard());
    }

    private void leave() {
        Transport.request(context, Transport.Source.APP, Transport.Intent.AUDITION, "end", () -> SongPreview.endAudition(context, false));
    }

    /** The regular song is heard again, on from `before` and not from elsewhere. */
    private void assertBack(double before, boolean playing) throws Exception {
        await("the song plays on", () -> music.isPlaying() == playing && Integer.valueOf(SONG).equals(music.heardSong())
            && music.heardPosition() > before + 0.5 && AudioOutput.isHeard());
        assertTrue("it came back elsewhere: " + before + " to " + music.heardPosition(), music.heardPosition() < before + 5);
        assertTrue("the output shows as disconnected", connection.isConnected());
    }

    /** The system's warning that the headphones are gone, as AudioConnection receives it: a protected broadcast no test may send. */
    private void disconnect() throws Exception {
        java.lang.reflect.Method method = AudioConnection.class.getDeclaredMethod("disconnected");
        method.setAccessible(true);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            try {
                method.invoke(connection);
            } catch (ReflectiveOperationException broken) {
                throw new AssertionError(broken);
            }
        });
    }

    private static JSONObject set(int slot) throws Exception {
        return new JSONObject().put("slot", slot).put("name", "Test " + slot).put("icon", JSONObject.NULL);
    }

    private static String stage() {
        try {
            return new JSONObject().put("eqGainsDb", new JSONArray(new double[31]))
                .put("reverbAmount", 0).put("size", 0.3).put("foliage", 0).put("width", 1).toString();
        } catch (org.json.JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    /** Three seconds of a tone. */
    private Uri shortSong() throws Exception {
        int rate = 44100;
        int bytes = rate * 3 * 4;
        java.nio.ByteBuffer wav = java.nio.ByteBuffer.allocate(44 + bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        wav.put("RIFF".getBytes()).putInt(36 + bytes).put("WAVE".getBytes()).put("fmt ".getBytes()).putInt(16)
            .putShort((short) 1).putShort((short) 2).putInt(rate).putInt(rate * 4).putShort((short) 4).putShort((short) 16)
            .put("data".getBytes()).putInt(bytes);
        for (int n = 0; n < rate * 3; n += 1) {
            short value = (short) (Math.sin(2 * Math.PI * 550 * n / rate) * 8000);
            wav.putShort(value).putShort(value);
        }
        java.io.File file = new java.io.File(context.getFilesDir(), "preview-short.wav");
        try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
            out.write(wav.array());
        }
        return Uri.fromFile(file);
    }

    /** Fails naming what it waited for, with the playback log of how it got there. */
    private void await(String what, BooleanSupplier reached) throws InterruptedException {
        long until = System.currentTimeMillis() + 30_000;
        while (!reached.getAsBoolean() && System.currentTimeMillis() < until) Thread.sleep(50);
        if (reached.getAsBoolean()) return;
        throw new AssertionError("not within 30 s: " + what + "; heard song " + music.heardSong() + " at " + music.heardPosition()
            + ", playing " + music.isPlaying() + ", connected " + connection.isConnected() + ", heard " + AudioOutput.isHeard() + "; "
            + music.diagnostics() + "\n" + PlaybackLog.text());
    }
}
