package com.thockdown.soundscapes;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The Android side of src/display.ts: the x n mode (MainActivity's
 * applyDisplayScale), whether the page has the whole screen, whether the screen
 * is on its side, and whether it stays on. The visualizer's orientation is the page's own (packages/interaction/screenFrame.ts).
 */
@CapacitorPlugin(name = "Display")
public class DisplayPlugin extends Plugin {

    @PluginMethod
    public void setMode(PluginCall call) {
        Boolean fullScreen = call.getBoolean("fullScreen");
        Integer scale = call.getInt("scale");
        if (fullScreen == null || scale == null || scale < MainActivity.MIN_DISPLAY_SCALE || scale > MainActivity.MAX_DISPLAY_SCALE) {
            call.reject("fullScreen must be true or false, scale a whole number from " + MainActivity.MIN_DISPLAY_SCALE + " to " + MainActivity.MAX_DISPLAY_SCALE);
            return;
        }
        MainActivity activity = (MainActivity) getActivity();
        activity.setMode(fullScreen, scale, call.getBoolean("landscape", false), (width) -> call.resolve(applied(activity, width)));
    }

    /** The page has rendered for the WebView's new size: the screen's cover goes (MainActivity.revealDisplay). */
    @PluginMethod
    public void ready(PluginCall call) {
        ((MainActivity) getActivity()).revealDisplay();
        call.resolve();
    }

    /** Whether the screen stays on although nobody touches it, while the app is in front. */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        ((MainActivity) getActivity()).keepAwake(call.getBoolean("on", false));
        call.resolve();
    }

    /** The radius of the screen's own corners (MainActivity.screenCornerPx). */
    @PluginMethod
    public void screenCorner(PluginCall call) {
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> call.resolve(new JSObject().put("radius", activity.screenCornerPx())));
    }

    /** What a change of mode did: the x n mode now, the WebView's new width in pixels, -1 when nothing changed, and the height of the navigation bar, hidden or not. */
    private static JSObject applied(MainActivity activity, int width) {
        JSObject result = new JSObject();
        result.put("scale", activity.appliedScale());
        result.put("width", width);
        result.put("navigationBarPx", activity.navigationBarPx());
        return result;
    }
}
