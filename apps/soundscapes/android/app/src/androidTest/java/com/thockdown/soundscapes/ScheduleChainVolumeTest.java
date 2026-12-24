package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.media.AudioManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Calendar;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * THE PHONE'S VOLUME OVER A CHAIN of three entries (docs/fades.md, "Phone
 * volume"), on a real AudioManager: the first entry sets it exactly; the
 * second, wanting it louder, raises it -- decided before the crossfade
 * (DeviceVolume.prepare), so the first entry's gain is trimmed by exactly the
 * difference -- and the third, wanting it quieter, leaves it where it is and
 * plays trimmed instead. Nothing is ever trimmed above 1. The run's end puts
 * back the volume from before it.
 */
@RunWith(AndroidJUnit4.class)
public class ScheduleChainVolumeTest {
    private static final float A = 0.4f;
    private static final float B = 0.8f;
    private static final float C = 0.6f;

    @Test
    public void thePhoneOnlyStepsUpAlongTheChain() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        AudioManager audio = context.getSystemService(AudioManager.class);
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int before = Math.round(0.2f * max);
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, before, 0);
        DeviceVolume.restore(context);

        int now = SoundscapeSchedule.minuteOfWeek(Calendar.getInstance());
        // Entry A under way, first held back by the listener's own music: the phone stays at their volume.
        store(context, now, "[" + event(now - 30, "start", "a", A) + "]");
        DeviceVolume.followSchedule(context, false);
        Thread.sleep(300);
        assertEquals("a run that is not heard moves nothing", before, audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        DeviceVolume.followSchedule(context, true);
        awaitPhone(audio, index(A, max), "the first entry sets the phone exactly");
        assertEquals(1f, DeviceVolume.trim(context, A), 1e-4f);

        // A to B, louder: raised at the crossfade's start, A trimmed by the step.
        store(context, now, "[" + event(now - 30, "start", "a", A) + "," + event(now - 1, "switch", "b", B) + "]");
        DeviceVolume.prepare(context, true);
        float trimA = DeviceVolume.trim(context, A);
        assertTrue("the outgoing entry is turned down by the phone's step, not " + trimA, trimA < 0.99f);
        assertEquals(1f, DeviceVolume.trim(context, B), 1e-4f);
        DeviceVolume.followSchedule(context, true);
        awaitPhone(audio, index(B, max), "the louder entry raises the phone");

        // B to C, quieter: the phone stays, C is trimmed instead.
        store(context, now, "[" + event(now - 30, "start", "a", A) + "," + event(now - 2, "switch", "b", B) + ","
            + event(now - 1, "switch", "c", C) + "]");
        DeviceVolume.prepare(context, true);
        DeviceVolume.followSchedule(context, true);
        Thread.sleep(1000);
        assertEquals("a quieter entry never lowers the phone", index(B, max), audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        float trimC = DeviceVolume.trim(context, C);
        assertTrue("the quieter entry plays trimmed, not " + trimC, trimC < 0.99f && trimC > 0f);

        // The listener's own music takes over during the run: the schedule leaves the phone alone.
        DeviceVolume.followSchedule(context, false);
        Thread.sleep(300);
        assertEquals("a run held back moves nothing", index(B, max), audio.getStreamVolume(AudioManager.STREAM_MUSIC));

        // The run ends: the volume from before it.
        store(context, now, "[" + event(now - 30, "start", "a", A) + "," + event(now - 1, "stop", null, -1f) + "]");
        DeviceVolume.followSchedule(context, true);
        awaitPhone(audio, before, "the run's end restores the phone");
        assertEquals(1f, DeviceVolume.trim(context, C), 1e-4f);
    }

    private static int index(float position, int max) {
        return Math.round(position * max);
    }

    private static void awaitPhone(AudioManager audio, int expected, String what) throws InterruptedException {
        long until = System.currentTimeMillis() + 3000;
        while (audio.getStreamVolume(AudioManager.STREAM_MUSIC) != expected && System.currentTimeMillis() < until) Thread.sleep(50);
        assertEquals(what, expected, audio.getStreamVolume(AudioManager.STREAM_MUSIC));
    }

    private static String event(int minute, String kind, String entry, float deviceVolume) {
        int at = Math.floorMod(minute, SoundscapeSchedule.MINUTES_PER_WEEK);
        return "{\"minute\":" + at + ",\"kind\":\"" + kind + "\",\"presetId\":" + (entry == null ? "null" : "\"" + entry + "\"")
            + ",\"fadeSec\":0,\"volume\":1,\"deviceVolume\":" + deviceVolume + ",\"entryId\":" + (entry == null ? "null" : "\"" + entry + "\"") + "}";
    }

    private static void store(Context context, int now, String events) throws Exception {
        SoundscapeSchedule.save(context, new JSONObject("{\"enabled\":true,\"masterVolume\":1,\"events\":" + events + ","
            + "\"entries\":[{\"id\":\"a\",\"name\":\"A\",\"configuration\":\"{}\"},{\"id\":\"b\",\"name\":\"B\",\"configuration\":\"{}\"},"
            + "{\"id\":\"c\",\"name\":\"C\",\"configuration\":\"{}\"}]}"));
    }
}
