package com.thockdown.soundscapes;

import android.app.Application;
import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import androidx.car.app.connection.CarConnection;
import org.json.JSONException;
import org.json.JSONObject;

/** Projection belongs to the phone process, not to an individual media browser binding. */
public final class SoundkeeperApplication extends Application {
    static final String PHONE = "home:phone";
    private CarConnection connection;

    @Override public void onCreate() {
        super.onCreate();
        connection = new CarConnection(this);
        connection.getType().observeForever(this::connectionChanged);
    }

    /** Whether a car shows the app (Android Auto): the phone's own settings are put aside exactly that long (connectionChanged). */
    static boolean isInCar(Context context) {
        return storage(context).contains(PHONE);
    }

    private static SharedPreferences storage(Context context) {
        return context.getSharedPreferences("listening", MODE_PRIVATE);
    }

    static JSONObject phonePreset(Context context) throws JSONException {
        String saved = storage(context).getString(PHONE, null);
        return saved == null ? null : new JSONObject(saved);
    }

    private void connectionChanged(Integer type) {
        if (type == null) return;
        SharedPreferences store = storage(this);
        boolean projected = type == CarConnection.CONNECTION_TYPE_PROJECTION;
        if (getPackageName().endsWith(".dev")) {
            Log.i("SoundkeeperBrowse", "projection=" + projected + " storedPhone=" + store.contains(PHONE));
        }
        // Ordinary phone launches and duplicate callbacks need no audio initialization.
        if (projected == store.contains(PHONE)) return;
        Transport.request(this, Transport.Source.SYSTEM, Transport.Intent.RESTORE, "phone settings", () -> {
            try {
                String before = store.getString(PHONE, null);
                String after = PhonePreset.transition(projected, before, () -> snapshot(this),
                    saved -> applyPreset(this, saved, false));
                if (java.util.Objects.equals(before, after)) return;
                store.edit().putString(PHONE, after).apply();
                SoundscapePlaybackService.phonePresetChanged();
                if (getPackageName().endsWith(".dev")) {
                    Log.i("SoundkeeperBrowse", projected ? "phone snapshot captured" : "phone settings restored");
                }
            } catch (JSONException invalid) {
                Log.w("Soundkeeper", "Cannot update phone preset", invalid);
            }
        });
    }

    static JSONObject snapshot(Context context) throws JSONException {
        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        PlaybackOptions levels = PlaybackOptions.get(context);
        return ListeningPresets.snapshot(music.selection(), music.stageId(),
            soundscape.selectedScene(), levels.percent(music.listenerGain()), levels.percent(soundscape.listenerGain()),
            music.channelOn(), soundscape.channelOn());
    }

    /**
     * A preset recalled, as ONE CHANGE: the channels, then the songs and the
     * soundstage together (MusicSession.recall), the volumes and the
     * soundscape, and only then the page is told. Telling it first, with the
     * whole library as text, kept the sound waiting for most of a second.
     */
    // Runs inside a Transport request (TransportContractTest).
    static void applyPreset(Context context, JSONObject settings, boolean play) throws JSONException {
        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        boolean musicOn = settings.getBoolean("musicOn");
        music.setChannel(musicOn, false);
        soundscape.setChannel(settings.getBoolean("sceneOn"), true);
        Runnable tellPage = music.recall(ListeningPresets.selection(settings), settings.getString("stage"), play && musicOn);
        PlaybackOptions levels = PlaybackOptions.get(context);
        int volume = settings.getInt("music");
        int ambience = settings.getInt("ambience");
        music.setVolume(levels.gains[volume]);
        soundscape.setListenerGain(levels.gains[ambience]);
        if (play) {
            soundscape.restoreScene(settings.getString("scene"));
            if (musicOn) music.startHome(true, () -> {});
        } else {
            soundscape.restorePhoneScene(settings.getString("scene"));
        }
        tellPage.run();
        music.carSetting("music", volume);
        music.carSetting("ambience", ambience);
    }
}
