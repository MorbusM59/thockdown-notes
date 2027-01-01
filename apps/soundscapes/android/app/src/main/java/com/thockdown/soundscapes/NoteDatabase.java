package com.thockdown.soundscapes;

import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Base64;
import android.util.Log;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * One SQLite file a WORKER of the page runs statements on, each call waiting for
 * its answer (src/nativeSql.ts is the other side): the desktop's note rules, which
 * both apps are to share, are written against a synchronous database, where a
 * transaction is a function that runs to its end. The SQLite is the app's own
 * (androidx.sqlite's bundled driver), since Android's differs from phone to phone.
 *
 * HOW A WORKER WAITS. The one thing a worker can wait for is a synchronous
 * XMLHttpRequest, and Android hands us such a request without its body. So a
 * call is two: the statements go through a message port, which carries any
 * length, and a request for `PATH`/number is answered once they have run.
 * The page's own thread takes no part in it: on Joe's phone one statement
 * took it 0.4 to 1 ms and a save of a 100 KB note up to 40, through a
 * JavascriptInterface.
 */
final class NoteDatabase {
    /** Must match src/nativeSql.ts. */
    static final String PATH = "/_note-database/";
    static final String PORT_MESSAGE = "note-database";

    private static final String LOG = "NoteDatabase";
    /** Prepared statements kept, the least recently used closed first. */
    private static final int KEPT_STATEMENTS = 128;
    /** A call nobody answers (its port is gone) gives its thread back after this. */
    private static final long ANSWER_BOUND_SEC = 30;
    // androidx.sqlite's SQLITE_DATA_*.
    private static final int INTEGER = 1;
    private static final int FLOAT = 2;
    private static final int TEXT = 3;
    private static final int BLOB = 4;

    private final File folder;
    /** The one thread that touches the database. */
    private final HandlerThread thread = new HandlerThread("NoteDatabase");
    private final Handler handler;
    /** Per call, by its number: whichever of its two halves arrives first makes it. */
    private final Map<Integer, CompletableFuture<byte[]>> answers = new ConcurrentHashMap<>();
    private final Map<String, SQLiteStatement> statements = new LinkedHashMap<String, SQLiteStatement>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, SQLiteStatement> eldest) {
            if (size() <= KEPT_STATEMENTS) return false;
            eldest.getValue().close();
            return true;
        }
    };
    private SQLiteConnection connection;
    /** Kept: a port nobody holds is closed. */
    private WebMessagePort port;

    NoteDatabase(File folder) {
        this.folder = folder;
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    /**
     * Opens `name` in the app's own storage, making it if need be, in place of the
     * one open before, and sends the page at `origin` the port to it. Main thread.
     */
    void connect(WebView page, Uri origin, String name) {
        if (!name.matches("[a-z][a-z-]*\\.db")) throw new IllegalArgumentException("Not a database name: " + name);
        if (port != null) port.close();
        WebMessagePort[] ends = page.createWebMessageChannel();
        port = ends[0];
        handler.post(() -> {
            answers.clear();
            open(name);
        });
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override
            public void onMessage(WebMessagePort from, WebMessage message) {
                call(message.getData());
            }
        }, handler);
        page.postWebMessage(new WebMessage(PORT_MESSAGE, new WebMessagePort[] { ends[1] }), origin);
    }

    File fileOf(String name) {
        return new File(folder, name);
    }

    /**
     * Puts `file` in the place of the open database `name`, unless that holds a note:
     * the page saw none when it asked, but one can be written while the backup is
     * fetched. False then, and everything is as before; otherwise the page connects
     * anew. Waits; any thread but the database's.
     */
    boolean replaceEmpty(String name, File file) throws Exception {
        CompletableFuture<Boolean> done = new CompletableFuture<>();
        handler.post(() -> {
            try {
                if (connection == null) throw new IOException("The note database is not open");
                try (SQLiteStatement note = connection.prepare("SELECT 1 FROM notes LIMIT 1")) {
                    if (note.step()) {
                        done.complete(false);
                        return;
                    }
                }
                closeDatabase();
                File database = fileOf(name);
                // What belongs to the one before must not be read into this one.
                for (String beside : new String[] { "-wal", "-shm" }) new File(database.getPath() + beside).delete();
                if (!file.renameTo(database)) throw new IOException("The backup could not be put in place");
                done.complete(true);
            } catch (IOException | RuntimeException error) {
                done.completeExceptionally(error);
            }
        });
        return done.get(ANSWER_BOUND_SEC, TimeUnit.SECONDS);
    }

    void close() {
        if (port != null) port.close();
        port = null;
        handler.post(this::closeDatabase);
        thread.quitSafely();
    }

    /** The answer to the call `path` names, once it has run; null for a path that is not ours. Any thread but the database's. */
    WebResourceResponse respond(String path) {
        if (path == null || !path.startsWith(PATH)) return null;
        try {
            int number = Integer.parseInt(path.substring(PATH.length()));
            try {
                byte[] answer = answerTo(number).get(ANSWER_BOUND_SEC, TimeUnit.SECONDS);
                return new WebResourceResponse("application/octet-stream", null, 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(answer));
            } finally {
                answers.remove(number);
            }
        } catch (Exception unanswered) {
            Log.w(LOG, "A call to the note database got no answer", unanswered);
            return new WebResourceResponse("text/plain", null, 504, "No Answer", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private CompletableFuture<byte[]> answerTo(int number) {
        return answers.computeIfAbsent(number, (any) -> new CompletableFuture<>());
    }

    private void open(String name) {
        closeDatabase();
        try {
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No folder for the note database");
            connection = new BundledSQLiteDriver().open(new File(folder, name).getPath());
            // As on the desktop. FULL: a commit is on the disk when it returns.
            for (String pragma : new String[] { "journal_mode = WAL", "foreign_keys = ON", "synchronous = FULL" }) {
                try (SQLiteStatement statement = connection.prepare("PRAGMA " + pragma)) {
                    statement.step();
                }
            }
        } catch (IOException | RuntimeException error) {
            // Every call from here on says that it is not open.
            Log.w(LOG, "The note database did not open", error);
            closeDatabase();
        }
    }

    private void closeDatabase() {
        for (SQLiteStatement statement : statements.values()) statement.close();
        statements.clear();
        if (connection != null) connection.close();
        connection = null;
    }

    /**
     * One call: a line of JSON, `[number, [[sql, values], ...]]`, then the texts of all
     * its values one after another, as they are. A value is null, a number, `{"text": length}`
     * or `{"blob": length}` (base64). The statements run in order until one fails; the
     * answer is the last one's rows, or the failure.
     */
    private void call(String message) {
        int number = -1;
        byte[] answer;
        try {
            int end = message.indexOf('\n');
            JSONArray head = new JSONArray(message.substring(0, end));
            number = head.getInt(0);
            answer = run(head.getJSONArray(1), message, end + 1);
        } catch (JSONException | IOException | RuntimeException error) {
            String text = error.getMessage() == null ? error.toString() : error.getMessage();
            byte[] told = text.getBytes(StandardCharsets.UTF_8);
            answer = new byte[told.length + 1];
            System.arraycopy(told, 0, answer, 1, told.length);
        }
        answerTo(number).complete(answer);
    }

    private byte[] run(JSONArray calls, String message, int textsFrom) throws JSONException, IOException {
        if (connection == null) throw new IllegalStateException("The note database is not open");
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        DataOutputStream out = new DataOutputStream(bytes);
        int at = textsFrom;
        for (int i = 0; i < calls.length(); i++) {
            JSONArray call = calls.getJSONArray(i);
            String sql = call.getString(0);
            SQLiteStatement statement = statements.get(sql);
            if (statement == null) {
                statement = connection.prepare(sql);
                statements.put(sql, statement);
            }
            try {
                at = bind(statement, call.getJSONArray(1), message, at);
                if (i == calls.length() - 1) writeRows(statement, out);
                else while (statement.step()) { }
            } finally {
                // Left as it is, it would hold its read lock and its texts.
                statement.reset();
                statement.clearBindings();
            }
        }
        return bytes.toByteArray();
    }

    /** Where the next statement's texts begin. */
    private static int bind(SQLiteStatement statement, JSONArray values, String message, int textsFrom) throws JSONException {
        int at = textsFrom;
        for (int i = 0; i < values.length(); i++) {
            Object value = values.get(i);
            int place = i + 1;
            if (value == JSONObject.NULL) statement.bindNull(place);
            else if (value instanceof Integer || value instanceof Long) statement.bindLong(place, ((Number) value).longValue());
            else if (value instanceof Number) statement.bindDouble(place, ((Number) value).doubleValue());
            else if (value instanceof JSONObject) {
                JSONObject given = (JSONObject) value;
                boolean isText = given.has("text");
                int end = at + given.getInt(isText ? "text" : "blob");
                String text = message.substring(at, end);
                at = end;
                if (isText) statement.bindText(place, text);
                else statement.bindBlob(place, Base64.decode(text, Base64.DEFAULT));
            } else throw new IllegalArgumentException("Value " + place + " is of no type a database holds");
        }
        return at;
    }

    /**
     * 1, the number of columns, their names, then per row a 1 and its values, then a 0. A name is its
     * length and UTF-8; a value is its kind (0 null, 1 a double, 2 a text, 3 a blob) and what it holds.
     * (A failure is a 0 and its message.) Not JSON, whose writing took most of the time of a long note.
     */
    private static void writeRows(SQLiteStatement statement, DataOutputStream out) throws IOException {
        int columns = statement.getColumnCount();
        out.writeByte(1);
        out.writeInt(columns);
        for (int column = 0; column < columns; column++) writeBytes(out, statement.getColumnName(column).getBytes(StandardCharsets.UTF_8));
        while (statement.step()) {
            out.writeByte(1);
            for (int column = 0; column < columns; column++) {
                switch (statement.getColumnType(column)) {
                    case INTEGER:
                    case FLOAT:
                        out.writeByte(1);
                        out.writeDouble(statement.getDouble(column));
                        break;
                    case TEXT:
                        out.writeByte(2);
                        writeBytes(out, statement.getText(column).getBytes(StandardCharsets.UTF_8));
                        break;
                    case BLOB:
                        out.writeByte(3);
                        writeBytes(out, statement.getBlob(column));
                        break;
                    default:
                        out.writeByte(0);
                }
            }
        }
        out.writeByte(0);
    }

    private static void writeBytes(DataOutputStream out, byte[] bytes) throws IOException {
        out.writeInt(bytes.length);
        out.write(bytes);
    }
}
