package com.thockdown.soundscapes;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The Android side of src/haptics.ts: one tap of the phone's vibration motor (Haptics). */
@CapacitorPlugin(name = "Haptics")
public class HapticsPlugin extends Plugin {
    private Haptics haptics;

    @Override
    public void load() {
        haptics = new Haptics(getContext());
    }

    /** `feel` is soft, tick or click; `strength` 0 to 1. No answer: a press waits for nothing. */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void tap(PluginCall call) {
        haptics.play(haptics.effect(call.getString("feel", "click"), call.getFloat("strength", 0f)));
    }
}
