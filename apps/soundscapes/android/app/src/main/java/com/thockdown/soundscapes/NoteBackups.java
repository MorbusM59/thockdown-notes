package com.thockdown.soundscapes;

import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import java.io.File;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * COPIES OF THE NOTE DATABASE in a folder of the reader's, which stays when the
 * app goes. A copy has its name only once it is whole: it is written under
 * another, read back and looked through first, so one that was cut off never
 * stands among the good ones, nor takes the place of one. A name says which
 * database it is of, and only that one's older copies are ever deleted: an app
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

    static final int KEPT = 3;
    private static final String UNFINISHED = ".part";
    private static final Pattern NAME = Pattern.compile("notes-([0-9a-f]{8})-(\\d{4}-\\d{2}-\\d{2}-\\d{6})\\.db");
    /** What the database calls itself in the names of its copies, kept in it. */
    private static final String ID = "backupId";

    private NoteBackups() {}

    /** Copies `database`, which may be open and in use, to `place`; whether there are copies of another one too. `scratch` is a file of the app's own to work in. */
    static boolean backUp(File database, Place place, File scratch, Date now) throws Exception {
        File back = new File(scratch.getPath() + ".back");
        try {
            delete(scratch);
            String id = snapshot(database, scratch);
            String name = "notes-" + id + "-" + new SimpleDateFormat("yyyy-MM-dd-HHmmss", Locale.ROOT).format(now) + ".db";
            for (String old : place.names()) if (old.startsWith("notes-" + id) && old.endsWith(UNFINISHED)) place.delete(old);
            place.put(name + UNFINISHED, scratch);
            place.get(name + UNFINISHED, back);
            if (back.length() != scratch.length() || !isSound(back)) throw new IOException("the copy is not what was written");
            place.rename(name + UNFINISHED, name);

            boolean others = false;
            int kept = 0;
            for (String copy : newestFirst(place.names())) {
                if (!id.equals(idIn(copy))) others = true;
                else if (++kept > KEPT) place.delete(copy);
            }
            return others;
        } finally {
            delete(scratch);
            delete(back);
        }
    }

    /** Fetches the newest copy that can be read into `into`; its name, or null when there is none. */
    static String fetchNewest(Place place, File into) throws Exception {
        for (String name : newestFirst(place.names())) {
            delete(into);
            place.get(name, into);
            if (isSound(into)) return name;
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

    /** The first value `sql` answers with, or null. */
    private static String first(SQLiteConnection connection, String sql) {
        try (SQLiteStatement statement = connection.prepare(sql)) {
            return statement.step() && !statement.isNull(0) ? statement.getText(0) : null;
        }
    }

    private static List<String> newestFirst(List<String> names) {
        List<String> copies = new ArrayList<>();
        for (String name : names) if (NAME.matcher(name).matches()) copies.add(name);
        Collections.sort(copies, Comparator.comparing(NoteBackups::timeIn).reversed());
        return copies;
    }

    private static String idIn(String name) {
        return part(name, 1);
    }

    private static String timeIn(String name) {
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
