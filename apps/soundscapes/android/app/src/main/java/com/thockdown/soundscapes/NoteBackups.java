package com.thockdown.soundscapes;

import android.util.Log;
import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * COPIES OF THE NOTE DATABASE in a folder of the reader's, which stays when the
 * app goes. A copy has its name only once it is whole: it is written under
 * another, read back and looked through first, so one that was cut off never
 * stands among the good ones, nor takes the place of one. The time in a name is
 * the clock's, but always past that of every copy there, so the last one made is
 * the newest even after a clock was set back. A name also says which database it is of, and only that one's older copies are ever deleted: an app
 * installed anew must not clear away what the one before it left.
 */
final class NoteBackups {
    /** A folder, its files by their names. */
    interface Place {
        List<String> names() throws Exception;
        void put(String name, File from) throws Exception;
        void get(String name, File into) throws Exception;
        void rename(String name, String to) throws Exception;
        void delete(String name) throws Exception;
    }

    /** Days whose last copy is kept: several of one day would soon be the only ones there. */
    static final int KEPT_DAYS = 3;
    private static final String UNFINISHED = ".part";
    private static final Pattern NAME = Pattern.compile("notes-([0-9a-f]{8})-(\\d{4}-\\d{2}-\\d{2}-\\d{6})\\.db");
    private static final String TIME = "yyyy-MM-dd-HHmmss";
    /** What the database calls itself in the names of its copies, kept in it. */
    private static final String ID = "backupId";

    private NoteBackups() {}

    /** Copies `database`, which may be open and in use, to `place`; whether there are copies of another one too. `scratch` is a file of the app's own to work in. */
    static boolean backUp(File database, Place place, File scratch, Date now) throws Exception {
        File back = new File(scratch.getPath() + ".back");
        try {
            delete(scratch);
            String id = snapshot(database, scratch);
            List<String> there = place.names();
            String name = "notes-" + id + "-" + timeAfter(newestFirst(there), now) + ".db";
            for (String old : there) if (old.startsWith("notes-" + id) && old.endsWith(UNFINISHED)) clearAway(place, old);
            place.put(name + UNFINISHED, scratch);
            place.get(name + UNFINISHED, back);
            // The bytes too: the database's own check does not notice another letter in a text.
            if (!isSame(scratch, back) || !isSound(back)) throw new IOException("the copy is not what was written");
            place.rename(name + UNFINISHED, name);
            // Android numbers a name that is taken, and a copy under any other is never found again.
            if (!place.names().contains(name)) throw new IOException("the copy did not get its name");

            boolean others = false;
            String day = "";
            int days = 0;
            for (String copy : newestFirst(place.names())) {
                if (!id.equals(idIn(copy))) others = true;
                else if (dayIn(copy).equals(day)) clearAway(place, copy);
                else {
                    day = dayIn(copy);
                    if (++days > KEPT_DAYS) clearAway(place, copy);
                }
            }
            return others;
        } finally {
            delete(scratch);
            delete(back);
        }
    }

