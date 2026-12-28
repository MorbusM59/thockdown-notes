package com.thockdown.soundscapes;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** Walking a picked folder, for the music and the notes alike. */
final class DocumentTree {
    private DocumentTree() {}

    /**
     * How many folders are listed, or files read, at once. Both are round
     * trips to the documents provider (listing a folder, opening a file) that
     * spend most of their time waiting rather than computing, so several at a
     * time on separate threads divide the wall time by up to this much.
     */
    private static final int PARALLEL = 8;
    private static final ExecutorService WORKERS = Executors.newFixedThreadPool(PARALLEL, (task) -> {
        Thread thread = new Thread(task, "DocumentTreeWork");
        thread.setDaemon(true);
        return thread;
    });

    interface ItemWork<T, R> {
        R apply(T item) throws Exception;
    }

    /** `work` for each of `items`, PARALLEL at a time, the results in the items' order. */
    static <T, R> List<R> eachInParallel(List<T> items, ItemWork<T, R> work) throws Exception {
        List<Future<R>> futures = new ArrayList<>(items.size());
        for (T item : items) futures.add(WORKERS.submit(() -> work.apply(item)));
        List<R> results = new ArrayList<>(items.size());
        for (Future<R> future : futures) {
            try {
                results.add(future.get());
            } catch (ExecutionException failed) {
                Throwable cause = failed.getCause();
                throw cause instanceof Exception ? (Exception) cause : failed;
            }
        }
        return results;
    }

    /** A file or folder in a tree. `id` is its document id, `name` its file name ("" when the provider gives none). */
    static final class Child {
        final String id;
        final String mime;
        final String name;

        Child(String id, String mime, String name) {
            this.id = id;
            this.mime = mime;
            this.name = name;
        }

        boolean isFolder() {
            return DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
        }

        Uri uriIn(Uri tree) {
            return DocumentsContract.buildDocumentUriUsingTree(tree, id);
        }
    }

    /**
     * What the folders `folderIds` (document ids within `tree`; none means
     * the tree's own root) hold, one list per folder: one step of a walk,
     * which the PAGE takes, so that it can show a count growing while a large
     * tree is listed. Null in place of a folder the provider gave no answer
     * for (it is gone, or can no longer be read), which is not an empty one.
     */
    static List<List<Child>> children(Context context, Uri tree, List<String> folderIds) throws Exception {
        List<String> parents = folderIds.isEmpty()
            ? Collections.singletonList(DocumentsContract.getTreeDocumentId(tree))
            : folderIds;
        return eachInParallel(parents, (parent) -> childrenOf(context, tree, parent));
    }

    /** One query to the documents provider; null when it gives no answer. */
    private static List<Child> childrenOf(Context context, Uri tree, String parent) {
        String[] columns = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        };
        List<Child> children = new ArrayList<>();
        Uri query = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent);
        try (Cursor cursor = context.getContentResolver().query(query, columns, null, null, null)) {
            if (cursor == null) return null;
            while (cursor.moveToNext()) {
                String name = cursor.getString(2);
                children.add(new Child(cursor.getString(0), cursor.getString(1), name == null ? "" : name));
            }
        }
        return children;
    }
}
