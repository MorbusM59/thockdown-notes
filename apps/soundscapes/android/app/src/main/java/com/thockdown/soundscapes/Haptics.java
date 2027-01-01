package com.thockdown.soundscapes;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

/**
 * A tap of the phone's vibration motor, for the page (HapticsPlugin) and for a
 * press on the thumb keyboard (KeySoundsPlugin).
 *
 * Which tap a phone can make is asked of its motor. The best are the maker's
 * own short pulses (composition primitives, Android 11 and later), which take
 * a strength; without them it is one pulse of a length and an amplitude; and
 * a motor that knows only on and off is given a longer pulse for a stronger
 * tap. The app has a strength of its own for them, so they are not played as
 * touch feedback: Android's switch for that would silence them unseen.
 *
 * Asking for one waits for Android's own service, which may be busy, so it is
 * done on a thread of its own: whoever plays a tap waits for nothing.
 */
final class Haptics {
    private static final Handler THREAD = startThread();

    private final Vibrator vibrator;

    private static Handler startThread() {
        HandlerThread thread = new HandlerThread("Haptics", Process.THREAD_PRIORITY_URGENT_DISPLAY);
        thread.start();
        return new Handler(thread.getLooper());
    }

    Haptics(Context context) {
        vibrator = Build.VERSION.SDK_INT >= 31
            ? ((VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE)).getDefaultVibrator()
            : (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }

    /** `feel` is soft, tick or click, `strength` 0 to 1; null where nothing is to be felt. */
    VibrationEffect effect(String feel, float strength) {
        strength = Math.min(1f, strength);
        if (strength <= 0f || vibrator == null || !vibrator.hasVibrator()) return null;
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

    void play(VibrationEffect effect) {
        if (effect == null) return;
        // One still waiting is late already, and would only be felt with this one.
        THREAD.removeCallbacksAndMessages(null);
        THREAD.post(() -> vibrate(effect));
    }

    private void vibrate(VibrationEffect effect) {
        if (Build.VERSION.SDK_INT >= 33) {
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_MEDIA));
        } else {
            vibrator.vibrate(effect, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        }
    }
}
