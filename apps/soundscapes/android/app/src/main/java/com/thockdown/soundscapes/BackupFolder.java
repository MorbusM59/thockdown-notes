package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.SyncFailedException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The folder "Backup" in a folder the reader picked, made when something is first
 * put into it; or the picked folder itself, where that is a "Backup" with copies in
 * it, which is what a reader looking for them finds.
 */
final class BackupFolder implements NoteBackups.Place {
    private static final String NAME = "Backup";

    private final Context context;
    private final Uri tree;

    BackupFolder(Context context, Uri tree) {
        this.context = context;
        this.tree = tree;
    }

    @Override
    public List<String> names() throws Exception {
        List<String> names = new ArrayList<>();
        for (DocumentTree.Child file : files()) names.add(file.name);
        return names;
    }

    @Override
    public void put(String name, File from) throws Exception {
        String folder = folder();
        Uri parent = folder != null ? inTree(folder)
            : DocumentsContract.createDocument(context.getContentResolver(), inTree(DocumentsContract.getTreeDocumentId(tree)), DocumentsContract.Document.MIME_TYPE_DIR, NAME);
        Uri file = parent == null ? null : DocumentsContract.createDocument(context.getContentResolver(), parent, "application/octet-stream", name);
        if (file == null) throw new IOException("the folder takes no new files");
        try (InputStream in = new FileInputStream(from); ParcelFileDescriptor descriptor = context.getContentResolver().openFileDescriptor(file, "wt")) {
            if (descriptor == null) throw new FileNotFoundException("the folder's provider gave no answer");
            FileOutputStream out = new FileOutputStream(descriptor.getFileDescriptor());
            copy(in, out);
            try {
                out.getFD().sync();
            } catch (SyncFailedException piped) {
                // A cloud folder's provider takes the bytes through a pipe and keeps them itself.
            }
        }
    }

    @Override
    public void get(String name, File into) throws Exception {
        try (InputStream in = context.getContentResolver().openInputStream(uriOf(name)); FileOutputStream out = new FileOutputStream(into)) {
            if (in == null) throw new FileNotFoundException("the folder's provider gave no answer");
            copy(in, out);
            out.getFD().sync();
        }
    }

    @Override
    public void rename(String name, String to) throws Exception {
        if (DocumentsContract.renameDocument(context.getContentResolver(), uriOf(name), to) == null) throw new IOException("the folder renames no files");
    }

    @Override
    public void delete(String name) throws Exception {
        DocumentsContract.deleteDocument(context.getContentResolver(), uriOf(name));
    }

    private Uri uriOf(String name) throws Exception {
        for (DocumentTree.Child file : files()) if (file.name.equals(name)) return inTree(file.id);
        throw new FileNotFoundException(name);
    }

    private Uri inTree(String id) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, id);
    }

    /** Null when there is none yet. */
    private String folder() throws Exception {
        String picked = DocumentsContract.getTreeDocumentId(tree);
        List<DocumentTree.Child> children = childrenOf(picked);
        if (NAME.equalsIgnoreCase(DocumentPicker.nameOf(context, inTree(picked)))) {
            for (DocumentTree.Child child : children) if (!child.isFolder() && NoteBackups.isCopy(child.name)) return picked;
        }
        for (DocumentTree.Child child : children) {
            if (child.isFolder() && child.name.equalsIgnoreCase(NAME)) return child.id;
        }
        return null;
    }

    private List<DocumentTree.Child> files() throws Exception {
        String folder = folder();
        return folder == null ? Collections.emptyList() : childrenOf(folder);
    }

    private List<DocumentTree.Child> childrenOf(String folder) throws Exception {
        List<DocumentTree.Child> children = DocumentTree.children(context, tree, Collections.singletonList(folder)).get(0);
        if (children == null) throw new IOException("the folder's provider gave no answer");
        return children;
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        for (int count = in.read(buffer); count >= 0; count = in.read(buffer)) out.write(buffer, 0, count);
    }
}
