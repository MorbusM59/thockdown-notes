package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.os.ParcelFileDescriptor;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.SyncFailedException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The Android side of the page's notes (apps/soundscapes/src/nativeNotes.ts):
 * picking folders and files, listing them, and reading, writing and creating
 * files. The page keeps the list of notes; stored here are the permissions
 * (DocumentGrants, held for NOTES), the drafts of edited notes, and the files
 * that had no folder to go to (createOwnFile).
 */
@CapacitorPlugin(name = "Notes")
public class NotesPlugin extends Plugin {
    /** Far above any text a person writes; past it a file is not a note, and its bytes would fill the bridge. */
    private static final int MAX_NOTE_BYTES = 8 * 1024 * 1024;

    /** The folder of the app's own files, in its storage. */
    private static final String OWN_FILES = "notes";
    /** A draft is two files: what is replaced with every edit, and what is not. */
    private static final String RECORD = ".json";
    private static final String BASE = ".base";

    // One at a time and in the order asked, off the plugin's own thread: a slow provider must not hold up the rest of the app's calls.
    private final ExecutorService work = Executors.newSingleThreadExecutor((task) -> new Thread(task, "NotesWork"));

    @Override
    protected void handleOnDestroy() {
        work.shutdown();
    }

    /** The system's folder picker: `{ uri, name }`, neither when the reader backs out. Reading and changing are asked for at once, or writing would mean picking every folder again. */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        startActivityForResult(call, DocumentPicker.folder(true), "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        List<Uri> picked = DocumentPicker.picked(result);
        JSObject out = new JSObject();
        if (!picked.isEmpty()) {
            Uri tree = picked.get(0);
            Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            out.put("uri", tree.toString());
            out.put("name", DocumentPicker.nameOf(getContext(), root));
        }
        call.resolve(out);
    }

    /** The system's file picker, several files at once: `{ files: [{ uri, name }] }`. */
    @PluginMethod
    public void pickFiles(PluginCall call) {
        // Android knows no type for Markdown on many devices and offers it as plain data; the page keeps what it can show by name.
        String[] types = { "text/*", "application/octet-stream" };
        startActivityForResult(call, DocumentPicker.files(types, true), "filesPicked");
    }

    @ActivityCallback
    private void filesPicked(PluginCall call, ActivityResult result) {
        JSArray files = new JSArray();
        for (Uri file : DocumentPicker.picked(result)) {
            files.put(new JSObject().put("uri", file.toString()).put("name", DocumentPicker.nameOf(getContext(), file)));
        }
        call.resolve(new JSObject().put("files", files));
    }

    /** Keeps the permission for the picked `{ uris }` across restarts: `{ held, leftOut, limit }`, as MusicPlugin.keepSources. */
    @PluginMethod
    public void keepSources(PluginCall call) {
        JSArray uris = call.getArray("uris", new JSArray());
        List<Uri> sources = new ArrayList<>();
        for (int index = 0; index < uris.length(); index += 1) sources.add(Uri.parse(uris.optString(index)));
        JSObject out = new JSObject();
        out.put("leftOut", DocumentGrants.keep(getContext(), DocumentGrants.NOTES, sources, true));
        out.put("held", new JSArray(DocumentGrants.held(getContext(), DocumentGrants.NOTES)));
        out.put("limit", DocumentGrants.LIMIT);
        call.resolve(out);
    }

    /** The notes give a folder or a file up. The file itself is left alone, unless it is the app's own. */
    @PluginMethod
    public void releaseSource(PluginCall call) {
        Uri source = Uri.parse(call.getString("uri", ""));
        if (!"file".equals(source.getScheme())) {
            DocumentGrants.release(getContext(), DocumentGrants.NOTES, source);
            call.resolve();
            return;
        }
        doing(call, "remove the file", () -> {
            File file = new File(source.getPath() == null ? "" : source.getPath());
            if (new File(getContext().getFilesDir(), OWN_FILES).equals(file.getParentFile())) file.delete();
            return new JSObject();
        });
    }

    /**
     * What the folders `{ uri, folders }` (document ids within the tree; none
     * is its root) hold, a list per folder in their order: `{ listings: [{
     * folders: [{ id, name }], files: [{ id, name }] }] }`. Rejects when any
     * of them cannot be read: a folder that cannot be read is not an empty one.
     * With `pictures`, its images are named too.
     */
    @PluginMethod
    public void listFolders(PluginCall call) {
        Uri tree = Uri.parse(call.getString("uri", ""));
        List<String> folders = new ArrayList<>();
        JSArray list = call.getArray("folders", new JSArray());
        for (int index = 0; index < list.length(); index += 1) folders.add(list.optString(index));
        boolean pictures = Boolean.TRUE.equals(call.getBoolean("pictures", false));
        work.execute(() -> {
            try {
                JSArray listings = new JSArray();
                for (List<DocumentTree.Child> children : DocumentTree.children(getContext(), tree, folders)) {
                    if (children == null) throw new IOException("the folder's provider gave no answer");
                    listings.put(listingOf(children, pictures));
                }
                call.resolve(new JSObject().put("listings", listings));
            } catch (Exception error) {
                call.reject("Could not read the folder: " + error);
            }
        });
    }

