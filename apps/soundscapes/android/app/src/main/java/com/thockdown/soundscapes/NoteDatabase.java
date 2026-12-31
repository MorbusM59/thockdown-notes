package com.thockdown.soundscapes;

import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import java.io.File;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.StandardOpenOption;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * One SQLite file the page runs statements on, through SYNCHRONOUS calls: the
 * desktop's note rules are written against a synchronous database (better-sqlite3),
 * and a transaction there is a function that runs to its end. The SQLite is the
 * app's own (androidx.sqlite's bundled driver), since Android's differs from phone to phone.
 *
 * WHEN A SAVE IS ON THE DISK. The page waits for every call, so a commit does
 * not wait for the disk (`synchronous = NORMAL`): the page asks for that
 * afterwards with `flush`, which syncs the write-ahead log on a thread of its
 * own. A power cut in between can take back the last save, never damage the file.
 * The app being killed takes nothing back: Android's kernel holds what was written.
 */
final class NoteDatabase {
    private static final String LOG = "NoteDatabase";
    /** Prepared statements kept, the least recently used closed first. */
    private static final int KEPT_STATEMENTS = 128;
    // androidx.sqlite's SQLITE_DATA_*.
    private static final int INTEGER = 1;
    private static final int FLOAT = 2;
    private static final int TEXT = 3;
    private static final int BLOB = 4;

    private final File folder;
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private final AtomicBoolean flushWaits = new AtomicBoolean();
    private final Map<String, SQLiteStatement> statements = new LinkedHashMap<String, SQLiteStatement>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, SQLiteStatement> eldest) {
            if (size() <= KEPT_STATEMENTS) return false;
            eldest.getValue().close();
            return true;
        }
    };
    private SQLiteConnection connection;
    private volatile File log;

    NoteDatabase(File folder) {
        this.folder = folder;
    }

    /** Opens `name` in the app's own storage, making it if need be, in place of the one open before. "" or what went wrong. */
    @JavascriptInterface
    public synchronized String open(String name) {
        try {
            if (!name.matches("[a-z][a-z-]*\\.db")) throw new IllegalArgumentException("Not a database name: " + name);
            close();
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No folder for the note database");
            File file = new File(folder, name);
            connection = new BundledSQLiteDriver().open(file.getPath());
            log = new File(folder, name + "-wal");
            for (String pragma : new String[] { "journal_mode = WAL", "foreign_keys = ON", "synchronous = NORMAL" }) {
                try (SQLiteStatement statement = connection.prepare("PRAGMA " + pragma)) {
                    statement.step();
                }
            }
            return "";
        } catch (IOException | RuntimeException error) {
            Log.w(LOG, "The note database did not open", error);
            close();
            return messageOf(error);
        }
    }

    /**
     * Runs one statement. `values` is a JSON array for its placeholders, a blob as `{"blob": base64}`.
     * Answers `{"columns": [...], "rows": [[...]]}` for one that has columns, `{}` for one that has none,
     * or `{"error": message}`.
     */
    @JavascriptInterface
    public synchronized String run(String sql, String values) {
        try {
            if (connection == null) throw new IllegalStateException("The note database is not open");
            SQLiteStatement statement = statements.get(sql);
            if (statement == null) {
                statement = connection.prepare(sql);
                statements.put(sql, statement);
            }
            try {
                bind(statement, new JSONArray(values));
                return answerOf(statement).toString();
            } finally {
                // A statement left open would hold its read lock, and its bound text.
                statement.reset();
                statement.clearBindings();
            }
        } catch (JSONException | RuntimeException error) {
            try {
                return new JSONObject().put("error", messageOf(error)).toString();
            } catch (JSONException impossible) {
                throw new IllegalStateException(impossible);
            }
        }
    }

    /** Has every commit so far put on the disk soon, without waiting for it. */
    @JavascriptInterface
    public void flush() {
        if (!flushWaits.compareAndSet(false, true)) return;
        disk.execute(() -> {
            flushWaits.set(false);
            syncLog();
        });
    }

    /** Only the log: SQLite's locks are on the database file, and closing any handle of that one would drop them. */
    private void syncLog() {
        File file = log;
        if (file == null) return;
        try (FileChannel channel = FileChannel.open(file.toPath(), StandardOpenOption.WRITE)) {
            channel.force(false);
        } catch (IOException error) {
            Log.w(LOG, "The note database's log was not synced", error);
        }
    }

    synchronized void close() {
        for (SQLiteStatement statement : statements.values()) statement.close();
        statements.clear();
        if (connection != null) connection.close();
        connection = null;
        log = null;
    }

    private static String messageOf(Exception error) {
        return error.getMessage() == null ? error.toString() : error.getMessage();
    }

    private static void bind(SQLiteStatement statement, JSONArray values) throws JSONException {
        for (int i = 0; i < values.length(); i++) {
            Object value = values.get(i);
            int at = i + 1;
            if (value == JSONObject.NULL) statement.bindNull(at);
            else if (value instanceof String) statement.bindText(at, (String) value);
            else if (value instanceof Integer || value instanceof Long) statement.bindLong(at, ((Number) value).longValue());
            else if (value instanceof Number) statement.bindDouble(at, ((Number) value).doubleValue());
            else if (value instanceof JSONObject) statement.bindBlob(at, Base64.decode(((JSONObject) value).getString("blob"), Base64.DEFAULT));
            else throw new IllegalArgumentException("Value " + at + " is of no type a database holds");
        }
    }

    private static JSONObject answerOf(SQLiteStatement statement) throws JSONException {
        JSONObject answer = new JSONObject();
        int columns = statement.getColumnCount();
        if (columns == 0) {
            statement.step();
            return answer;
        }
        JSONArray names = new JSONArray();
        for (int column = 0; column < columns; column++) names.put(statement.getColumnName(column));
        JSONArray rows = new JSONArray();
        while (statement.step()) {
            JSONArray row = new JSONArray();
            for (int column = 0; column < columns; column++) row.put(valueAt(statement, column));
            rows.put(row);
        }
        return answer.put("columns", names).put("rows", rows);
    }

    private static Object valueAt(SQLiteStatement statement, int column) throws JSONException {
        switch (statement.getColumnType(column)) {
            case INTEGER: return statement.getLong(column);
            case FLOAT: return statement.getDouble(column);
            case TEXT: return statement.getText(column);
            case BLOB: return new JSONObject().put("blob", Base64.encodeToString(statement.getBlob(column), Base64.NO_WRAP));
            default: return JSONObject.NULL;
        }
    }
}
