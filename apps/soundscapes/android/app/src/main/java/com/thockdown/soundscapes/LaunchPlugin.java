package com.thockdown.soundscapes;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The Android side of src/launchHandover.ts: the page's one report that its
 * first themed frame is on screen, which is what releases the launch overlay
 * (MainActivity). Nothing else decides when the overlay goes, so the reader
 * never sees the page before it has its colours and its layout.
 *
 * It also carries where the app was opened TO (MainActivity.LAUNCH_TARGET,
 * from the home-screen widget): kept until the page takes it, since a cold
 * start delivers it before the page exists, and announced as a "target"
 * event to a page already running.
 */
@CapacitorPlugin(name = "Launch")
public class LaunchPlugin extends Plugin {
    private static LaunchPlugin instance;
    private static String pendingTarget;

    @Override
    public void load() {
        instance = this;
    }

    /** Where the app was opened to: kept for takeTarget, and announced to a page that is listening. */
    static void deliver(String target) {
        pendingTarget = target;
        LaunchPlugin plugin = instance;
        if (plugin != null) plugin.notifyListeners("target", new JSObject().put("target", target));
    }

    /** The launch target not yet taken (`{ target }`, null for none), taken once. */
    @PluginMethod
    public void takeTarget(PluginCall call) {
        String target = pendingTarget;
        pendingTarget = null;
        call.resolve(new JSObject().put("target", target));
    }

    @PluginMethod
    public void ready(PluginCall call) {
        ((MainActivity) getActivity()).releaseLaunchOverlay();
        call.resolve();
    }
}
