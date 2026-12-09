package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.Calendar;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/**
 * THE SHARED SCHEDULE CASES (docs/soundkeeper-session.md, R1), run through
 * the phone's own SoundscapeSchedule: each case's `native` events, read the
 * way the page's setSchedule call is read (fromJson), must play what the
 * case's probes say. The desktop runs the same file through scheduleClock.ts
 * (scheduleCases.test.ts), which also keeps `native` equal to what the page
 * sends. Nothing of the app changes for this test.
 */
public class ScheduleConformanceTest {
    private static final List<String> DAYS = Arrays.asList("Mo", "Tu", "We", "Th", "Fr", "Sa", "Su");
    private TimeZone previous;

    @Before
    public void utc() {
        previous = TimeZone.getDefault();
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"));
    }

    @After
    public void restore() {
        TimeZone.setDefault(previous);
    }

    /** The cases file, found from the module's directory (Gradle's working directory for unit tests) upwards. */
    private static JSONArray cases() throws Exception {
        Path dir = Paths.get("").toAbsolutePath();
        while (dir != null) {
            Path file = dir.resolve("packages/visualizer/schedule/scheduleCases.json");
            if (Files.exists(file)) return new JSONArray(new String(Files.readAllBytes(file), StandardCharsets.UTF_8));
            dir = dir.getParent();
        }
        throw new IllegalStateException("scheduleCases.json not found above " + Paths.get("").toAbsolutePath());
    }

    /** "Th 10:59" in the week of Monday 2026-11-23, UTC. */
    private static long millisAt(String at) {
        Calendar calendar = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        calendar.clear();
        calendar.set(2026, Calendar.NOVEMBER, 23 + DAYS.indexOf(at.substring(0, 2)),
            Integer.parseInt(at.substring(3, 5)), Integer.parseInt(at.substring(6, 8)), 0);
        return calendar.getTimeInMillis();
    }

    @Test
    public void everyCasePlaysWhatItsProbesSay() throws Exception {
        JSONArray all = cases();
        if (all.length() == 0) throw new AssertionError("no cases");
        for (int index = 0; index < all.length(); index += 1) {
            JSONObject c = all.getJSONObject(index);
            JSONObject json = new JSONObject(c.getJSONObject("native").toString());
            Set<String> presets = new HashSet<>();
            JSONArray rows = c.getJSONArray("entries");
            for (int row = 0; row < rows.length(); row += 1) {
                if (!rows.getJSONObject(row).isNull("preset")) presets.add(rows.getJSONObject(row).getString("preset"));
            }
            JSONArray entries = new JSONArray();
            for (String id : presets) entries.put(new JSONObject().put("id", id).put("name", id).put("configuration", "{}"));
            json.put("enabled", true).put("masterVolume", 1).put("entries", entries);
            SoundscapeSchedule schedule = SoundscapeSchedule.fromJson(json);
            JSONArray probes = c.getJSONArray("probes");
            for (int p = 0; p < probes.length(); p += 1) {
                JSONArray probe = probes.getJSONArray(p);
                String at = probe.getString(0);
                long millis = millisAt(at);
                String label = c.getString("name") + " @ " + at;
                SoundscapeSession.Entry playing = schedule.playingAt(millis);
                assertEquals(label, probe.isNull(1) ? null : probe.getString(1), playing == null ? null : playing.id);
                assertEquals(label, probe.isNull(2) ? null : probe.getInt(2), schedule.musicSetAt(millis));
            }
        }
    }
}
