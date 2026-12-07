package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * ENTER FROM SILENCE (OutputLane.enter): nothing queued before a silence is
 * heard after it. A lane is fed a LOUD tone well ahead of its playhead, as a
 * renderer keeps it; it falls silent (a pause, or a halt); its renderer, on
 * being asked to enter, writes a QUIET tone from the playhead. From then on
 * the lane may never mix anything near the loud tone's level: a replay of the
 * old queue (what a resume and a lifted halt did before) is the loud tone.
 * Through a REAL AudioTrack and the real writer, so the device-buffer flush
 * on silence and the halt's rewind are the platform's, as on a phone; what
 * the device itself still played out of its mixer is not what the lane
 * mixes and is not seen here.
 */
@RunWith(AndroidJUnit4.class)
public class CleanEntryTest {
    private static final short LOUD = 16000;
    private static final short QUIET = 1000;

    private volatile boolean feeding = true;
    private volatile short level = LOUD;
    private volatile long from = -1;

    @Test
    public void aResumeNeverReplaysWhatWasQueuedBeforeThePause() throws Exception {
        check(false);
    }

    @Test
    public void aLiftedHaltNeverReplaysWhatWasQueuedBeforeIt() throws Exception {
        check(true);
    }

    private void check(boolean halt) throws Exception {
        int rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        OutputLane lane = AudioOutput.openLane(() -> { });
        lane.setVolume(1f, 0);
        // The renderer: asked to enter, it renders the quiet tone from the playhead on and arms the entry.
        lane.setEntrant(() -> {
            level = QUIET;
            from = lane.playheadFrame();
        });
        Thread feeder = new Thread(() -> feed(lane, rate), "feeder");
        feeder.start();
        try {
            AudioOutput.setBackground(false);
            Thread.sleep(1500);
            float loud = lane.takePeak();
            assertTrue("the loud tone was never mixed: " + loud, loud > 0.2f);

            if (halt) {
                AudioOutput.setHalted(true);
                Thread.sleep(800);
                lane.takePeak();
                AudioOutput.setHalted(false);
            } else {
                lane.pause();
                Thread.sleep(800);
                lane.takePeak();
                lane.enter(OutputLane.RESUME_SEC, null);
            }
            Thread.sleep(1500);
            float after = lane.takePeak();
            assertTrue("the old queue was heard after the silence: peak " + after + " against " + loud, after < 0.25f * loud);
            assertTrue("nothing was heard after the silence: peak " + after, after > 0.01f * loud);
        } finally {
            feeding = false;
            feeder.join(2000);
            AudioOutput.setHalted(false);
            lane.close();
        }
    }

    /** Keep the lane eight seconds ahead of its playhead, at the current level; an entry rewrites from its frame and arms. */
    private void feed(OutputLane lane, int rate) {
        long end = 0;
        int block = rate / 10;
        try {
            while (feeding) {
                long entry = from;
                if (entry >= 0) {
                    from = -1;
                    end = entry;
                    lane.armEntry();
                    write(lane, end, block, rate);
                    end += block;
                    continue;
                }
                if (end - lane.playheadFrame() < 8L * rate) {
                    write(lane, end, block, rate);
                    end += block;
                } else {
                    Thread.sleep(20);
                }
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private void write(OutputLane lane, long start, int block, int rate) {
        short[] samples = new short[block * 2];
        for (int index = 0; index < block; index += 1) {
            short value = (short) (Math.sin(2 * Math.PI * 220 * (start + index) / rate) * level);
            samples[index * 2] = value;
            samples[(index * 2) + 1] = value;
        }
        lane.write(start, samples);
    }
}
