package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A HALT (AudioConnection's disconnected state) freezes the reported frame
 * through a REAL AudioTrack, tells the halt listeners once the flush has
 * rewound the lanes, and on its end plays on from the frozen frame, telling
 * them again. MusicSession reports at both moments (`audible` false, then
 * true), which is what stops the page's clock; a frame that went on moving
 * while halted, or a resume from anywhere but the frozen frame, would put
 * the visuals off the sound. What the device still held when the halt came,
 * and whether its head stops on pause, are the platform's and no reading of
 * our code can check them.
 */
@RunWith(AndroidJUnit4.class)
public class OutputHaltTest {
    /** How far the frozen frame may move while halted, once settled: none, beyond a writer block. */
    private static final long FROZEN_SLACK_FRAMES = 1024;
    /**
     * How long after the announcement the frame is first read. AudioTrack's
     * pause takes effect after the device has played what its mixer already
     * held, and the head reports those frames as they go (the emulator moved
     * 1,088 frames, about 23 ms, after the flush): the platform's, and below
     * the 30 ms MusicReportClockTest allows.
     */
    private static final long SETTLE_MILLIS = 300;

    private volatile boolean feeding = true;

    @Test
    public void haltFreezesTheReportedFrameAndResumesFromIt() throws Exception {
        int rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        Semaphore told = new Semaphore(0);
        AudioOutput.addHaltListener(told::release);
        OutputLane lane = AudioOutput.openLane(() -> { });
        Thread feeder = new Thread(() -> feed(lane, rate), "feeder");
        feeder.start();
        try {
            AudioOutput.setBackground(false);
            Thread.sleep(1500);

            AudioOutput.setHalted(true);
            assertTrue("the halt was never announced", told.tryAcquire(2, TimeUnit.SECONDS));
            assertTrue(AudioOutput.isHalted());
            assertFalse(AudioOutput.isHeard());
            Thread.sleep(SETTLE_MILLIS);
            long frozen = MusicRenderer.reportedFrame(lane);
            Thread.sleep(2000);
            long held = MusicRenderer.reportedFrame(lane);
            assertTrue("the frame moved while halted: " + frozen + " to " + held, Math.abs(held - frozen) <= FROZEN_SLACK_FRAMES);

            AudioOutput.setHalted(false);
            assertTrue("the resume was never announced", told.tryAcquire(2, TimeUnit.SECONDS));
            assertFalse(AudioOutput.isHalted());
            Thread.sleep(1000);
            long after = MusicRenderer.reportedFrame(lane);
            // About a second on from the frozen frame, not the two halted seconds on top.
            assertEquals("resumed from elsewhere than the frozen frame", 1.0, (double) (after - frozen) / rate, 0.4);
        } finally {
            feeding = false;
            feeder.join(2000);
            AudioOutput.setHalted(false);
            lane.close();
        }
    }

    /** Keep the lane eight seconds of a quiet tone ahead of its playhead, as the renderer keeps it ahead. */
    private void feed(OutputLane lane, int rate) {
        long end = 0;
        int block = rate / 10;
        try {
            while (feeding) {
                if (end - lane.playheadFrame() < 8L * rate) {
                    short[] samples = new short[block * 2];
                    for (int index = 0; index < block; index += 1) {
                        short value = (short) (Math.sin(2 * Math.PI * 220 * (end + index) / rate) * 2000);
                        samples[index * 2] = value;
                        samples[(index * 2) + 1] = value;
                    }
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
