package com.thockdown.soundscapes;

import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.SyncFailedException;

/** New folders and files in a folder the reader picked, for what is sent to the library and exported. */
final class NewFiles {
    /** Behind the name of a file that is not all there yet. No program takes such a file for a text or a picture. */
    private static final String PART = ".part";

    private NewFiles() {}

    /** The document of a new folder `name` in the folder `parent` of `tree`, null being the tree's own; Android names it otherwise when that name is taken. */
    static String folder(Context context, Uri tree, String parent, String name) throws IOException {
        Uri folder = DocumentsContract.createDocument(context.getContentResolver(), inTree(tree, parent), DocumentsContract.Document.MIME_TYPE_DIR, name);
        if (folder == null) throw new IOException("the folder takes no new ones");
        return DocumentsContract.getDocumentId(folder);
    }

    /**
     * A new file `name` holding `bytes`, there whole or not at all: written under
     * another name and only then given its own, so that an app closed in the
     * middle leaves no file that looks finished. Fails when the name is taken.
     */
    static void file(Context context, Uri tree, String folder, String name, byte[] bytes) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        // Of plain data: with any other type Android takes the ending for part of the name, and adds one of the type's own.
        Uri file = DocumentsContract.createDocument(resolver, inTree(tree, folder), "application/octet-stream", name + PART);
        if (file == null) throw new IOException("the folder takes no new files");
        try {
            write(resolver, file, bytes);
            Uri named = DocumentsContract.renameDocument(resolver, file, name);
            if (named == null) throw new IOException("the folder renames no files");
            file = named;
            String given = DocumentPicker.nameOf(context, file);
            if (!name.equals(given)) throw new IOException("it would be named " + given);
        } catch (Exception error) {
            try {
                DocumentsContract.deleteDocument(resolver, file);
            } catch (Exception left) {
                // It stays under a name nothing reads.
            }
            throw error instanceof IOException ? (IOException) error : new IOException(error);
        }
    }

    private static Uri inTree(Uri tree, String folder) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, folder == null ? DocumentsContract.getTreeDocumentId(tree) : folder);
    }

    private static void write(ContentResolver resolver, Uri file, byte[] bytes) throws IOException {
        try (ParcelFileDescriptor descriptor = resolver.openFileDescriptor(file, "wt")) {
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
}
