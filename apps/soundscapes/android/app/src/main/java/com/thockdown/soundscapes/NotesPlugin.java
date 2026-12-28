package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The Android side of the page's notes (apps/soundscapes/src/nativeNotes.ts):
 * picking folders and files, listing them and reading a file. The page keeps
 * the list of notes; nothing here is stored but the permissions
 * (DocumentGrants, held for NOTES).
 */
@CapacitorPlugin(name = "Notes")
public class NotesPlugin extends Plugin {
    /** Far above any text a person writes; past it a file is not a note, and its bytes would fill the bridge. */
    private static final int MAX_NOTE_BYTES = 8 * 1024 * 1024;

    // One at a time, off the plugin's own thread: a slow provider must not hold up the rest of the app's calls.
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

    /** The notes give a folder or a file up. The file itself is left alone. */
    @PluginMethod
    public void releaseSource(PluginCall call) {
        DocumentGrants.release(getContext(), DocumentGrants.NOTES, Uri.parse(call.getString("uri", "")));
        call.resolve();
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

    /** The bytes of a file, `{ data }` in base64: the document `document` of the picked folder `source`, or the picked file `source` itself. */
    @PluginMethod
    public void readFile(PluginCall call) {
        Uri source = Uri.parse(call.getString("source", ""));
        String document = call.getString("document");
        Uri file = document == null ? source : DocumentsContract.buildDocumentUriUsingTree(source, document);
        work.execute(() -> {
            try {
                call.resolve(new JSObject().put("data", Base64.encodeToString(read(getContext(), file), Base64.NO_WRAP)));
            } catch (Exception error) {
                call.reject("Could not read the file: " + error);
            }
        });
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
