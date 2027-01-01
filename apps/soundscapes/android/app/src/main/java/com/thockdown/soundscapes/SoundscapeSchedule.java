package com.thockdown.soundscapes;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The daily schedule as the native side keeps it: the EVENTS the web page
 * worked out from its entries (packages/visualizer/schedule/schedule.ts, the only place the
 * schedule's rules are written), at minutes of the week, the soundscapes those events name, and
 * whether the schedule is on. Kept in SharedPreferences, because it has to
 * act with the app closed and after a restart or a reboot, when no web page
 * exists to ask.
 *
 * Two CHANNELS, each with its own events: the soundscape's (`events`,
 * played by SoundscapeSession) and the music's (`musicEvents`, a song set
 * each, played by MusicSession). Both change where the entry OWNING the
 * sound changes (schedule.ts: the highest entry owns all of it), and each
 * event carries that entry's MIX -- its channel's gain, the phone's volume
 * and, for the music, its soundstage -- which scheduled playback plays at
 * whatever the live volumes, channel switches and soundstage are.
 *
 * It ARMS one alarm-clock alarm at a time (arm), for the next event, which
 * ScheduleReceiver hands to the session (SoundscapeSession.applyScheduleEvents)
 * before arming the one after. An exact alarm is also what allows the
 * session's foreground service to be started from the background; the
 * listener grants it once (SCHEDULE_EXACT_ALARM), asked when they turn the
 * schedule on.
 */
final class SoundscapeSchedule {
    static final class Event {
        final int minute;
        /** "start", "switch" or "stop": see ScheduleEvent in schedule.ts. */
        final String kind;
        final String presetId;
        /** The song set a music event plays (null for a stop, and on a soundscape event). */
        final Integer setId;
        /** How long the change takes (timer.ts's fade rule, worked out by schedule.ts). */
        final double fadeSec;
        /** The owning entry's gain for this channel (volumeLaw.ts applied by the page). */
        final float volume;
        /** The owning entry's phone volume, a slider position 0..1. */
        final float deviceVolume;
        /** The owning entry's soundstage (MusicStage as JSON) on a music event; null otherwise. */
        final String stage;
        /** The owning entry, or null for a stop. */
        final String entryId;
        /**
         * The second of the week the change BEGINS: a stop or a switch fades
         * out the entry ending so it is silent at `minute`, so it begins
         * `fadeSec` before; a start begins at `minute` and fades in.
         */
        final int at;

        Event(int minute, String kind, String presetId, Integer setId, double fadeSec, JSONObject json) {
            this.minute = minute;
            this.kind = kind;
            this.presetId = presetId;
            this.setId = setId;
            this.fadeSec = fadeSec;
            this.volume = (float) json.optDouble("volume", 1);
            this.deviceVolume = (float) json.optDouble("deviceVolume", 1);
            this.stage = json.isNull("stage") ? null : json.optString("stage", null);
            this.entryId = json.isNull("entryId") ? null : json.optString("entryId", null);
            int lead = "start".equals(kind) ? 0 : (int) Math.round(fadeSec);
            this.at = Math.floorMod(minute * 60 - lead, SECONDS_PER_WEEK);
        }
    }

    static final String ACTION_ALARM = "com.thockdown.soundscapes.SCHEDULE_ALARM";
    /** Apply the schedule's state now (after a reboot), from an alarm, which may start the service where the boot broadcast may not. */
    static final String ACTION_APPLY_STATE = "com.thockdown.soundscapes.SCHEDULE_APPLY_STATE";
    private static final long APPLY_STATE_DELAY_MS = 5000;
    /** The second of the week the alarm was armed for (Event.at). */
    static final String EXTRA_AT = "at";
    private static final String PREFERENCES = "soundscape-schedule";
    private static final String KEY = "schedule";
    private static final int MINUTES_PER_DAY = 24 * 60;
    /** Event minutes are minutes of the WEEK, from Monday 00:00 (schedule.ts). */
    static final int MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
    static final int SECONDS_PER_WEEK = MINUTES_PER_WEEK * 60;

    final boolean enabled;
    final float masterVolume;
    final List<Event> events;
    final List<Event> musicEvents;
    final List<SoundscapeSession.Entry> entries;

    private SoundscapeSchedule(boolean enabled, float masterVolume, List<Event> events, List<Event> musicEvents, List<SoundscapeSession.Entry> entries) {
        this.enabled = enabled;
        this.masterVolume = masterVolume;
        this.events = ordered(events);
        this.musicEvents = ordered(musicEvents);
        this.entries = entries;
    }

