package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.sqlite.SQLiteConnection;
import androidx.sqlite.SQLiteStatement;
import androidx.sqlite.driver.bundled.BundledSQLiteDriver;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A worker of a REAL WebView runs statements and waits for each answer: that a port
 * can be handed on to a worker, and that a worker's synchronous request reaches the
 * app, is Android's doing and no reading of our code can check it.
 */
@RunWith(AndroidJUnit4.class)
public class NoteDatabaseTest {
    /** src/nativeSql.ts, as far as these tests need it. */
    private static final String CLIENT = "let port, calls = 0;"
        + "const utf8 = new TextDecoder();"
        + "function run(sql, ...values) {"
        + "  const texts = [];"
        + "  const kinds = values.map((v) => typeof v !== 'string' ? v : (texts.push(v), { text: v.length }));"
        + "  port.postMessage(JSON.stringify([++calls, [[sql, kinds]]]) + '\\n' + texts.join(''));"
        + "  const request = new XMLHttpRequest();"
        + "  request.open('GET', 'https://notes.test" + NoteDatabase.PATH + "' + calls, false);"
        + "  request.responseType = 'arraybuffer'; request.send();"
        + "  if (request.status !== 200) throw new Error('status ' + request.status);"
        + "  const buffer = request.response, view = new DataView(buffer); let at = 1;"
        + "  if (view.getUint8(0) === 0) throw new Error(utf8.decode(new Uint8Array(buffer, 1)));"
        + "  const bytes = () => { const n = view.getInt32(at); at += 4 + n; return new Uint8Array(buffer, at - n, n) };"
        + "  const columns = view.getInt32(at); at += 4;"
        + "  for (let i = 0; i < columns; i++) bytes();"
        + "  const rows = [];"
        + "  while (view.getUint8(at++) === 1) { const row = []; for (let i = 0; i < columns; i++) {"
        + "    const kind = view.getUint8(at++);"
        + "    row.push(kind === 1 ? view.getFloat64((at += 8) - 8) : kind === 2 ? utf8.decode(bytes()) : kind === 3 ? [...bytes()] : null) } rows.push(row) }"
        + "  return rows }"
        + "onmessage = ({ data, ports }) => { port = ports[0]; try { postMessage(String(work())) } catch (e) { postMessage('threw ' + e.message) } };";

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final File folder = new File(context.getCacheDir(), "note-database-test");
    private NoteDatabase database;

    @Before
    public void startEmpty() {
        File[] files = folder.listFiles();
        if (files != null) for (File file : files) assertTrue(file.delete());
        database = new NoteDatabase(folder);
    }

    @After
    public void close() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(database::close);
    }

    /** What `work`, a function's body, returns in a worker of a page of its own. */
    @SuppressLint("SetJavaScriptEnabled")
    private String inWorker(String work) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] report = new String[1];
        String[] reached = { "nothing" };
        String page = "<script>const worker = new Worker('/worker.js');"
            + "worker.onmessage = (e) => probe.report(e.data); worker.onerror = (e) => probe.report('failed ' + e.message);"
            + "onmessage = (e) => { if (e.data === '" + NoteDatabase.PORT_MESSAGE + "') { probe.reached('the page has the port'); worker.postMessage('', [e.ports[0]]) } };"
            + "probe.ready()</script>";
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            WebView web = new WebView(context);
            web.getSettings().setJavaScriptEnabled(true);
            web.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void ready() {
                    // Not View.post, which waits for a view to be on a screen, and this one never is.
                    new Handler(Looper.getMainLooper()).post(() -> database.connect(web, Uri.parse("https://notes.test"), "test.db"));
                }

                @JavascriptInterface
                public void reached(String step) {
                    reached[0] = step;
                }

                @JavascriptInterface
                public void report(String text) {
                    report[0] = text;
                    done.countDown();
                }
            }, "probe");
            web.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    String path = request.getUrl().getPath();
                    WebResourceResponse answer = database.respond(path);
                    if (answer != null) return answer;
                    boolean isWorker = "/worker.js".equals(path);
                    String text = isWorker ? CLIENT + "function work() {" + work + "}" : page;
                    return new WebResourceResponse(isWorker ? "text/javascript" : "text/html", "utf-8", new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
                }
            });
            web.loadUrl("https://notes.test/");
        });
        boolean answered = done.await(60, TimeUnit.SECONDS);
        assertTrue("the worker never answered; reached: " + reached[0], answered);
        return report[0];
    }

    @Test
    public void everyKindOfValueComesBackAsItWas() throws Exception {
        assertEquals("true", inWorker("const text = 'Zeile\\n\\t\"\\u00e9\" \\u6f22 \\ud83c\\udf89 \\u2028 end\\n'.repeat(100000);"
            + "run('CREATE TABLE t (a, b, c, d)');"
            + "run('INSERT INTO t VALUES (?, ?, ?, ?)', text, 2 ** 40, 0.1, null);"
            + "const [row] = run(\"SELECT a, b, c, d, x'00ff' FROM t\");"
            + "return row[0] === text && row[1] === 2 ** 40 && row[2] === 0.1 && row[3] === null && String(row[4]) === '0,255'"));
    }

    @Test
    public void aRollbackTakesEverythingBackAndACommitOutlivesTheConnection() throws Exception {
        assertEquals("0", inWorker("run('CREATE TABLE t (a)'); run('BEGIN'); run('INSERT INTO t VALUES (1)'); run('ROLLBACK');"
            + "const kept = run('SELECT count(*) FROM t'); run('BEGIN'); run('INSERT INTO t VALUES (1)'); run('COMMIT'); return kept"));
        // Another page, as after the system took the first one's process: it connects anew.
        assertEquals("1", inWorker("return run('SELECT count(*) FROM t')"));
    }

    /** A backup is fetched while the page goes on, and a note may be written meanwhile. */
    @Test
    public void aBackupTakesThePlaceOfADatabaseWithoutNotesOnly() throws Exception {
        File backup = new File(folder, "backup");
        try (SQLiteConnection connection = new BundledSQLiteDriver().open(backup.getPath())) {
            for (String sql : new String[] { "CREATE TABLE notes (id)", "INSERT INTO notes VALUES ('backed up')" }) try (SQLiteStatement statement = connection.prepare(sql)) { statement.step(); }
        }
        inWorker("run('CREATE TABLE notes (id)'); run('INSERT INTO notes VALUES (?)', 'new'); return 0");
        assertFalse(database.replaceEmpty("test.db", backup));
        assertEquals("new", inWorker("const there = run('SELECT id FROM notes'); run('DELETE FROM notes'); return there"));
        assertTrue(database.replaceEmpty("test.db", backup));
        assertEquals("backed up", inWorker("return run('SELECT id FROM notes')"));
    }

    @Test
    public void aStatementThatFailsSaysSoAndTheNextOneRuns() throws Exception {
        assertEquals("true 2", inWorker("run('CREATE TABLE t (a UNIQUE)'); run('INSERT INTO t VALUES (?)', 'x'); let failures = 0;"
            + "for (const sql of ['INSERT INTO t VALUES (?)', 'SELECT nothing, ?']) try { run(sql, 'x') } catch (e) { if (e.message.length > 5) failures++ }"
            + "run('INSERT INTO t VALUES (?)', 'y'); return (failures === 2) + ' ' + run('SELECT count(*) FROM t')"));
    }
}
