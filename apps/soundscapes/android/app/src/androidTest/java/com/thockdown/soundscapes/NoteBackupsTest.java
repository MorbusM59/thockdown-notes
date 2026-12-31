package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Backups of a real database into a folder that fails the way a storage does. */
@RunWith(AndroidJUnit4.class)
public class NoteBackupsTest {
    private static final long DAY = 24 * 60 * 60 * 1000L;

    private final File root = new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir(), "note-backups-test");
    private final File scratch = new File(root, "scratch");
    private final Folder folder = new Folder(new File(root, "Backup"));

    private static final class Folder implements NoteBackups.Place {
        private final File folder;
        /** Writes half of the next file and gives up, as when the app is closed. */
        boolean isCutOff = false;
        /** Keeps another letter than the one it was given, where the database's own check does not look. */
        boolean isForgetful = false;
        boolean isRefusingDeletion = false;

        Folder(File folder) {
            this.folder = folder;
        }

        @Override
        public List<String> names() {
            List<String> names = new ArrayList<>();
            Collections.addAll(names, folder.list());
            Collections.sort(names);
            return names;
        }

        @Override
        public void put(String name, File from) throws Exception {
            byte[] bytes = Files.readAllBytes(from.toPath());
            if (isForgetful) bytes[new String(bytes, StandardCharsets.ISO_8859_1).lastIndexOf("first")] = 'F';
            Files.write(new File(folder, name).toPath(), isCutOff ? java.util.Arrays.copyOf(bytes, bytes.length / 2) : bytes);
            if (isCutOff) throw new IOException("cut off");
        }

        @Override
        public void get(String name, File into) throws Exception {
            Files.copy(new File(folder, name).toPath(), into.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }

        @Override
        public void rename(String name, String to) {
            assertTrue(new File(folder, name).renameTo(new File(folder, to)));
        }

        @Override
        public void delete(String name) throws IOException {
            if (isRefusingDeletion) throw new IOException("refused");
            assertTrue(new File(folder, name).delete());
        }
    }

    @Before
    public void startEmpty() {
        clear(root);
        assertTrue(folder.folder.mkdirs());
    }

    private static void clear(File file) {
        File[] files = file.listFiles();
        if (files != null) for (File inside : files) clear(inside);
        file.delete();
    }

    private static void run(File database, String... statements) {
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(database.getPath())) {
            for (String sql : statements) try (SQLiteStatement statement = connection.prepare(sql)) { while (statement.step()) { } }
        }
    }

    private static String textIn(File database) {
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(database.getPath()); SQLiteStatement statement = connection.prepare("SELECT content FROM note_content")) {
            return statement.step() ? statement.getText(0) : null;
        }
    }

    private File database(String name) {
        File database = new File(root, name);
        if (database.exists()) return database;
        run(database, "PRAGMA journal_mode = WAL", "CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT)", "CREATE TABLE note_content (content TEXT)", "INSERT INTO note_content VALUES ('first')");
        return database;
    }

    @Test
    public void theNewestComesBackAndThreeAreKept() throws Exception {
        File database = database("notes.db");
        for (int day = 0; day < 5; day++) {
            run(database, "UPDATE note_content SET content = 'day " + day + "'");
            assertFalse(NoteBackups.backUp(database, folder, scratch, new Date(day * DAY)));
        }
        assertEquals(NoteBackups.KEPT_DAYS, folder.names().size());
        File fetched = new File(root, "fetched");
        assertEquals(folder.names().get(2), NoteBackups.fetchNewest(database("anew.db"), folder, fetched));
        assertEquals("day 4", textIn(fetched));
    }

    @Test
    public void aBackupCanBeMadeInTheMiddleOfAChangeAndHasNothingOfIt() throws Exception {
        File database = database("notes.db");
        NoteBackups.backUp(database, folder, scratch, new Date(0));
        try (SQLiteConnection open = new BundledSQLiteDriver().open(database.getPath())) {
            for (String sql : new String[] { "BEGIN IMMEDIATE", "UPDATE note_content SET content = 'half'" }) try (SQLiteStatement statement = open.prepare(sql)) { statement.step(); }
            NoteBackups.backUp(database, folder, scratch, new Date(DAY));
        }
        File fetched = new File(root, "fetched");
        NoteBackups.fetchNewest(database("anew.db"), folder, fetched);
        assertEquals("first", textIn(fetched));
    }

    @Test
    public void oneThatIsCutOffTakesNoPlaceAndIsClearedAwayByTheNext() throws Exception {
        File database = database("notes.db");
        NoteBackups.backUp(database, folder, scratch, new Date(0));
        String good = folder.names().get(0);
        folder.isCutOff = true;
        try {
            NoteBackups.backUp(database, folder, scratch, new Date(DAY));
            fail("it was cut off");
        } catch (IOException expected) { }
        folder.isCutOff = false;
        assertEquals(2, folder.names().size());
        assertEquals(good, NoteBackups.fetchNewest(database("anew.db"), folder, new File(root, "fetched")));
        NoteBackups.backUp(database, folder, scratch, new Date(2 * DAY));
        for (String name : folder.names()) assertTrue(name, name.endsWith(".db"));
        assertEquals(2, folder.names().size());
    }

    @Test
    public void aDamagedOneIsPassedOverForTheOneBefore() throws Exception {
        File database = database("notes.db");
        NoteBackups.backUp(database, folder, scratch, new Date(0));
        NoteBackups.backUp(database, folder, scratch, new Date(DAY));
        List<String> names = folder.names();
        Files.write(new File(folder.folder, names.get(1)).toPath(), new byte[5000]);
        assertEquals(names.get(0), NoteBackups.fetchNewest(database("anew.db"), folder, new File(root, "fetched")));
    }

    @Test
    public void theCopiesOfAnotherDatabaseAreLeftAlone() throws Exception {
        File before = database("before.db");
        for (int day = 0; day < 3; day++) NoteBackups.backUp(before, folder, scratch, new Date(day * DAY));
        List<String> theirs = folder.names();
        File after = database("after.db");
        for (int day = 5; day < 10; day++) assertTrue(NoteBackups.backUp(after, folder, scratch, new Date(day * DAY)));
        assertEquals(6, folder.names().size());
        assertTrue(folder.names().containsAll(theirs));
    }

    @Test
    public void anEmptyFolderHasNone() throws Exception {
        assertNull(NoteBackups.fetchNewest(database("anew.db"), folder, new File(root, "fetched")));
    }

    @Test
    public void theLastOneMadeIsTheNewestWhateverTheClockSaid() throws Exception {
        File database = database("notes.db");
        for (int day = 1000; day < 1003; day++) NoteBackups.backUp(database, folder, scratch, new Date(day * DAY));
        // Set right again, and then two within one second.
        for (String text : new String[] { "later", "last" }) {
            run(database, "UPDATE note_content SET content = '" + text + "'");
            NoteBackups.backUp(database, folder, scratch, new Date(5 * DAY));
            File fetched = new File(root, "fetched");
            NoteBackups.fetchNewest(database("anew.db"), folder, fetched);
            assertEquals(text, textIn(fetched));
            assertEquals(NoteBackups.KEPT_DAYS, folder.names().size());
        }
    }

    @Test
    public void aCopyWithAnotherTextThanTheNotesIsNoBackup() throws Exception {
        File database = database("notes.db");
        folder.isForgetful = true;
        try {
            NoteBackups.backUp(database, folder, scratch, new Date(0));
            fail("it is not what was written");
        } catch (IOException expected) { }
        assertNull(NoteBackups.fetchNewest(database("anew.db"), folder, new File(root, "fetched")));
    }

    @Test
    public void aBackupCountsWhenAnOlderOneCannotBeCleared() throws Exception {
        File database = database("notes.db");
        for (int day = 0; day < 3; day++) NoteBackups.backUp(database, folder, scratch, new Date(day * DAY));
        folder.isRefusingDeletion = true;
        NoteBackups.backUp(database, folder, scratch, new Date(3 * DAY));
        assertEquals(4, folder.names().size());
    }

    /** An app installed anew that had a note when it was given the folder, and has none any more. */
    @Test
    public void theNotesOfTheAppBeforeComeBackRatherThanOnesOwn() throws Exception {
        NoteBackups.backUp(database("before.db"), folder, scratch, new Date(0));
        File after = database("after.db");
        run(after, "UPDATE note_content SET content = 'a try'");
        NoteBackups.backUp(after, folder, scratch, new Date(DAY));
        run(after, "DELETE FROM note_content");
        NoteBackups.backUp(after, folder, scratch, new Date(2 * DAY));
        File fetched = new File(root, "fetched");
        NoteBackups.fetchNewest(after, folder, fetched);
        assertEquals("first", textIn(fetched));
    }

    @Test
    public void aBackupWithoutNotesIsPassedOver() throws Exception {
        File database = database("notes.db");
        NoteBackups.backUp(database, folder, scratch, new Date(0));
        run(database, "DELETE FROM note_content");
        NoteBackups.backUp(database, folder, scratch, new Date(DAY));
        File fetched = new File(root, "fetched");
        NoteBackups.fetchNewest(database, folder, fetched);
        assertEquals("first", textIn(fetched));
    }

    @Test
    public void severalOfOneDayLeaveTheDaysBeforeTheirs() throws Exception {
        File database = database("notes.db");
        for (int day = 0; day < 3; day++) NoteBackups.backUp(database, folder, scratch, new Date(day * DAY));
        List<String> before = folder.names();
        for (int made = 1; made < 5; made++) NoteBackups.backUp(database, folder, scratch, new Date(2 * DAY + made * 1000));
        assertEquals(NoteBackups.KEPT_DAYS, folder.names().size());
        assertTrue(folder.names().containsAll(before.subList(0, 2)));
    }
}