    /** In the order they BEGIN: a fade's lead can put a change before the one listed ahead of it. */
    private static List<Event> ordered(List<Event> events) {
        List<Event> ordered = new ArrayList<>(events);
        ordered.sort((a, b) -> Integer.compare(a.at, b.at));
        return Collections.unmodifiableList(ordered);
    }

    /** From the web page's `setSchedule` call, or the stored copy of one. */
    static SoundscapeSchedule fromJson(JSONObject json) throws Exception {
        List<Event> events = new ArrayList<>();
        JSONArray eventArray = json.getJSONArray("events");
        for (int index = 0; index < eventArray.length(); index += 1) {
            JSONObject event = eventArray.getJSONObject(index);
            events.add(new Event(event.getInt("minute"), event.getString("kind"),
                event.isNull("presetId") ? null : event.getString("presetId"), null, event.optDouble("fadeSec", 0), event));
        }
        List<Event> musicEvents = new ArrayList<>();
        JSONArray musicArray = json.optJSONArray("musicEvents");
        for (int index = 0; musicArray != null && index < musicArray.length(); index += 1) {
            JSONObject event = musicArray.getJSONObject(index);
            musicEvents.add(new Event(event.getInt("minute"), event.getString("kind"),
                null, event.isNull("setId") ? null : event.getInt("setId"), event.optDouble("fadeSec", 0), event));
        }
        List<SoundscapeSession.Entry> entries = new ArrayList<>();
        JSONArray entryArray = json.getJSONArray("entries");
        for (int index = 0; index < entryArray.length(); index += 1) {
            JSONObject entry = entryArray.getJSONObject(index);
            entries.add(new SoundscapeSession.Entry(entry.getString("id"), entry.getString("name"), entry.getString("configuration")));
        }
        return new SoundscapeSchedule(json.getBoolean("enabled"), (float) json.getDouble("masterVolume"),
            events, musicEvents, Collections.unmodifiableList(entries));
    }

    /**
     * Whether a schedule switched on is IN FORCE: only while exact alarms are
     * granted, since without them it can start nothing on time (and an
     * inexact alarm may not start the playback service from the background).
     * The grant is lost without the schedule being told -- revoked in the
     * system settings, or never restored with the app's data after a
     * reinstall -- and a schedule that stayed "on" then showed on, never
     * asked again and never played. So the stored switch is read through
     * this, by every reader at once (load): the page sees it off, and turning
     * it on asks for the grant again.
     */
    static boolean inForce(boolean switchedOn, boolean exactAlarms) {
        return switchedOn && exactAlarms;
    }

    /** The schedule last parsed, with the text it came from; neither ever changes. */
    private static volatile java.util.Map.Entry<String, SoundscapeSchedule> lastParsed = null;

    /** `stored` parsed, once for as long as it stays the stored text: every report, redraw and countdown step reads it. */
    private static SoundscapeSchedule parsed(String stored) throws Exception {
        java.util.Map.Entry<String, SoundscapeSchedule> last = lastParsed;
        if (last != null && last.getKey().equals(stored)) return last.getValue();
        SoundscapeSchedule schedule = fromJson(new JSONObject(stored));
        lastParsed = new java.util.AbstractMap.SimpleImmutableEntry<>(stored, schedule);
        return schedule;
    }

    /** The stored schedule, switched off while it cannot be in force (inForce). */
    static SoundscapeSchedule load(Context context) {
        String stored = preferences(context).getString(KEY, null);
        if (stored != null) {
            try {
                SoundscapeSchedule schedule = parsed(stored);
                return inForce(schedule.enabled, canArm(context)) == schedule.enabled ? schedule
                    : new SoundscapeSchedule(false, schedule.masterVolume, schedule.events, schedule.musicEvents, schedule.entries);
            } catch (Exception ignored) {
                // Unreadable: as if there were none.
            }
        }
        return new SoundscapeSchedule(false, 1f, Collections.emptyList(), Collections.emptyList(), Collections.emptyList());
    }

    private static final String WANTED_KEY = "scheduleWantedOnGrant";

    /**
     * The listener asked to turn the schedule on and was sent to grant exact
     * alarms: remembered, so the grant itself turns it on (switchOnIfWanted)
     * rather than asking them to tap again.
     */
    static void wantOnGrant(Context context) {
        preferences(context).edit().putBoolean(WANTED_KEY, true).apply();
    }

