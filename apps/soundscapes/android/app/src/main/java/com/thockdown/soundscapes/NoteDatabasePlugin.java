package com.thockdown.soundscapes;

import android.annotation.SuppressLint;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Hands the page the note database (NoteDatabase) as `window.ThockdownNoteDatabase`.
 * Not as plugin methods: those answer later, and the page needs its answers at once.
 * No other page can reach it, since the app shows only its own and has no network.
 */
@CapacitorPlugin(name = "NoteDatabase")
public class NoteDatabasePlugin extends Plugin {
    static final String PAGE_NAME = "ThockdownNoteDatabase";
    private NoteDatabase database;

    /** Before the page is loaded, which is when a page is given what is added here. */
    @SuppressLint("JavascriptInterface")
    @Override
    public void load() {
        database = new NoteDatabase(new File(getContext().getFilesDir(), "notes"));
        getBridge().getWebView().addJavascriptInterface(database, PAGE_NAME);
    }

    @Override
    protected void handleOnDestroy() {
        database.close();
    }
}
