package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.annotation.SuppressLint;
import android.content.Context;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The note database keeps exactly what the page gave it, through a real WebView and the app's own SQLite. */
@RunWith(AndroidJUnit4.class)
public class NoteDatabaseTest {
    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final File folder = new File(context.getCacheDir(), "note-database-test");
    private NoteDatabase database;

    @Before
    public void openEmpty() {
        removeFiles();
        database = new NoteDatabase(folder);
        assertEquals("", database.open("test.db"));
    }

    @After
    public void removeFiles() {
        if (database != null) database.close();
        File[] files = folder.listFiles();
        if (files != null) for (File file : files) assertTrue(file.delete());
    }

    private JSONObject run(String sql, Object... values) throws Exception {
        JSONArray given = new JSONArray();
        for (Object value : values) given.put(value);
        JSONObject answer = new JSONObject(database.run(sql, given.toString()));
        assertTrue(answer.optString("error"), answer.isNull("error"));
        return answer;
    }

    private long count() throws Exception {
        return run("SELECT count(*) FROM t").getJSONArray("rows").getJSONArray(0).getLong(0);
    }

    @Test
    public void everyKindOfValueComesBackAsItWas() throws Exception {
        run("CREATE TABLE t (a, b, c, d, e)");
        String text = "Zeile\n\t\"é\" 漢字 🎉 \u2028 \\ end";
        JSONObject blob = new JSONObject().put("blob", "AAEC/w==");
        run("INSERT INTO t VALUES (?, ?, ?, ?, ?)", text, 1L << 40, 0.1, JSONObject.NULL, blob);
        JSONArray row = run("SELECT * FROM t").getJSONArray("rows").getJSONArray(0);
        assertEquals(text, row.getString(0));
        assertEquals(1L << 40, row.getLong(1));
        assertEquals(0.1, row.getDouble(2), 0);
        assertTrue(row.isNull(3));
        assertEquals("AAEC/w==", row.getJSONObject(4).getString("blob"));
    }

    @Test
    public void aRollbackTakesEverythingBackAndACommitOutlivesTheConnection() throws Exception {
        run("CREATE TABLE t (a)");
        run("BEGIN");
        run("INSERT INTO t VALUES (1)");
        run("ROLLBACK");
        assertEquals(0, count());
        run("BEGIN");
        run("INSERT INTO t VALUES (1)");
        run("COMMIT");
        database.flush();
        assertEquals("", database.open("test.db"));
        assertEquals(1, count());
    }

    @Test
    public void aStatementThatFailsSaysSoAndTheNextOneRuns() throws Exception {
        run("CREATE TABLE t (a UNIQUE)");
        run("INSERT INTO t VALUES (?)", "x");
        assertNotNull(new JSONObject(database.run("INSERT INTO t VALUES (?)", "[\"x\"]")).getString("error"));
        assertNotNull(new JSONObject(database.run("SELECT nothing", "[]")).getString("error"));
        run("INSERT INTO t VALUES (?)", "y");
        assertEquals(2, count());
    }

    @SuppressLint({ "SetJavaScriptEnabled", "AddJavascriptInterface" })
    @Test
    public void aPageGetsItsAnswersAtOnce() throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] report = new String[1];
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            WebView page = new WebView(context);
            page.getSettings().setJavaScriptEnabled(true);
            page.addJavascriptInterface(database, NoteDatabasePlugin.PAGE_NAME);
            page.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void say(String text) {
                    report[0] = text;
                    done.countDown();
                }
            }, "report");
            page.loadDataWithBaseURL("https://localhost/", "<script>"
                + "const db = window." + NoteDatabasePlugin.PAGE_NAME + ";"
                + "const run = (sql, ...values) => JSON.parse(db.run(sql, JSON.stringify(values)));"
                + "run('CREATE TABLE t (a)');"
                + "const text = 'line of a note, \\u6f22 \\ud83c\\udf89\\n'.repeat(10000);"
                + "run('INSERT INTO t VALUES (?)', text);"
                + "const same = run('SELECT a FROM t').rows[0][0] === text;"
                + "const from = performance.now();"
                + "for (let i = 0; i < 1000; i++) run('SELECT 1');"
                + "report.say(same + ' ' + ((performance.now() - from) / 1000).toFixed(3) + ' ms a call');"
                + "</script>", "text/html", "utf-8", null);
        });
        assertTrue("the page never answered", done.await(60, TimeUnit.SECONDS));
        Log.i("NoteDatabaseTest", report[0]);
        assertTrue(report[0], report[0].startsWith("true "));
    }
}