    private static JSObject listingOf(List<DocumentTree.Child> children, boolean pictures) {
        JSArray folders = new JSArray();
        JSArray files = new JSArray();
        for (DocumentTree.Child child : children) {
            // Pictures, recordings and films are no notes, and a camera's folder holds thousands.
            if (!child.isFolder() && child.mime != null && child.mime.matches(pictures ? "(audio|video)/.*" : "(image|audio|video)/.*")) continue;
            (child.isFolder() ? folders : files).put(new JSObject().put("id", child.id).put("name", child.name));
        }
        return new JSObject().put("folders", folders).put("files", files);
    }

    /** What a file holds, `{ data, version }`: its bytes in base64, and the name of that content. The file is the document `document` of the picked folder `source`, or the picked file `source` itself. */
    @PluginMethod
    public void readFile(PluginCall call) {
        Uri file = fileOf(call);
        doing(call, "read the file", () -> {
            byte[] bytes = read(getContext(), file);
            return new JSObject().put("data", encoded(bytes)).put("version", versionOf(bytes));
        });
    }

    /**
     * Puts `data` in place of what a file holds, if that is still `version`:
     * `{ version }`, the new one. Else nothing is changed, and the answer has
     * what the file holds: `{ found, version }`. The draft `key` holds
     * `record` from then on, in the same step: an app closed right after the
     * write must not take the draft for unfinished.
     */
    @PluginMethod
    public void writeFile(PluginCall call) {
        Uri file = fileOf(call);
        byte[] bytes = decoded(call.getString("data", ""));
        String expected = call.getString("version", "");
        String key = call.getString("key", "");
        String record = call.getString("record", "");
        doing(call, "write the file", () -> {
            byte[] found = read(getContext(), file);
            String version = versionOf(found);
            if (!version.equals(expected)) return new JSObject().put("found", encoded(found)).put("version", version);
            write(file, bytes);
            writeWhole(new File(drafts(), key + RECORD), record.getBytes(StandardCharsets.UTF_8));
            return new JSObject().put("version", versionOf(bytes));
        });
    }

