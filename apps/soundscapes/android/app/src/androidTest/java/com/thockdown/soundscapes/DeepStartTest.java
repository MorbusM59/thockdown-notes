package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A START WITH THE APP IN THE BACKGROUND (AudioOutput.play): the output's
 * buffer is the deep one there, and a streaming AudioTrack sounds only once
 * its start threshold is queued, the whole buffer unless set. Renderers keep
 * only a lead ahead of the PLAYHEAD, so a lane fed less than the deep depth
 * ahead of a track that never moved waited for ever: a scheduled run reported
 * playing and stayed silent (Joe, 2026-12-07). Here a lane is fed one second
 * ahead of its playhead, less than the deep buffer, with the output in the
 * background, from silence (a fresh output) and after a pause (every lane
 * holding flushes the device): its playhead must move within two seconds.
 */
@RunWith(AndroidJUnit4.class)
public class DeepStartTest {
    private volatile boolean feeding = true;

    @Test
    public void aBackgroundStartFedLessThanTheDeepBufferIsHeard() throws Exception {
        int rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        AudioOutput.setBackground(true);
        OutputLane lane = AudioOutput.openLane(() -> { });
        lane.setVolume(1f, 0);
        lane.setEntrant(() -> { });
        Thread feeder = new Thread(() -> feed(lane, rate), "feeder");
        feeder.start();
        try {
            assertMoves(lane, rate, "from a fresh output");
            lane.pause();
            Thread.sleep(800);
            lane.enter(OutputLane.RESUME_SEC, null);
            assertMoves(lane, rate, "after a pause");
        } finally {
            feeding = false;
            feeder.join(2000);
            lane.close();
            AudioOutput.setBackground(false);
        }
    }

    private static void assertMoves(OutputLane lane, int rate, String when) throws InterruptedException {
        long before = lane.playheadFrame();
        Thread.sleep(2000);
        long moved = lane.playheadFrame() - before;
        assertTrue("the playhead stood still " + when + ": moved " + moved + " frames", moved > rate / 2);
    }

    /** Keep the lane one second ahead of its playhead, as a renderer's lead keeps it short of the deep buffer. */
    private void feed(OutputLane lane, int rate) {
        long end = 0;
        int block = rate / 10;
        short[] samples = new short[block * 2];
        try {
            while (feeding) {
                long playhead = lane.playheadFrame();
                if (end < playhead) end = playhead;
                if (end - playhead < rate) {
                    lane.write(end, samples);
                    end += block;
                } else {
                    Thread.sleep(20);
                }
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }
}
