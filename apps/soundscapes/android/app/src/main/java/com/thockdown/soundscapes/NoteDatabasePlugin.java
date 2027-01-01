package com.thockdown.soundscapes;

import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.Date;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Gives the page the note database's port (NoteDatabase), which it hands to its worker, and has its backups made and fetched (NoteBackups). */
@CapacitorPlugin(name = "NoteDatabase")
public class NoteDatabasePlugin extends Plugin {
    /** What MusicFileServer, which sees the page's requests, asks for a call's answer. */
    static volatile NoteDatabase current;
    private NoteDatabase database;
    /** One at a time: two backups at once would each find the other's unfinished. */
    private final ExecutorService work = Executors.newSingleThreadExecutor((task) -> new Thread(task, "NoteBackups"));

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

    /** Copies the database `name` to "Backup" in the picked folder `folder`: `{ others }`, whether that holds copies of another one. */
    @PluginMethod
    public void backUp(PluginCall call) {
        String name = call.getString("name", "");
        Uri folder = Uri.parse(call.getString("folder", ""));
        work.execute(() -> {
            try {
                boolean others = NoteBackups.backUp(database.fileOf(name), new BackupFolder(getContext(), folder), database.fileOf("backup.tmp"), new Date());
                call.resolve(new JSObject().put("others", others));
            } catch (Exception error) {
                call.reject("Could not back the notes up: " + error);
            }
        });
    }

    /** Puts the newest copy in "Backup" of the picked folder `folder` in the place of the database `name`: `{ restored }`, the time in its name, none when there is none or the database has notes by now. Every connection to it is over when there is one. */
    @PluginMethod
    public void restore(PluginCall call) {
        String name = call.getString("name", "");
        Uri folder = Uri.parse(call.getString("folder", ""));
        work.execute(() -> {
            try {
                File fetched = database.fileOf("restore.tmp");
                String newest = NoteBackups.fetchNewest(database.fileOf(name), new BackupFolder(getContext(), folder), fetched);
                boolean restored = newest != null && database.replaceEmpty(name, fetched);
                fetched.delete();
                call.resolve(restored ? new JSObject().put("restored", NoteBackups.timeIn(newest)) : new JSObject());
            } catch (Exception error) {
                call.reject("Could not restore the notes: " + error);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        work.shutdown();
        if (current == database) current = null;
        database.close();
    }
}
