package com.thockdown.soundscapes;

import android.graphics.Rect;
import android.os.Build;
import android.view.MotionEvent;
import android.view.View;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The Android side of src/nativeKeySounds.ts: the keystroke sounds' player
 * (KeySounds), and the thumb keyboard's presses, heard and felt as Android
 * reports the touch (`touched`, from MainActivity) rather than once the page
 * has got round to it. The page still types; it says beforehand where its keys
 * are and what each sounds like next (`arm`, `setVoice`).
 */
@CapacitorPlugin(name = "KeySounds")
public class KeySoundsPlugin extends Plugin {
    private KeySounds sounds;
    private Haptics haptics;
    private StallWatch stalls;
    /** The keyboard on screen, or null. */
    private volatile ThumbBoard board;
    /** Screen pixels to one of the page's. */
    private volatile double pixelRatio = 1;

    @Override
    public void load() {
        sounds = KeySounds.get(getContext());
        haptics = new Haptics(getContext());
        stalls = new StallWatch(KeySounds.LOG);
    }

    @Override
    protected void handleOnStart() {
        sounds.setInFront(true);
    }

    @Override
    protected void handleOnStop() {
        sounds.setInFront(false);
    }

    /** Every touch of the window, before the page has it (main thread). */
    void touched(MotionEvent event) {
        ThumbBoard at = board;
        if (at == null) return;
        int action = event.getActionMasked();
        if (action != MotionEvent.ACTION_DOWN && action != MotionEvent.ACTION_POINTER_DOWN) return;
        // A mouse types with its first button alone.
        if ((event.getButtonState() & ~MotionEvent.BUTTON_PRIMARY) != 0) return;
        View page = getBridge().getWebView();
        int[] origin = new int[2];
        page.getLocationInWindow(origin);
        int finger = event.getActionIndex();
        double scale = pixelRatio * page.getScaleX();
        int key = at.keyAt((event.getX(finger) - origin[0]) / scale, (event.getY(finger) - origin[1]) / scale);
        if (key < 0) return;
        float[] voice = at.voices.get(key);
        if (voice != null) sounds.play(voice, event.getEventTime() * 1_000_000L);
        haptics.play(at.feel);
        stalls.pressed();
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void setOn(PluginCall call) throws JSONException {
        List<String> samples = new ArrayList<>();
        JSArray given = call.getArray("samples");
        for (int i = 0; i < given.length(); i++) samples.add(given.getString(i));
        sounds.setOn(call.getBoolean("on", false), samples);
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void setVolume(PluginCall call) {
        sounds.setVolume(call.getFloat("gain", 0f));
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void setReverb(PluginCall call) {
        sounds.setReverb(call.getFloat("strength", 0f), call.getFloat("space", 0f));
    }

    /** A sound no landing thumb makes: Backspace again while it is held. */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void play(PluginCall call) throws JSONException {
        sounds.play(voice(call.getArray("voice")), 0);
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void arm(PluginCall call) throws JSONException {
        JSArray given = call.getArray("keys");
        ThumbBoard.Key[] keys = new ThumbBoard.Key[given.length()];
        float[][] voices = new float[keys.length][];
        for (int i = 0; i < keys.length; i++) {
            JSONObject key = given.getJSONObject(i);
            keys[i] = new ThumbBoard.Key(key.getDouble("x"), key.getDouble("y"), key.getDouble("stretch"), key.getDouble("touch"), key.getBoolean("slides"));
            voices[i] = voice(key.optJSONArray("voice"));
        }
        JSObject feel = call.getObject("haptics");
        pixelRatio = call.getDouble("pixelRatio", 1.0);
        board = new ThumbBoard(call.getDouble("left", 0.0), call.getDouble("top", 0.0), call.getDouble("width", 1.0), call.getDouble("height", 0.0), keys, voices,
            haptics.effect(feel.getString("feel"), (float) feel.getDouble("strength")));
        keepSlides(board);
    }

    /** Leaves the slides on `at`'s keys to the page, where Android would go back; null for none. */
    private void keepSlides(ThumbBoard at) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        List<Rect> kept = new ArrayList<>();
        double scale = pixelRatio;
        if (at != null) for (double[] key : at.slidesAtTheSides()) kept.add(new Rect((int) (key[0] * scale), (int) (key[1] * scale), (int) Math.ceil(key[2] * scale), (int) Math.ceil(key[3] * scale)));
        View page = getBridge().getWebView();
        page.post(() -> page.setSystemGestureExclusionRects(kept));
    }

    /** The next voice of one key of the board armed last. */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void setVoice(PluginCall call) throws JSONException {
        ThumbBoard at = board;
        int key = call.getInt("key", -1);
        if (at != null && key >= 0 && key < at.voices.length()) at.voices.set(key, voice(call.getArray("voice", null)));
    }

    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void disarm(PluginCall call) {
        board = null;
        keepSlides(null);
    }

    @PluginMethod
    public void report(PluginCall call) {
        sounds.report((stream, presses) -> call.resolve(new JSObject().put("stream", stream).put("presses", presses)));
    }

    private static float[] voice(JSONArray numbers) throws JSONException {
        if (numbers == null) return null;
        float[] voice = new float[numbers.length()];
        for (int i = 0; i < voice.length; i++) voice[i] = (float) numbers.getDouble(i);
        return voice;
    }
}
