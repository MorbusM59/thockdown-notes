package com.thockdown.soundscapes;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The Android side of src/haptics.ts: one tap of the phone's vibration motor.
 *
 * Which tap a phone can make is asked of its motor. The best are the maker's
 * own short pulses (composition primitives, Android 11 and later), which take
 * a strength; without them it is one pulse of a length and an amplitude; and
 * a motor that knows only on and off is given a longer pulse for a stronger
 * tap. All are played as touch feedback, so Android's own setting for that
 * applies: turned off there, nothing is felt here.
 */
@CapacitorPlugin(name = "Haptics")
public class HapticsPlugin extends Plugin {
    private Vibrator vibrator;

    @Override
    public void load() {
        vibrator = Build.VERSION.SDK_INT >= 31
            ? ((VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE)).getDefaultVibrator()
            : (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
    }

    /** `feel` is soft, tick or click; `strength` above 0 and up to 1. No answer: a press waits for nothing. */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void tap(PluginCall call) {
        float strength = Math.max(0f, Math.min(1f, call.getFloat("strength", 0f)));
        if (strength <= 0f || vibrator == null || !vibrator.hasVibrator()) return;
        VibrationEffect effect = effect(call.getString("feel", "click"), strength);
        if (Build.VERSION.SDK_INT >= 33) {
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        } else {
            vibrator.vibrate(effect, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        }
    }

    private VibrationEffect effect(String feel, float strength) {
        if (Build.VERSION.SDK_INT >= 30) {
            int primitive = "click".equals(feel) ? VibrationEffect.Composition.PRIMITIVE_CLICK
                : "soft".equals(feel) && Build.VERSION.SDK_INT >= 31 ? VibrationEffect.Composition.PRIMITIVE_LOW_TICK
                : VibrationEffect.Composition.PRIMITIVE_TICK;
            if (vibrator.areAllPrimitivesSupported(primitive)) {
                return VibrationEffect.startComposition().addPrimitive(primitive, strength).compose();
            }
        }
        int millis = "click".equals(feel) ? 20 : "tick".equals(feel) ? 12 : 8;
        if (vibrator.hasAmplitudeControl()) return VibrationEffect.createOneShot(millis, Math.max(1, Math.round(255 * strength)));
        return VibrationEffect.createOneShot(Math.max(1, Math.round(2 * millis * strength)), VibrationEffect.DEFAULT_AMPLITUDE);
    }
}
