package com.thockdown.soundscapes;

import android.content.Context;
import android.content.res.Configuration;
import android.hardware.input.InputManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.InputDevice;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The Android side of src/connectedKeyboard.ts. */
@CapacitorPlugin(name = "Keyboard")
public class KeyboardPlugin extends Plugin implements InputManager.InputDeviceListener {
    private InputManager devices;
    private boolean connected;

    @Override
    public void load() {
        devices = (InputManager) getContext().getSystemService(Context.INPUT_SERVICE);
        connected = findKeyboard();
        devices.registerInputDeviceListener(this, new Handler(Looper.getMainLooper()));
    }

    @Override
    protected void handleOnDestroy() {
        devices.unregisterInputDeviceListener(this);
    }

    @Override
    public void onInputDeviceAdded(int id) {
        look();
    }

    @Override
    public void onInputDeviceRemoved(int id) {
        look();
    }

    @Override
    public void onInputDeviceChanged(int id) {
        look();
    }

    /** Below API 29 the configuration tells of a keyboard, and may follow the device. */
    @Override
    protected void handleOnConfigurationChanged(Configuration now) {
        look();
    }

    private void look() {
        boolean now = findKeyboard();
        if (now == connected) return;
        connected = now;
        notifyListeners("connected", new JSObject().put("connected", now));
    }

    /** Whether a keyboard with letters is attached. Buttons on a headset or the phone itself are keyboards to Android too, but have none. */
    private boolean findKeyboard() {
        for (int id : devices.getInputDeviceIds()) {
            InputDevice device = devices.getInputDevice(id);
            if (device == null || device.isVirtual() || device.getKeyboardType() != InputDevice.KEYBOARD_TYPE_ALPHABETIC) continue;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? device.isExternal() : getContext().getResources().getConfiguration().keyboard == Configuration.KEYBOARD_QWERTY) return true;
        }
        return false;
    }

    @PluginMethod
    public void isConnected(PluginCall call) {
        call.resolve(new JSObject().put("connected", findKeyboard()));
    }

    /** Whether characters typed with two keys are put together here: while a text that is no text field has the keyboard. */
    @PluginMethod
    public void compose(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> activity.setDeadKeys(on ? new DeadKeys((characters) -> notifyListeners("composed", new JSObject().put("characters", characters))) : null));
        call.resolve();
    }
}