    /**
     * Fetches the newest copy that can be read and has notes into `into`, for
     * `database`, which has none; its name, or null when there is none. The copies
     * of another database come first: `database`'s own are newer when the app was
     * installed anew and given the folder with a first note in it, but what is
     * missed then is what was there before.
     */
    static String fetchNewest(File database, Place place, File into) throws Exception {
        String own;
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(database.getPath())) {
            own = first(connection, "SELECT value FROM app_meta WHERE key = '" + ID + "'");
        }
        List<String> copies = newestFirst(place.names());
        // Keeps the order within each.
        Collections.sort(copies, Comparator.comparing((name) -> idIn(name).equals(own)));
        for (String name : copies) {
            delete(into);
            place.get(name, into);
            if (isSound(into) && hasNotes(into)) return name;
        }
        delete(into);
        return null;
    }

    /** Writes the database as it is now to `into`, on a connection of its own, so that the page's calls go on meanwhile. */
    private static String snapshot(File database, File into) throws IOException {
        if (!database.isFile()) throw new IOException("there are no notes yet");
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(database.getPath())) {
            first(connection, "PRAGMA busy_timeout = 10000");
            String id = first(connection, "SELECT value FROM app_meta WHERE key = '" + ID + "'");
            if (id == null) {
                id = UUID.randomUUID().toString().substring(0, 8);
                first(connection, "INSERT INTO app_meta (key, value) VALUES ('" + ID + "', '" + id + "')");
            }
            try (SQLiteStatement statement = connection.prepare("VACUUM INTO ?")) {
                statement.bindText(1, into.getPath());
                statement.step();
            }
            return id;
        }
    }

    /** Whether `file` is a note database that can be read from end to end. */
    private static boolean isSound(File file) {
        if (!file.isFile() || file.length() == 0) return false;
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(file.getPath())) {
            return "ok".equals(first(connection, "PRAGMA quick_check")) && first(connection, "SELECT count(*) FROM note_content") != null;
        } catch (RuntimeException unreadable) {
            return false;
        }
    }

    private static boolean hasNotes(File file) {
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(file.getPath())) {
            return first(connection, "SELECT 1 FROM note_content LIMIT 1") != null;
        }
    }

    /** The first value `sql` answers with, or null. */
    private static String first(SQLiteConnection connection, String sql) {
        try (SQLiteStatement statement = connection.prepare(sql)) {
            return statement.step() && !statement.isNull(0) ? statement.getText(0) : null;
        }
    }

    /** The time `now` is where the reader is, or the second after the newest of `copies` where that is not past it. */
    private static String timeAfter(List<String> copies, Date now) throws ParseException {
        String time = new SimpleDateFormat(TIME, Locale.ROOT).format(now);
        if (copies.isEmpty() || timeIn(copies.get(0)).compareTo(time) < 0) return time;
        // Counted in a zone whose clocks are never changed.
        SimpleDateFormat counted = new SimpleDateFormat(TIME, Locale.ROOT);
        counted.setTimeZone(TimeZone.getTimeZone("UTC"));
        return counted.format(new Date(counted.parse(timeIn(copies.get(0))).getTime() + 1000));
    }

    /** What stays where it is only takes room: the backup made is no worse for it, and the next one tries again. */
    private static void clearAway(Place place, String name) {
        try {
            place.delete(name);
        } catch (Exception refused) {
            Log.w("NoteBackups", name + " was not deleted", refused);
        }
    }

    private static boolean isSame(File one, File other) throws IOException {
        if (one.length() != other.length()) return false;
        try (InputStream a = new BufferedInputStream(new FileInputStream(one)); InputStream b = new BufferedInputStream(new FileInputStream(other))) {
            for (int read = a.read(); read >= 0; read = a.read()) if (read != b.read()) return false;
            return true;
        }
    }

    private static List<String> newestFirst(List<String> names) {
        List<String> copies = new ArrayList<>();
        for (String name : names) if (isCopy(name)) copies.add(name);
        Collections.sort(copies, Comparator.comparing(NoteBackups::timeIn).reversed());
        return copies;
    }

    private static String idIn(String name) {
        return part(name, 1);
    }

    /** Whether a folder's file `name` is a copy of a note database. */
    static boolean isCopy(String name) {
        return NAME.matcher(name).matches();
    }

    private static String dayIn(String name) {
        return timeIn(name).substring(0, "yyyy-MM-dd".length());
    }

    /** As in `TIME`, where the reader was. */
    static String timeIn(String name) {
        return part(name, 2);
    }

    private static String part(String name, int group) {
        Matcher matcher = NAME.matcher(name);
        return matcher.matches() ? matcher.group(group) : "";
    }

    private static void delete(File file) throws IOException {
        if (file.exists() && !file.delete()) throw new IOException("Could not delete " + file.getName());
    }
}