    /**
     * Exact alarms granted after wantOnGrant: the stored schedule is switched
     * on, once. Whether it was (the caller applies the new state).
     */
    static boolean switchOnIfWanted(Context context) {
        SharedPreferences prefs = preferences(context);
        if (!prefs.getBoolean(WANTED_KEY, false) || !canArm(context)) return false;
        prefs.edit().remove(WANTED_KEY).apply();
        String stored = prefs.getString(KEY, null);
        if (stored == null) return false;
        try {
            JSONObject json = new JSONObject(stored);
            json.put("enabled", true);
            save(context, json);
            return true;
        } catch (Exception unreadable) {
            return false;
        }
    }

    /** Store `json` (a schedule as fromJson reads it). */
    static void save(Context context, JSONObject json) {
        preferences(context).edit().putString(KEY, json.toString()).apply();
        SoundscapePlaybackService.refreshIfRunning();
    }

    /**
     * Switch the stored schedule on or off, as the page's switch does
     * (BackgroundAudioPlugin.setSchedule): stored, applied at this moment, and
     * armed. Off without exact alarms only: switching on needs the grant,
     * which the app asks for (HomeWidget opens it instead).
     */
    // Runs inside a Transport request (TransportContractTest).
    static void setEnabled(Context context, boolean on) {
        String stored = preferences(context).getString(KEY, null);
        if (stored == null || (on && !canArm(context))) return;
        try {
            JSONObject json = new JSONObject(stored);
            boolean wasOn = load(context).enabled;
            json.put("enabled", on);
            save(context, json);
            SoundscapeSession.get(context).applyScheduleState(wasOn);
            MusicSession.get(context).applySchedule(SoundscapeSession.HANDOVER_FADE_SEC);
        } catch (Exception ignored) {
            // Unreadable: load() already reads it as off.
        }
        settled(context);
    }

    /**
     * Whether a run of either channel is under way at this moment: what a
     * pause has to switch the schedule off for, since the schedule would
     * otherwise carry on playing it (SoundscapePlaybackService.pauseAll).
     */
    boolean runInForce() {
        if (!enabled) return false;
        Event current = current();
        if (current != null && !"stop".equals(current.kind)) return true;
        return musicSetAt(System.currentTimeMillis()) != null;
    }

    /** Switch the stored schedule off, its entries untouched, and cancel its alarm. The page follows through the session's state. */
    static void switchOff(Context context) {
        String stored = preferences(context).getString(KEY, null);
        if (stored == null) return;
        try {
            JSONObject json = new JSONObject(stored);
            json.put("enabled", false);
            save(context, json);
        } catch (Exception ignored) {
            // Unreadable: load() already reads it as off.
        }
        settled(context);
    }

    /**
     * The wall-clock time the run under way next changes (its stop, or a
     * switch to another entry), at the event's own minute rather than where
     * its fade begins; -1 outside a run or with no events.
     */
    long nextChangeMillis() {
        if (events.isEmpty()) return -1;
        Calendar now = Calendar.getInstance();
        int nowSec = secondOfWeek(now);
        Event current = current();
        if (current == null || "stop".equals(current.kind)) return -1;
        int best = Integer.MAX_VALUE;
        Event nearest = null;
        for (Event event : events) {
            if (event == current) continue;
            int distance = Math.floorMod(event.minute * 60 - nowSec, SECONDS_PER_WEEK);
            if (distance > 0 && distance < best) {
                best = distance;
                nearest = event;
            }
        }
        if (nearest == null) return -1;
        return wallClockMillis(now, nearest.minute * 60);
    }