    /** A new file `name` holding `data` in the folder `folder` of the picked folder `source`, or in that itself: `{ id, name }`, another name when that one was taken. */
    @PluginMethod
    public void createFile(PluginCall call) {
        Uri tree = Uri.parse(call.getString("source", ""));
        String folder = call.getString("folder");
        String name = call.getString("name", "");
        byte[] bytes = decoded(call.getString("data", ""));
        doing(call, "create the file", () -> {
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, folder == null ? DocumentsContract.getTreeDocumentId(tree) : folder);
            Uri file = DocumentsContract.createDocument(getContext().getContentResolver(), parent, typeOf(name), name);
            if (file == null) throw new IOException("the folder takes no new files");
            write(file, bytes);
            return named(file, name);
        });
    }

    /** Gives the document `document` of the picked folder `source` the name `name`: `{ id, name }`, as the provider then has them. */
    @PluginMethod
    public void renameFile(PluginCall call) {
        Uri file = fileOf(call);
        String name = call.getString("name", "");
        doing(call, "rename the file", () -> {
            Uri renamed = DocumentsContract.renameDocument(getContext().getContentResolver(), file, name);
            if (renamed == null) throw new IOException("its provider refused");
            return named(renamed, name);
        });
    }

    /**
     * The type Android has for the name's ending, or plain data. With any
     * other, its storage takes the ending for part of the name: it adds one of
     * the type's own, or numbers a taken name behind it ("New note.md (1)").
     */
    private static String typeOf(String name) {
        String known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
        return known == null ? "application/octet-stream" : known;
    }

    private JSObject named(Uri document, String asked) {
        String name = DocumentPicker.nameOf(getContext(), document);
        return new JSObject().put("id", DocumentsContract.getDocumentId(document)).put("name", name.isEmpty() ? asked : name);
    }

    /** A new file `name` holding `data` in the app's own storage: `{ uri, name }`. Read and written as a picked one, until it is released. */
    @PluginMethod
    public void createOwnFile(PluginCall call) {
        String name = call.getString("name", "").replace('/', '_');
        byte[] bytes = decoded(call.getString("data", ""));
        doing(call, "keep the file", () -> {
            File folder = new File(getContext().getFilesDir(), OWN_FILES);
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no folder for it");
            int dot = name.lastIndexOf('.') < 0 ? name.length() : name.lastIndexOf('.');
            File file = new File(folder, name);
            for (int number = 2; file.exists(); number += 1) file = new File(folder, name.substring(0, dot) + " " + number + name.substring(dot));
            writeWhole(file, bytes);
            return new JSObject().put("uri", Uri.fromFile(file).toString()).put("name", file.getName());
        });
    }

    /** Keeps the draft `key` past a restart (src/noteSaving.ts): `record`, replaced each time, and `base` in base64, given the first time. */
    @PluginMethod
    public void keepDraft(PluginCall call) {
        String key = call.getString("key", "");
        String record = call.getString("record", "");
        String base = call.getString("base");
        doing(call, "keep the draft", () -> {
            File folder = drafts();
            // The base first: a record is a draft only with one.
            if (base != null) writeWhole(new File(folder, key + BASE), decoded(base));
            else if (!new File(folder, key + BASE).exists()) throw new IOException("its base is gone");
            writeWhole(new File(folder, key + RECORD), record.getBytes(StandardCharsets.UTF_8));
            return new JSObject();
        });
    }

    /** `{ drafts: [{ key, record, base }] }`. */
    @PluginMethod
    public void listDrafts(PluginCall call) {
        doing(call, "read the drafts", () -> {
            File folder = drafts();
            JSArray drafts = new JSArray();
            String[] names = folder.list();
            for (String name : names == null ? new String[0] : names) {
                if (!name.endsWith(RECORD)) continue;
                String key = name.substring(0, name.length() - RECORD.length());
                File base = new File(folder, key + BASE);
                if (!base.exists()) continue;
                drafts.put(new JSObject()
                    .put("key", key)
                    .put("record", new String(new AtomicFile(new File(folder, name)).readFully(), StandardCharsets.UTF_8))
                    .put("base", encoded(new AtomicFile(base).readFully())));
            }
            return new JSObject().put("drafts", drafts);
        });
    }

    @PluginMethod
    public void dropDraft(PluginCall call) {
        String key = call.getString("key", "");
        doing(call, "drop the draft", () -> {
            new AtomicFile(new File(drafts(), key + RECORD)).delete();
            new AtomicFile(new File(drafts(), key + BASE)).delete();
            return new JSObject();
        });
    }

    private interface Work {
        JSObject run() throws Exception;
    }

    /** `work` in its turn; the call answers with what comes of it. */
    private void doing(PluginCall call, String what, Work work) {
        this.work.execute(() -> {
            try {
                call.resolve(work.run());
            } catch (Exception error) {
                call.reject("Could not " + what + ": " + error);
            }
        });
    }

    private File drafts() throws IOException {
        File folder = new File(getContext().getNoBackupFilesDir(), "note-drafts");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("no folder for the drafts");
        return folder;
    }

    private static Uri fileOf(PluginCall call) {
        Uri source = Uri.parse(call.getString("source", ""));
        String document = call.getString("document");
        return document == null ? source : DocumentsContract.buildDocumentUriUsingTree(source, document);
    }

    private static String encoded(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private static byte[] decoded(String data) {
        return Base64.decode(data, Base64.NO_WRAP);
    }

    private static String versionOf(byte[] bytes) throws NoSuchAlgorithmException {
        return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes), Base64.NO_WRAP);
    }

    /** Writes a file of the app's own so that a cut leaves the old one whole. */
    private static void writeWhole(File file, byte[] bytes) throws IOException {
        AtomicFile whole = new AtomicFile(file);
        FileOutputStream out = whole.startWrite();
        try {
            out.write(bytes);
            whole.finishWrite(out);
        } catch (IOException failed) {
            whole.failWrite(out);
            throw failed;
        }
    }

    /** Writes over a file in place, which is all a provider offers: what a cut leaves is finished from the draft. */
    private void write(Uri file, byte[] bytes) throws IOException {
        try (ParcelFileDescriptor descriptor = getContext().getContentResolver().openFileDescriptor(file, "wt")) {
            if (descriptor == null) throw new FileNotFoundException("the file's provider gave no answer");
            FileOutputStream out = new FileOutputStream(descriptor.getFileDescriptor());
            out.write(bytes);
            try {
                out.getFD().sync();
            } catch (SyncFailedException piped) {
                // A cloud folder's provider takes the bytes through a pipe and keeps them itself.
            }
        }
    }

    private static byte[] read(Context context, Uri file) throws IOException {
        try (InputStream in = context.getContentResolver().openInputStream(file)) {
            if (in == null) throw new FileNotFoundException("the file's provider gave no answer");
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[64 * 1024];
            for (int count = in.read(buffer); count >= 0; count = in.read(buffer)) {
                if (bytes.size() + count > MAX_NOTE_BYTES) throw new IOException("larger than 8 MB");
                bytes.write(buffer, 0, count);
            }
            return bytes.toByteArray();
        }
    }
}
