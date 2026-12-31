package com.thockdown.soundscapes;

import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/** Gives the page the note database's port (NoteDatabase), which it hands to its worker. */
@CapacitorPlugin(name = "NoteDatabase")
public class NoteDatabasePlugin extends Plugin {
    /** What MusicFileServer, which sees the page's requests, asks for a call's answer. */
    static volatile NoteDatabase current;
    private NoteDatabase database;

    @Override
    public void load() {
        database = new NoteDatabase(new File(getContext().getFilesDir(), "notes"));
        current = database;
    }

    /** Opens the database `name`; the port arrives as a message to the window. */
    @PluginMethod
    public void connect(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            try {
                database.connect(getBridge().getWebView(), Uri.parse(getBridge().getLocalUrl()), call.getString("name", ""));
                call.resolve();
            } catch (RuntimeException error) {
                call.reject("The note database could not be reached", error);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (current == database) current = null;
        database.close();
    }
}
