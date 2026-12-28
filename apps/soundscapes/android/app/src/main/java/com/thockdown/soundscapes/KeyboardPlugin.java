package com.thockdown.soundscapes;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The Android side of src/composedCharacters.ts. */
@CapacitorPlugin(name = "Keyboard")
public class KeyboardPlugin extends Plugin {

    /** Whether characters typed with two keys are put together here: while a text that is no text field has the keyboard. */
    @PluginMethod
    public void compose(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> activity.setDeadKeys(on ? new DeadKeys((characters) -> notifyListeners("composed", new JSObject().put("characters", characters))) : null));
        call.resolve();
    }
}
