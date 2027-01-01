package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * UNHEARD (OutputLane): a soundscape at volume 0 is not rendered. Its lane
 * holds its playhead, so it asks for no audio; turned up it carries on from
 * the frame it stopped at, with nothing queued before the silence heard
 * again. Through a real AudioTrack and the real writer, beside a second lane
 * that plays on as the music does.
 */
@RunWith(AndroidJUnit4.class)
public class UnheardLaneTest {
    private static final short LOUD = 16000;
    private static final short QUIET = 1000;

    private final AtomicInteger asked = new AtomicInteger();
    private volatile boolean feeding = true;
    private volatile long from = -1;
    private volatile short level = LOUD;
    private int rate;
    private OutputLane music;
    private OutputLane lane;
    private Thread feeder;

    @Before
    public void play() throws Exception {
        rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        AudioOutput.setBackground(false);
        music = AudioOutput.openLane(() -> { });
        music.setVolume(0f, 0);
        write(music, 0, rate);
        lane = AudioOutput.openLane(() -> { });
        lane.holdWhileUnheard();
        lane.setVolume(1f, 0);
        // The renderer: asked to enter, it renders again from the playhead, quietly, so the old queue would be told from it.
        lane.setEntrant(() -> {
            asked.incrementAndGet();
            level = QUIET;
            from = lane.playheadFrame();
        });
        feeder = new Thread(this::feed, "feeder");
        feeder.start();
        Thread.sleep(1500);
        assertTrue("the lane never played", lane.takePeak() > 0.2f);
    }

    @After
    public void close() throws Exception {
        feeding = false;
        feeder.join(2000);
        lane.close();
        music.close();
    }

    @Test
    public void switchedOutItHoldsAndSwitchedInItCarriesOnFromThere() throws Exception {
        lane.muteChannel();
        Thread.sleep(500);
        lane.takePeak();
        long held = lane.playheadFrame();
        long beside = music.playheadFrame();
        Thread.sleep(1000);
        assertEquals("a lane nobody hears went on", held, lane.playheadFrame());
        assertTrue("the music did not play on", music.playheadFrame() > beside + (rate / 2));
        assertFalse("switched out is not paused", lane.isPaused());
        assertEquals("rendered again before it was turned up", 0, asked.get());

        lane.setVolume(1f, 0.05);
        // The page's volume follows the switch; it asks for nothing more.
        lane.setVolume(0.9f, 0.05);
        Thread.sleep(1000);
        float after = lane.takePeak();
        assertEquals("asked for once", 1, asked.get());
        assertTrue("nothing was heard after it was turned up: " + after, after > 0.005f);
        assertTrue("what was queued before was heard: " + after, after < 0.2f);
        long moved = lane.playheadFrame() - held;
        assertTrue("it did not carry on from where it stopped: " + moved, moved > rate / 4 && moved < 2 * rate);
    }

    @Test
    public void aSliderAtTheBottomHoldsToo() throws Exception {
        lane.setVolume(0f, 0.02);
        Thread.sleep(700);
        long held = lane.playheadFrame();
        Thread.sleep(500);
        assertEquals(held, lane.playheadFrame());
    }

    @Test
    public void aTransitionWaitingForSilenceIsStillMade() throws Exception {
        CountDownLatch made = new CountDownLatch(1);
        lane.fadeOutThen(0.3, made::countDown);
        lane.muteChannel();
        assertTrue("the transition was lost in the hold", made.await(2, TimeUnit.SECONDS));
    }

    @Test
    public void anotherSoundscapeStartedOnAHeldLaneDoesNotAskForTheOldOne() throws Exception {
        lane.muteChannel();
        Thread.sleep(500);
        CountDownLatch changed = new CountDownLatch(1);
        lane.enter(1f, 0.05, () -> {
            level = QUIET;
            from = lane.playheadFrame();
            changed.countDown();
        });
        lane.setVolume(1f, 0.05);
        assertTrue(changed.await(1, TimeUnit.SECONDS));
        lane.takePeak();
        Thread.sleep(800);
        float after = lane.takePeak();
        assertEquals("the old soundscape was asked for", 0, asked.get());
        assertTrue("the new soundscape was not heard: " + after, after > 0.005f);
    }

    /** Keep the lane eight seconds ahead of its playhead; an entry writes from its frame and arms, as the renderer does. */
    private void feed() {
        long end = 0;
        int block = rate / 10;
        try {
            while (feeding) {
                long entry = from;
                if (entry >= 0) {
                    from = -1;
                    end = entry;
                    lane.armReEntry();
                } else if (end - lane.playheadFrame() >= 8L * rate) {
                    Thread.sleep(20);
                    continue;
                }
                write(lane, end, block);
                end += block;
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private void write(OutputLane to, long start, int frames) {
        short[] samples = new short[frames * 2];
        for (int index = 0; index < frames; index += 1) {
            short value = (short) (Math.sin(2 * Math.PI * 220 * (start + index) / rate) * level);
            samples[index * 2] = value;
            samples[(index * 2) + 1] = value;
        }
        to.write(start, samples);
    }
}
