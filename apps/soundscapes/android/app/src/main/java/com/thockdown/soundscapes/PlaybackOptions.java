package com.thockdown.soundscapes;

import android.content.Context;
import java.io.InputStream;
import java.util.Scanner;
import org.json.JSONArray;
import org.json.JSONObject;

/** Values exported by writeFactoryLibrary.ts from the same functions as the phone UI. */
final class PlaybackOptions {
    private static PlaybackOptions instance;
    final JSONArray stages;
    final int[] seconds;
    final double[] fades;
    final float[] gains;

    static synchronized PlaybackOptions get(Context context) {
        if (instance == null) {
            try (InputStream stream = context.getAssets().open("playback-options.json");
                 Scanner scanner = new Scanner(stream, "UTF-8")) {
                instance = new PlaybackOptions(new JSONObject(scanner.useDelimiter("\\A").next()));
            } catch (Exception error) {
                throw new IllegalStateException("Missing or invalid playback-options.json", error);
            }
        }
        return instance;
    }

    PlaybackOptions(JSONObject data) throws org.json.JSONException {
        stages = data.getJSONArray("stages");
        JSONArray timers = data.getJSONArray("timers");
        seconds = new int[timers.length()];
        fades = new double[timers.length()];
        for (int i = 0; i < seconds.length; i++) {
            seconds[i] = timers.getJSONObject(i).getInt("seconds");
            fades[i] = timers.getJSONObject(i).getDouble("fade");
        }
        gains = new float[101];
        for (int i = 0; i < gains.length; i++) gains[i] = (float) data.getJSONArray("gains").getDouble(i);
    }

    int percent(float gain) {
        int closest = 0;
        for (int i = 1; i < gains.length; i++) {
            if (Math.abs(gains[i] - gain) < Math.abs(gains[closest] - gain)) closest = i;
        }
        return closest;
    }

    int timerIndex(int duration) {
        int closest = 0;
        for (int i = 1; i < seconds.length; i++) {
            if (Math.abs(seconds[i] - duration) < Math.abs(seconds[closest] - duration)) closest = i;
        }
        return closest;
    }
}
