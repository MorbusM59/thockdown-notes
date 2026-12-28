package com.thockdown.soundscapes;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The Android side of src/clipboard.ts. The page's own navigator.clipboard may
 * not read in a WebView at all, and may not write out of a hold (a timer, and
 * no gesture to it).
 */
@CapacitorPlugin(name = "Clipboard")
public class ClipboardPlugin extends Plugin {

    private ClipboardManager clipboard() {
        return (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
    }

    /** Its text as `text`, empty where it holds none. */
    @PluginMethod
    public void read(PluginCall call) {
        try {
            ClipData clip = clipboard().getPrimaryClip();
            CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).coerceToText(getContext());
            call.resolve(new JSObject().put("text", text == null ? "" : text.toString()));
        } catch (RuntimeException error) {
            // A file another app put there is read from that app, which may fail in any way it likes.
            call.reject("The clipboard could not be read", error);
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        try {
            clipboard().setPrimaryClip(ClipData.newPlainText("Thockdown", call.getString("text", "")));
            call.resolve();
        } catch (RuntimeException error) {
            // A text too large for Android to hand from one app to another.
            call.reject("The clipboard did not take the text", error);
        }
    }
}
