package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Calendar;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * THE TIMER'S END IS THE LISTENER'S PAUSE (docs/soundkeeper-session.md, T3):
 * the song and the place in it stay, on screen and on disk, and the next play
 * carries on from there; with a scheduled run in force the run is heard
 * instead, the schedule stays on and the listener's song is still kept.
 * Through the app's own sessions, a real renderer and a real AudioTrack. The
 * song is the pool's last in folder order, so a pool started over shows.
 */
@RunWith(AndroidJUnit4.class)
public class TimerEndTest {
    private static final int SONG = 3;
    private static final int TIMER_SEC = 8;

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final MusicSession music = MusicSession.get(context);
    private final SoundscapeSession soundscape = SoundscapeSession.get(context);

    @Before
    public void playTheLastSong() throws Exception {
        noSchedule();
        music.setCatalog(new JSONObject()
            .put("songs", new JSONArray()
                .put(PacedRefillTest.entry(1, PacedRefillTest.song(context, "timer-a.wav", 220)))
                .put(PacedRefillTest.entry(2, PacedRefillTest.song(context, "timer-b.wav", 330)))
                .put(PacedRefillTest.entry(SONG, PacedRefillTest.song(context, "timer-c.wav", 440))))
            .put("sets", new JSONArray().put(new JSONObject().put("slot", 100).put("name", "Test").put("icon", JSONObject.NULL)))
            .put("folders", new JSONArray()).put("activeSetIds", new JSONArray().put(100))
            .put("playMode", "folder").toString());
        music.setStage(new JSONObject().put("eqGainsDb", new JSONArray(new double[31]))
            .put("reverbAmount", 0.1).put("size", 0.3).put("foliage", 0).put("width", 1).toString());
        music.setChannel(true);
        soundscape.setChannel(true, false);
        music.choose(SONG, true);
        await("the song is heard", () -> music.isPlaying() && Integer.valueOf(SONG).equals(music.heardSong()) && music.heardPosition() > 0.5);
    }

    @After
    public void stop() throws Exception {
        soundscape.setTimer(0, 0);
        noSchedule();
        soundscape.controlStop();
        music.stop();
    }

    @Test
    public void musicAloneIsPausedWhereItWasAndPlaysOn() throws Exception {
        soundscape.setTimer(TIMER_SEC, 1);
        double ended = awaitPausedOnTheSong();
        music.start();
        await("play carries on", () -> music.isPlaying() && music.heardPosition() > ended + 0.5);
        assertEquals("play took another song", Integer.valueOf(SONG), music.heardSong());
        assertTrue("play did not carry on where the timer ended", music.heardPosition() < ended + 5);
        assertTrue("the next play has its own countdown", soundscape.state().endsAtMs > 0);
    }

    @Test
    public void theSoundscapeIsPausedWithTheMusic() throws Exception {
        SoundscapeSession.Entry scene = soundscape.entries().get(1);
        soundscape.controlPlayFrom(scene.id);
        soundscape.setTimer(TIMER_SEC, 1);
        awaitPausedOnTheSong();
        await("the soundscape is paused", () -> soundscape.state().regular == SoundscapeSession.Regular.PAUSED);
        assertEquals(scene.id, soundscape.state().currentId);
        assertEquals("a countdown ran on", -1, soundscape.state().endsAtMs);
        soundscape.controlPlay();
        assertEquals(SoundscapeSession.Regular.PLAYING, soundscape.state().regular);
        assertEquals(scene.id, soundscape.state().currentId);
    }

    @Test
    public void aRunInForceTakesOverAndTheSongIsKept() throws Exception {
        SoundscapeSession.Entry own = soundscape.entries().get(1);
        SoundscapeSession.Entry scheduled = soundscape.entries().get(2);
        soundscape.controlPlayFrom(own.id);
        int began = Math.floorMod(SoundscapeSchedule.minuteOfWeek(Calendar.getInstance()) - 30, SoundscapeSchedule.MINUTES_PER_WEEK);
        SoundscapeSchedule.save(context, new JSONObject().put("enabled", true).put("masterVolume", 1)
            .put("events", new JSONArray().put(new JSONObject().put("minute", began).put("kind", "start")
                .put("presetId", scheduled.id).put("fadeSec", 0)))
            .put("entries", new JSONArray().put(new JSONObject().put("id", scheduled.id).put("name", scheduled.name)
                .put("configuration", scheduled.configuration))));
        assertTrue("the run is not in force", SoundscapeSchedule.load(context).runInForce());
        soundscape.setTimer(TIMER_SEC, 1);
        awaitPausedOnTheSong();
        await("the run is heard", () -> soundscape.source() == SoundscapeSession.Source.SCHEDULE);
        assertEquals(scheduled.id, soundscape.state().currentId);
        assertTrue("the timer's end switched the schedule off", soundscape.state().scheduleEnabled);
    }

    /** Waits for the timer's end and returns where the song stands then. */
    private double awaitPausedOnTheSong() throws Exception {
        await("the music ends with the timer", () -> !music.isPlaying());
        // Whatever a pool started over would do has happened by then.
        Thread.sleep(2000);
        assertFalse(music.isPlaying());
        assertEquals("the song was not kept", Integer.valueOf(SONG), music.heardSong());
        double at = music.heardPosition();
        assertTrue("the place was not kept: " + at, at > TIMER_SEC / 2.0);
        MusicPlace kept = MusicPlace.read(context);
        assertNotNull("no place on disk", kept);
        assertEquals(SONG, kept.songId);
        assertEquals(at, kept.seconds, 0.5);
        return at;
    }

    private void noSchedule() throws Exception {
        SoundscapeSchedule.save(context, new JSONObject("{\"enabled\":false,\"masterVolume\":1,\"events\":[],\"entries\":[]}"));
    }

    private static void await(String what, BooleanSupplier reached) throws InterruptedException {
        long until = System.currentTimeMillis() + 30_000;
        while (!reached.getAsBoolean() && System.currentTimeMillis() < until) Thread.sleep(50);
        assertTrue("not within 30 s: " + what, reached.getAsBoolean());
    }
}
