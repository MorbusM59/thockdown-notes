package com.thockdown.soundscapes;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Calendar;
import java.util.TimeZone;
import org.json.JSONObject;
import org.junit.Test;

/**
 * SoundscapeSchedule.runsDiffer: a changed clock or time zone applies the
 * schedule again only when it is now another run's time. Regression: the
 * alarm moved to the new time and what played did not.
 */
public class ScheduleClockChangeTest {
    /** One soundscape run, Monday 8:00 to 10:00, and one music run, 9:00 to 11:00. */
    private static SoundscapeSchedule schedule() throws Exception {
        return SoundscapeSchedule.fromJson(new JSONObject("{\"enabled\":true,\"masterVolume\":1,"
            + "\"events\":[" + event(8, "start", "a", "") + "," + event(10, "stop", null, "") + "],"
            + "\"musicEvents\":[" + event(9, "start", "m", ",\"setId\":1") + "," + event(11, "stop", null, "") + "],"
            + "\"entries\":[{\"id\":\"a\",\"name\":\"A\",\"configuration\":\"{}\"}]}"));
    }

    private static String event(int hour, String kind, String entry, String more) {
        String id = entry == null ? "null" : "\"" + entry + "\"";
        return "{\"minute\":" + hour * 60 + ",\"kind\":\"" + kind + "\",\"presetId\":" + id + ",\"fadeSec\":0,\"volume\":1,\"deviceVolume\":-1,\"entryId\":" + id + more + "}";
    }

    /** Monday 2026-11-23 at hour:minute in `zone`. */
    private static Calendar at(int hour, int minute, String zone) {
        Calendar calendar = Calendar.getInstance(TimeZone.getTimeZone(zone));
        calendar.clear();
        calendar.set(2026, Calendar.NOVEMBER, 23, hour, minute, 0);
        return calendar;
    }

    @Test
    public void aCorrectionWithinARunChangesNothing() throws Exception {
        assertFalse(schedule().runsDiffer(at(8, 30, "UTC"), at(8, 31, "UTC")));
        assertFalse(schedule().runsDiffer(at(12, 0, "UTC"), at(13, 0, "UTC")));
    }

    @Test
    public void aClockSetIntoOrOutOfARunDoes() throws Exception {
        assertTrue(schedule().runsDiffer(at(7, 0, "UTC"), at(8, 30, "UTC")));
        assertTrue(schedule().runsDiffer(at(8, 30, "UTC"), at(12, 0, "UTC")));
        // The music's channel alone.
        assertTrue(schedule().runsDiffer(at(10, 30, "UTC"), at(12, 0, "UTC")));
    }

    @Test
    public void aTimeZoneCrossedIsReadInEachOnesOwnTime() throws Exception {
        Calendar before = at(7, 30, "UTC");
        Calendar after = Calendar.getInstance(TimeZone.getTimeZone("Europe/Berlin"));
        after.setTimeInMillis(before.getTimeInMillis());
        assertTrue(schedule().runsDiffer(before, after));
    }
}
