package com.thockdown.soundscapes;

import android.content.Context;
import android.media.AudioManager;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * THE KEYSTROKE SOUNDS' PLAYER (cpp/keySoundStream.h): an output of its own,
 * as fast as the phone has one, beside the music's, which is made seconds
 * ahead. It is open while the keys are to be heard and the app is in front,
 * and closed otherwise.
 *
 * WHERE IT PLAYS: where the music does if that is the speaker or a cable, and
 * on the phone's own speaker while the music goes somewhere a click would
 * arrive late (Bluetooth, HDMI, a hearing aid).
 *
 * One per process. Everything slow, opening included, happens on its own
 * thread; `play` is called as a thumb lands and only leaves a note for the
 * audio thread.
 */
final class KeySounds {
    private static final String LOG = "ThockdownKeys";
    private static final ExecutorService THREAD = Executors.newSingleThreadExecutor((task) -> new Thread(task, "KeySounds"));

    private static KeySounds shared;

    private final Context context;
    private final AudioConnection connection;
    /** The native player, 0 until its samples are loaded. */
    private volatile long player = 0;
    // On THREAD only.
    private boolean on = false;
    private boolean inFront = true;
    private boolean broken = false;
    private float volume = 1;
    private float reverb = 0;
    private float space = 0;

    static synchronized KeySounds get(Context context) {
        if (shared == null) shared = new KeySounds(context.getApplicationContext());
        return shared;
    }

    private KeySounds(Context context) {
        this.context = context;
        connection = AudioConnection.get(context);
        connection.addListener(() -> THREAD.execute(this::apply));
    }

    /** `samples` are the page's own addresses of them, in the order voices count them by. */
    void setOn(boolean wanted, List<String> samples) {
        THREAD.execute(() -> {
            on = wanted;
            if (on && player == 0 && !broken) load(samples);
            apply();
        });
    }

    void setInFront(boolean front) {
        THREAD.execute(() -> {
            inFront = front;
            apply();
        });
    }

    void setVolume(float gain) {
        THREAD.execute(() -> {
            volume = gain;
            if (player != 0) nativeSetVolume(player, gain);
        });
    }

    void setReverb(float strength, float room) {
        THREAD.execute(() -> {
            reverb = strength;
            space = room;
            if (player != 0) nativeSetReverb(player, strength, room);
        });
    }

    /** `voice` as src/nativeKeySounds.ts writes it; `pressedNanos` is when the thumb landed (System.nanoTime's clock), 0 if none did. */
    void play(float[] voice, long pressedNanos) {
        long at = player;
        if (at != 0) nativePlay(at, voice, pressedNanos);
    }

    interface Report {
        void is(String stream, String presses);
    }

    /** What the output is, and a line for each press since the last report. */
    void report(Report report) {
        THREAD.execute(() -> report.is(player == 0 ? "not loaded" : nativeDescribe(player), player == 0 ? "" : nativeTakePresses(player)));
    }

    private void apply() {
        if (player == 0) return;
        AudioConnection.Output output = on && inFront ? output() : null;
        if (output == null) nativeClose(player);
        else nativeOpen(player, output.id);
    }

    private AudioConnection.Output output() {
        AudioConnection.Output active = connection.active();
        if (active != null && "wired".equals(active.kind)) return active;
        for (AudioConnection.Output output : connection.outputs()) if ("speaker".equals(output.kind)) return output;
        return null;
    }

    private void load(List<String> samples) {
        try {
            System.loadLibrary("keysounds");
            String rate = ((AudioManager) context.getSystemService(Context.AUDIO_SERVICE)).getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE);
            long loading = nativeCreate(rate == null ? 48000 : Integer.parseInt(rate));
            for (String sample : samples) {
                if (nativeAddSample(loading, bytes(sample)) < 0) throw new IOException("not a sample: " + sample);
            }
            nativeSetVolume(loading, volume);
            nativeSetReverb(loading, reverb, space);
            player = loading;
        } catch (IOException | RuntimeException | UnsatisfiedLinkError e) {
            // Typing goes on without its sounds; trying again would fail the same way.
            broken = true;
            Log.e(LOG, "no key sounds", e);
        }
    }

    /** One of the page's files: small ones are written into the page itself, the rest are the app's assets. */
    private byte[] bytes(String address) throws IOException {
        if (address.startsWith("data:")) return Base64.decode(address.substring(address.indexOf(',') + 1), Base64.DEFAULT);
        try (InputStream in = context.getAssets().open("public" + Uri.parse(address).getPath())) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] block = new byte[16384];
            for (int read; (read = in.read(block)) > 0; ) out.write(block, 0, read);
            return out.toByteArray();
        }
    }

    private static native long nativeCreate(int sampleRate);
    private static native int nativeAddSample(long player, byte[] wav);
    private static native void nativeOpen(long player, int device);
    private static native void nativeClose(long player);
    private static native void nativeSetVolume(long player, float gain);
    private static native void nativeSetReverb(long player, float strength, float space);
    private static native void nativePlay(long player, float[] voice, long pressedNanos);
    private static native String nativeDescribe(long player);
    private static native String nativeTakePresses(long player);
}