    private static SharedPreferences preferences(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    SoundscapeSession.Entry entry(String id) {
        for (SoundscapeSession.Entry entry : entries) {
            if (entry.id.equals(id)) return entry;
        }
        return null;
    }

    /**
     * The events that have begun from `fromAt` (a second of the week) up to
     * now, in order, round the week's end if need be. An alarm armed for
     * `fromAt` may arrive late (Android defers exact alarms in deep sleep,
     * by minutes when two fall close together), and an event between the
     * two would otherwise be skipped, since the next alarm is armed for
     * after now.
     */
    List<Event> dueSince(int fromAt) {
        return dueSince(events, fromAt);
    }

    /** dueSince for the music's events. */
    List<Event> musicDueSince(int fromAt) {
        return dueSince(musicEvents, fromAt);
    }

    private static List<Event> dueSince(List<Event> events, int fromAt) {
        int span = Math.floorMod(secondOfWeek(Calendar.getInstance()) - fromAt, SECONDS_PER_WEEK);
        List<Event> due = new ArrayList<>();
        for (Event event : events) {
            if (Math.floorMod(event.at - fromAt, SECONDS_PER_WEEK) <= span) due.add(event);
        }
        due.sort((a, b) -> Integer.compare(Math.floorMod(a.at - fromAt, SECONDS_PER_WEEK), Math.floorMod(b.at - fromAt, SECONDS_PER_WEEK)));
        return due;
    }

    /** The event whose state holds now: the latest to have begun, round the week; null if there are none. */
    Event current() {
        return holdingAt(secondOfWeek(Calendar.getInstance()));
    }

    /** The soundscape the schedule plays at wall-clock time `millis` (its run's entry), or null: off, or no run then. */
    SoundscapeSession.Entry playingAt(long millis) {
        if (!enabled) return null;
        Calendar at = Calendar.getInstance();
        at.setTimeInMillis(millis);
        Event event = holdingAt(events, secondOfWeek(at));
        return event == null || "stop".equals(event.kind) ? null : entry(event.presetId);
    }

    /** The song set the schedule plays at wall-clock time `millis`, or null: off, or no music run then. */
    Integer musicSetAt(long millis) {
        Event event = musicRunAt(millis);
        return event == null ? null : event.setId;
    }

    /**
     * The event of the run under way at wall-clock time `millis`, either
     * channel (both carry the owning entry's mix), or null: off, or no run.
     */
    Event runEvent(long millis) {
        Event music = musicRunAt(millis);
        if (music != null) return music;
        Calendar at = Calendar.getInstance();
        at.setTimeInMillis(millis);
        return runAt(events, at);
    }

    /** The music event of the run under way at wall-clock time `millis` (its set, gain and soundstage), or null: off, or no music run then. */
    Event musicRunAt(long millis) {
        if (!enabled) return null;
        Calendar at = Calendar.getInstance();
        at.setTimeInMillis(millis);
        return runAt(musicEvents, at);
    }

    private Event holdingAt(int now) {
        return holdingAt(events, now);
    }

    /** The event of `events` whose state holds at second `now` of the week. */
    private static Event holdingAt(List<Event> events, int now) {
        if (events.isEmpty()) return null;
        Event latest = events.get(events.size() - 1);
        for (Event event : events) {
            if (event.at <= now) latest = event;
        }
        return latest;
    }

    /** Seconds since Monday 00:00 of this week. */
    static int secondOfWeek(Calendar calendar) {
        return minuteOfWeek(calendar) * 60 + calendar.get(Calendar.SECOND);
    }

    /** Minutes since Monday 00:00 of this week. */
    static int minuteOfWeek(Calendar calendar) {
        int day = Math.floorMod(calendar.get(Calendar.DAY_OF_WEEK) - Calendar.MONDAY, 7);
        return (day * MINUTES_PER_DAY) + (calendar.get(Calendar.HOUR_OF_DAY) * 60) + calendar.get(Calendar.MINUTE);
    }

    /**
     * The next moment after `now` whose WALL-CLOCK time is second `at` of
     * the week, in `now`'s time zone. Counted in calendar days and then set
     * to the event's hour, minute and second, never as `now` plus a number of
     * seconds: across a daylight-saving change a day is 23 or 25 hours long,
     * and adding seconds put the alarm an hour off the event's time (no
     * broadcast tells the app the offset changed, so nothing re-armed it). A
     * time the change skips (02:30 on a spring-forward night) is read
     * leniently, as the same distance past the gap (03:30).
     */
    static long wallClockMillis(Calendar now, int at) {
        int nowSec = secondOfWeek(now);
        int days = Math.floorMod(at / 86400 - nowSec / 86400, 7);
        if (days == 0 && at <= nowSec) days = 7;
        Calendar target = (Calendar) now.clone();
        target.setLenient(true);
        target.add(Calendar.DAY_OF_MONTH, days);
        int ofDay = at % 86400;
        target.set(Calendar.HOUR_OF_DAY, ofDay / 3600);
        target.set(Calendar.MINUTE, (ofDay / 60) % 60);
        target.set(Calendar.SECOND, ofDay % 60);
        target.set(Calendar.MILLISECOND, 0);
        return target.getTimeInMillis();
    }

    /** Whether alarms can be exact here: granted by the listener on Android 12 and later. */
    static boolean canArm(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        return alarms.canScheduleExactAlarms();
    }

    /**
     * After a reboot: arm a one-off alarm a few seconds from now that applies
     * the schedule's state (ScheduleReceiver). The boot broadcast itself may
     * not start a media-playback service on Android 15 and later; an exact
     * alarm may.
     */
    static void armApplyState(Context context) {
        Context app = context.getApplicationContext();
        if (!load(app).enabled) return;
        Intent intent = new Intent(app, ScheduleReceiver.class).setAction(ACTION_APPLY_STATE);
        app.getSystemService(AlarmManager.class).setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,
            // Not by the wall clock, which may just have been changed and be changed again.
            android.os.SystemClock.elapsedRealtime() + APPLY_STATE_DELAY_MS,
            PendingIntent.getBroadcast(app, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    /**
     * The schedule has just been applied (its alarm, an edit, switched on or
     * off): arm the next alarm, and set the phone's volume for the run in
     * force, or put it back with none (DeviceVolume).
     */
    static void settled(Context context) {
        arm(context);
        DeviceVolume.followSchedule(context.getApplicationContext());
    }

    /** The clock the alarm was last armed by: the wall clock's lead over the time since boot (ms), and the time zone. */
    private static final String CLOCK_KEY = "armedClock";
    private static final String ZONE_KEY = "armedZone";

    /**
     * The clock or the time zone was changed: whether the run of either
     * channel at this moment is another than the old clock had it (or that
     * is unknown), so the schedule's state has to be applied again. A clock
     * corrected by seconds, as the network does now and then, changes
     * nothing, and a run the listener ended is not begun again by it. Read
     * before `settled`, which arms by the new clock.
     */
    static boolean clockMovedRun(Context context) {
        SharedPreferences prefs = preferences(context);
        if (!prefs.contains(CLOCK_KEY)) return true;
        Calendar before = Calendar.getInstance(java.util.TimeZone.getTimeZone(prefs.getString(ZONE_KEY, "")));
        before.setTimeInMillis(prefs.getLong(CLOCK_KEY, 0) + android.os.SystemClock.elapsedRealtime());
        return load(context).runsDiffer(before, Calendar.getInstance());
    }

    /** Whether either channel is in another run, or in none, at `before` than at `after`, each read in its own time zone. */
    boolean runsDiffer(Calendar before, Calendar after) {
        return runAt(events, before) != runAt(events, after) || runAt(musicEvents, before) != runAt(musicEvents, after);
    }

    /** The event of the run under way at `at`, or null for none. */
    private static Event runAt(List<Event> events, Calendar at) {
        Event event = holdingAt(events, secondOfWeek(at));
        return event == null || "stop".equals(event.kind) ? null : event;
    }

    /** Arm the alarm for the stored schedule's next event, or cancel it if the schedule is off. */
    static void arm(Context context) {
        Context app = context.getApplicationContext();
        preferences(app).edit()
            .putLong(CLOCK_KEY, System.currentTimeMillis() - android.os.SystemClock.elapsedRealtime())
            .putString(ZONE_KEY, java.util.TimeZone.getDefault().getID()).apply();
        AlarmManager alarms = app.getSystemService(AlarmManager.class);
        Intent intent = new Intent(app, ScheduleReceiver.class).setAction(ACTION_ALARM);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        SoundscapeSchedule schedule = load(app);
        // Both channels' events: the alarm is for whichever begins next.
        List<Event> all = new ArrayList<>(schedule.events);
        all.addAll(schedule.musicEvents);
        all.sort((a, b) -> Integer.compare(a.at, b.at));
        if (!schedule.enabled || all.isEmpty()) {
            alarms.cancel(PendingIntent.getBroadcast(app, 0, intent, flags));
            return;
        }
        Calendar now = Calendar.getInstance();
        int nowSec = secondOfWeek(now);
        // The first event to begin after this second, or next week's first.
        Event next = all.get(0);
        for (Event event : all) {
            if (event.at > nowSec) {
                next = event;
                break;
            }
        }
        intent.putExtra(EXTRA_AT, next.at);
        // An ALARM CLOCK (Joe 2026-12-07), not an exact allow-while-idle
        // alarm: Android and the makers' battery managers batch the latter,
        // and on a realme phone runs began one to two minutes late. An alarm
        // clock is never deferred and brings the device out of idle a little
        // before it; the system shows it (status bar icon, the next alarm on
        // the lock screen), and a tap on that opens the app.
        PendingIntent show = PendingIntent.getActivity(app, 0,
            new Intent(app, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE);
        alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(wallClockMillis(now, next.at), show),
            PendingIntent.getBroadcast(app, 0, intent, flags));
    }
}
