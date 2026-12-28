package com.thockdown.soundscapes;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The system's folder and file pickers (the Storage Access Framework), for
 * the music and the notes alike. A pick grants the app that folder tree or
 * file and nothing else, so it needs no storage permission; it lasts past a
 * restart only once it is kept (DocumentGrants).
 */
final class DocumentPicker {
    private DocumentPicker() {}

    static Intent folder(boolean writable) {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(grants(writable));
    }

    /** Several files at once, of the `types` (MIME) the picker offers. */
    static Intent files(String[] types, boolean writable) {
        return new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, types)
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            .addFlags(grants(writable));
    }

    private static int grants(boolean writable) {
        int read = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION;
        return writable ? read | Intent.FLAG_GRANT_WRITE_URI_PERMISSION : read;
    }

    /** What was picked, in the picker's order; empty when the reader backs out. */
    static List<Uri> picked(ActivityResult result) {
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) return Collections.emptyList();
        List<Uri> picked = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int index = 0; index < clip.getItemCount(); index += 1) picked.add(clip.getItemAt(index).getUri());
        } else if (data.getData() != null) {
            picked.add(data.getData());
        }
        return picked;
    }

    /** A document's file name, "" when the provider gives none. */
    static String nameOf(Context context, Uri document) {
        try (Cursor cursor = context.getContentResolver().query(document, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                return name == null ? "" : name;
            }
        } catch (RuntimeException unreadable) {
            // No name: the page falls back on the document's id.
        }
        return "";
    }
}
