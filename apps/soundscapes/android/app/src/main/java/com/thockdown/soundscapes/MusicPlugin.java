package com.thockdown.soundscapes;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * The Android side of the page's music (apps/soundscapes/src/nativeMusic.ts):
 * picking and scanning music folders (MusicFolders), the library's stored
 * documents and the playback, all in MusicSession, which outlives this
 * plugin (it goes with the activity). It forwards the page's calls and
 * passes the session's reports back as events while it exists:
 * `heard` ({ songId, seconds, frame, sampleRate, playing }), `spectrum`
 * ({ batches }, JSON text) and `failure` ({ message }); and plays the beat
 * delay calibration's loop (CalibrationLoop), reporting `loopHeard`.
 */
@CapacitorPlugin(name = "Music")
public class MusicPlugin extends Plugin {
    private MusicSession session;

    @PluginMethod
    public void takeCarSettings(PluginCall call) {
        JSObject result = new JSObject();
        try {
            session.takeCarSettings(result);
            call.resolve(result);
        } catch (org.json.JSONException error) {
            call.reject("Cannot read playback settings", error);
        }
    }

    /**
     * The listening presets the car saves and recalls (ListeningPresets), for
     * the phone dock's preset row (Dashboard.tsx): resolves `{ presets }`, one
     * per slot, each `{ id, settings }` or null for an empty slot, and
     * `active`, the slot whose settings are the current ones, or -1.
     */
    @PluginMethod
    public void listeningPresets(PluginCall call) {
        try {
            call.resolve(listeningPresetsResult());
        } catch (org.json.JSONException error) {
            call.reject("Cannot read the listening presets", error);
        }
    }

    private JSObject listeningPresetsResult() throws org.json.JSONException {
        ListeningPresets presets = ListeningPresets.load(getContext());
        JSArray list = new JSArray();
        for (int i = 0; i < ListeningPresets.SLOTS; i++) {
            list.put(presets.filled(i) ? new JSONObject().put("id", presets.id(i)).put("settings", presets.settings(i)) : JSONObject.NULL);
        }
        JSObject result = new JSObject();
        result.put("presets", list);
        result.put("active", presets.match(SoundkeeperApplication.snapshot(getContext())));
        return result;
    }

    /** Selects the preset `id` as the phone does on the car's return: what plays changes, nothing starts. */
    @PluginMethod
    public void recallListeningPreset(PluginCall call) {
        String id = call.getString("id", "");
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.RESTORE, "listening preset", () -> {
            try {
                JSONObject settings = ListeningPresets.load(getContext()).find(id);
                if (settings != null) SoundkeeperApplication.applyPreset(getContext(), settings, false);
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot apply listening preset", invalid);
            }
        });
        SoundscapePlaybackService.listeningPresetsChanged();
        call.resolve();
    }

    /** Writes the current settings to slot `index`; resolves as `listeningPresets`. */
    @PluginMethod
    public void writeListeningPreset(PluginCall call) {
        int index = call.getInt("index", -1);
        try {
            ListeningPresets presets = ListeningPresets.load(getContext());
            presets.write(index, SoundkeeperApplication.snapshot(getContext()));
            presets.persist(getContext());
            SoundscapePlaybackService.listeningPresetsChanged();
            call.resolve(listeningPresetsResult());
        } catch (org.json.JSONException error) {
            call.reject("Cannot write the listening preset", error);
        }
    }

    private final MusicSession.Listener listener = new MusicSession.Listener() {
        @Override public void onCarSetting(String key, int value) {
            JSObject data = new JSObject();
            data.put(key, value);
            notifyListeners("carSetting", data, true);
        }

        @Override
        public void onHeard(Integer songId, double seconds, long frame, int sampleRate, boolean playing, boolean audible, long heardNanos) {
            JSObject data = new JSObject();
            data.put("heardNanos", heardNanos);
            data.put("sentNanos", System.nanoTime());
            data.put("songId", songId);
            data.put("seconds", seconds);
            data.put("frame", frame);
            data.put("sampleRate", sampleRate);
            data.put("playing", playing);
            data.put("audible", audible);
            notifyListeners("heard", data);
        }

        @Override
        public void onSpectrum(String batchesJson) {
            JSObject data = new JSObject();
            data.put("batches", batchesJson);
            notifyListeners("spectrum", data);
        }

        @Override
        public void onFailure(String message, Integer unopenedSong) {
            JSObject data = new JSObject();
            data.put("message", message);
            if (unopenedSong != null) data.put("unopenedSong", unopenedSong.intValue());
            notifyListeners("failure", data);
        }

        @Override
        public void onStage(String id) {
            JSObject data = new JSObject();
            data.put("id", id);
            // Retained: the page is paused while the car steps, and reads it on its return.
            notifyListeners("stage", data, true);
        }

        @Override
        public void onCatalog(String catalogJson) {
            JSObject data = new JSObject();
            data.put("catalog", catalogJson);
            // Retained, as a stage: the car changes the sets with the page paused.
            notifyListeners("catalog", data, true);
        }

        @Override
        public void onSelection(String selectionJson) {
            JSObject data = new JSObject();
            data.put("selection", selectionJson);
            // The catalog's own event, so the two kinds of change reach the page in the order they were made.
            notifyListeners("catalog", data, true);
        }

        @Override
        public void onChannel(boolean on) {
            JSObject data = new JSObject();
            data.put("on", on);
            // Retained, as a catalog: the car switches the channel with the page paused.
            notifyListeners("channel", data, true);
        }

        @Override
        public void onRotation(String rotationJson) {
            JSObject data = new JSObject();
            data.put("rotation", rotationJson);
            // Retained, as a catalog: the car steps songs with the page paused.
            notifyListeners("rotation", data, true);
        }
    };

    /** The delay calibration's loop while it plays (CalibrationLoop), or null. */
    private CalibrationLoop loop = null;

    @Override
    public void load() {
        session = MusicSession.get(getContext());
        session.setListener(listener);
        // A line added to the playback log: the Debugging section reads it only when told.
        PlaybackLog.setListener(() -> notifyListeners("playbackLogged", new JSObject()));
    }

    /** The app was left: its page, paused in the background, could not stop the loop. Coming back, a page still running it plays it again (nativeBeatLoop.ts). */
    @Override
    protected void handleOnStop() {
        synchronized (loopLock) {
            stopped = true;
            stopLoopNow();
        }
    }

    @Override
    protected void handleOnStart() {
        synchronized (loopLock) {
            stopped = false;
        }
    }

    /** The app is not on screen: no loop starts, one the page was still decoding as it was left included. */
    private boolean stopped = false;
    /** Holds `loop` and `stopped`: the page's calls and the app's coming and going are different threads. */
    private final Object loopLock = new Object();

    @Override
    protected void handleOnDestroy() {
        session.setListener(null);
        PlaybackLog.setListener(null);
        stopLoopNow();
    }

    /** The system's folder picker; resolves `{ uri, held }`, without `uri` when the reader backs out. */
    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "folderPicked");
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        Uri tree = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        JSObject out = new JSObject();
        if (tree != null) out.put("uri", tree.toString());
        out.put("held", heldSources());
        call.resolve(out);
    }

    /**
     * The system's file picker, several audio files at once; resolves
     * `{ files: [{ uri, name }], held }`, `files` empty when the reader backs
     * out. Like `pickFolder` it keeps nothing: the page says which picks need
     * a permission of their own (`keepSources`), given the sources already
     * `held`.
     */
    @PluginMethod
    public void pickFiles(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // Android knows no audio type for APE, WavPack, DSD and others, and offers them as plain data; the page keeps
        // the files whose name is a format the app plays.
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "audio/*", "application/ogg", "application/octet-stream" });
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "filesPicked");
    }

    @ActivityCallback
    private void filesPicked(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        List<Uri> picked = new ArrayList<>();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int index = 0; index < clip.getItemCount(); index += 1) picked.add(clip.getItemAt(index).getUri());
            } else if (data.getData() != null) {
                picked.add(data.getData());
            }
        }
        JSArray files = new JSArray();
        for (Uri file : picked) {
            JSObject entry = new JSObject();
            entry.put("uri", file.toString());
            entry.put("name", displayNameOf(file));
            files.put(entry);
        }
        JSObject out = new JSObject();
        out.put("files", files);
        out.put("held", heldSources());
        call.resolve(out);
    }

    /** How many read grants the system keeps for one app (Android's UriGrantsManagerService: 512 since Android 11, 128 before). */
    private static final int GRANTS_KEPT = android.os.Build.VERSION.SDK_INT >= 30 ? 512 : 128;

    /**
     * Keep the permission for the picked folders and files `{ uris }` across
     * restarts, so their songs still play then; resolves `{ held, leftOut,
     * limit }`, `held` all the app may read now. The system keeps at most `GRANTS_KEPT` grants per app and drops
     * the OLDEST to make room for one more, without saying so: a source past
     * that is left out rather than take the permission of songs added before
     * it, and counted, for the page to tell the reader.
     */
    @PluginMethod
    public void keepSources(PluginCall call) {
        JSArray uris = call.getArray("uris", new JSArray());
        int leftOut = 0;
        for (int index = 0; index < uris.length(); index += 1) {
            Uri source = Uri.parse(uris.optString(index));
            if (!roomForGrant(source)) {
                leftOut += 1;
                continue;
            }
            try {
                getContext().getContentResolver().takePersistableUriPermission(source, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (SecurityException notOffered) {
                PlaybackLog.add("source picked: its provider offers no lasting permission");
            }
        }
        if (leftOut > 0) PlaybackLog.add("sources picked: " + leftOut + " left out, the system keeps no more than " + GRANTS_KEPT + " permissions");
        JSObject out = new JSObject();
        out.put("held", heldSources());
        out.put("leftOut", leftOut);
        out.put("limit", GRANTS_KEPT);
        call.resolve(out);
    }

    /** The folders and files the app may read now, as the page writes them. */
    private JSArray heldSources() {
        JSArray held = new JSArray();
        for (android.content.UriPermission grant : getContext().getContentResolver().getPersistedUriPermissions()) {
            if (grant.isReadPermission()) held.put(grant.getUri().toString());
        }
        return held;
    }

    /** Whether a grant for `source` can be kept without the system dropping an older one: it is held already, or there is room. */
    private boolean roomForGrant(Uri source) {
        java.util.List<android.content.UriPermission> held = getContext().getContentResolver().getPersistedUriPermissions();
        for (android.content.UriPermission grant : held) if (grant.getUri().equals(source)) return true;
        return held.size() < GRANTS_KEPT;
    }

    /** A document's file name, "" when the provider gives none. */
    private String displayNameOf(Uri document) {
        try (Cursor cursor = getContext().getContentResolver().query(document, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                return name == null ? "" : name;
            }
        } catch (RuntimeException unreadable) {
            // No name: the page falls back on the document's id.
        }
        return "";
    }

    /** Give a folder or a file up: its grant is released. */
    @PluginMethod
    public void releaseFolder(PluginCall call) {
        try {
            getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(call.getString("uri", "")), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (RuntimeException notHeld) {
            // Nothing held for it: already released.
        }
        call.resolve();
    }

    /** MusicFolders.listFolders, off the plugin's thread: `{ uri, folders: [ids] }` to `{ folders, paths }`. */
    @PluginMethod
    public void listFolders(PluginCall call) {
        Uri tree = Uri.parse(call.getString("uri", ""));
        List<String> folders = new ArrayList<>();
        JSArray list = call.getArray("folders", new JSArray());
        for (int index = 0; index < list.length(); index += 1) folders.add(list.optString(index));
        new Thread(() -> {
            try {
                call.resolve(JSObject.fromJSONObject(MusicFolders.listFolders(getContext(), tree, folders)));
            } catch (Exception error) {
                call.reject("Could not read the folder: " + error);
            }
        }, "MusicFolderList").start();
    }

    /**
     * MusicFolders.readSongs, off the plugin's thread: `{ reads: [{ path,
     * offset, length }], close: [paths] }` to `{ results: [{ size, data }] }`,
     * the songs in `close` closed after the reads.
     */
    @PluginMethod
    public void readSongRanges(PluginCall call) {
        JSArray list = call.getArray("reads", new JSArray());
        List<MusicFolders.SongRead> reads = new ArrayList<>();
        for (int index = 0; index < list.length(); index += 1) {
            JSONObject read = list.optJSONObject(index);
            if (read == null) continue;
            reads.add(new MusicFolders.SongRead(read.optString("path"), read.optLong("offset"), read.optInt("length")));
        }
        JSArray closeList = call.getArray("close", new JSArray());
        List<String> close = new ArrayList<>();
        for (int index = 0; index < closeList.length(); index += 1) close.add(closeList.optString(index));
        new Thread(() -> {
            try {
                JSONObject results = new JSONObject().put("results", MusicFolders.readSongs(getContext(), reads));
                MusicFolders.closeSongs(close);
                call.resolve(JSObject.fromJSONObject(results));
            } catch (Exception error) {
                call.reject("Could not read the songs: " + error);
            }
        }, "MusicSongRead").start();
    }

    /** `{ paths }`: the songs the page has finished reading, closed; no `paths` closes every song held. */
    @PluginMethod
    public void closeSongs(PluginCall call) {
        JSArray list = call.getArray("paths");
        List<String> paths = null;
        if (list != null) {
            paths = new ArrayList<>();
            for (int index = 0; index < list.length(); index += 1) paths.add(list.optString(index));
        }
        MusicFolders.closeSongs(paths);
        call.resolve();
    }

    /** The library's two documents as stored: `{ catalog, rotation }`, each JSON text. */
    @PluginMethod
    public void getLibrary(PluginCall call) {
        JSObject out = new JSObject();
        out.put("catalog", session.catalog());
        out.put("rotation", session.rotation());
        call.resolve(out);
    }

    /** `{ catalog }`: the page's whole catalog, as JSON text. */
    @PluginMethod
    public void setCatalog(PluginCall call) {
        session.setCatalog(call.getString("catalog", ""));
        call.resolve();
    }

    /** `{ change }`: what the page changed in the catalog since it last wrote it (musicLibrary.ts's CatalogChange), as JSON text. */
    @PluginMethod
    public void changeCatalog(PluginCall call) {
        try {
            session.changeCatalog(call.getString("change", ""));
            call.resolve();
        } catch (org.json.JSONException unreadable) {
            call.reject("Could not change the catalog: " + unreadable);
        }
    }

    /** `{ stage }`: play (or carry on) with this soundstage, a MusicStage as JSON text. */
    @PluginMethod
    public void play(PluginCall call) {
        String stage = call.getString("stage", "");
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.PLAY, "music", () -> session.play(stage));
        call.resolve();
    }

    /** `{ stage }`: the soundstage, heard at once if music plays. */
    @PluginMethod
    public void setStageCycle(PluginCall call) {
        try {
            JSArray ids = call.getArray("ids", new JSArray());
            JSArray stages = call.getArray("stages", new JSArray());
            JSArray names = call.getArray("names", new JSArray());
            String[] idList = new String[Math.min(ids.length(), stages.length())];
            String[] stageList = new String[idList.length];
            String[] nameList = new String[idList.length];
            for (int index = 0; index < idList.length; index += 1) {
                idList[index] = ids.getString(index);
                stageList[index] = stages.getString(index);
                nameList[index] = index < names.length() ? names.getString(index) : "";
            }
            session.setStageCycle(idList, stageList, nameList, call.getString("activeId", ""), call.getString("activeName", ""));
            call.resolve();
        } catch (org.json.JSONException unreadable) {
            call.reject("Unreadable stage cycle");
        }
    }

    @PluginMethod
    public void setStage(PluginCall call) {
        String stage = call.getString("stage", "");
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.SETTING, "soundstage", () -> session.setStage(stage));
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.PAUSE, "music", session::pause);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.STOP, "music", session::stop);
        call.resolve();
    }

    @PluginMethod
    public void skip(PluginCall call) {
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.STEP_SONG, "+1", session::skip);
        call.resolve();
    }

    /** `{ direction }`: the previous (-1) or next (1) song of the pool's ring, from the song playing. */
    @PluginMethod
    public void jump(PluginCall call) {
        int direction = call.getInt("direction", 1) < 0 ? -1 : 1;
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.STEP_SONG, (direction > 0 ? "+1" : "-1") + " jump", () -> session.jump(direction));
        call.resolve();
    }

    /** `{ songId, picked }`: play this song now, chosen from the list; `picked` as MusicSession.choose. */
    @PluginMethod
    public void choose(PluginCall call) {
        int songId = call.getInt("songId", -1);
        boolean picked = call.getBoolean("picked", true);
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.PICK_SONG, String.valueOf(songId), () -> session.choose(songId, picked));
        call.resolve();
    }

    /** `{ seconds }`: go to this time in the song heard. */
    @PluginMethod
    public void seek(PluginCall call) {
        double seconds = call.getDouble("seconds", 0.0);
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.SEEK, String.valueOf(seconds), () -> session.seek(seconds));
        call.resolve();
    }

    /** `{ bands }`: the visualizer's spectrum in this many log bands, sent as `spectrum` events; 0 stops it. */
    @PluginMethod
    public void setSpectrum(PluginCall call) {
        session.setSpectrum(call.getInt("bands", 0));
        call.resolve();
    }

    /** `{ on }`: the music channel in or out of the mix; out, the music pauses and nothing starts it (MusicSession.setChannel). */
    @PluginMethod
    public void setChannel(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.CHANNEL, "music " + on, () -> session.setChannel(on));
        call.resolve();
    }

    /** `{ volume }`: 0..1 as a gain (the page applies the app's volume curve). */
    @PluginMethod
    public void setVolume(PluginCall call) {
        float volume = call.getFloat("volume", 1f);
        Transport.request(getContext(), Transport.Source.APP, Transport.Intent.SETTING, "music volume", () -> session.setVolume(volume));
        call.resolve();
    }

    /** The output's sample rate: the delay calibration's loop is decoded at it. */
    @PluginMethod
    public void getOutputRate(PluginCall call) {
        JSObject out = new JSObject();
        out.put("sampleRate", android.media.AudioTrack.getNativeOutputSampleRate(android.media.AudioManager.STREAM_MUSIC));
        call.resolve(out);
    }

    /**
     * `{ pcm }`: play the delay calibration's loop, base64 of interleaved
     * 16-bit stereo at half scale (OutputLane.HEADROOM), at the output's rate, over and over and heard alone,
     * reporting `loopHeard` ({ frame, sampleRate }) as it plays.
     */
    @PluginMethod
    public void playLoop(PluginCall call) {
        short[] pcm = SharedSandbox.decodeHalfScale(call.getString("pcm", ""));
        synchronized (loopLock) {
            stopLoopNow();
            if (!stopped) loop = startLoop(pcm);
        }
        call.resolve();
    }

    private CalibrationLoop startLoop(short[] pcm) {
        return new CalibrationLoop(pcm, (frame, sampleRate, heardNanos) -> {
            JSObject data = new JSObject();
            data.put("heardNanos", heardNanos);
            data.put("sentNanos", System.nanoTime());
            data.put("frame", frame);
            data.put("sampleRate", sampleRate);
            notifyListeners("loopHeard", data);
        });
    }

    @PluginMethod
    public void stopLoop(PluginCall call) {
        synchronized (loopLock) {
            stopLoopNow();
        }
        call.resolve();
    }

    /** Called with loopLock held. */
    private void stopLoopNow() {
        if (loop != null) loop.close();
        loop = null;
    }

    /** The Debugging section's playback log (PlaybackLog): switched on or off, read, cleared. */
    @PluginMethod
    public void setPlaybackLog(PluginCall call) {
        PlaybackLog.setOn(getContext(), Boolean.TRUE.equals(call.getBoolean("on", false)));
        call.resolve();
    }

    /** The main thread watch (MainThreadWatch) for the Frames log: each slow message as a 'mainThreadSlow' event. */
    @PluginMethod
    public void setMainThreadWatch(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        MainThreadWatch.set(on, (millis, what) -> {
            JSObject data = new JSObject();
            data.put("ms", millis);
            data.put("what", what);
            notifyListeners("mainThreadSlow", data);
        });
        call.resolve();
    }

    /** A line from the page into the playback log (its own actions, in the same timeline as the sessions'). */
    @PluginMethod
    public void addLogLine(PluginCall call) {
        PlaybackLog.add("page: " + call.getString("line", ""));
        call.resolve();
    }

    @PluginMethod
    public void getPlaybackLog(PluginCall call) {
        JSObject out = new JSObject();
        out.put("text", PlaybackLog.text());
        call.resolve(out);
    }

    /**
     * Put `text` on the clipboard. The page's navigator.clipboard is refused
     * when the write comes from a hold (a timer, not a user gesture), so the
     * Debugging section copies through here.
     */
    @PluginMethod
    public void copyText(PluginCall call) {
        android.content.ClipboardManager clipboard = (android.content.ClipboardManager) getContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE);
        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Thockdown log", call.getString("text", "")));
        call.resolve();
    }

    @PluginMethod
    public void clearPlaybackLog(PluginCall call) {
        PlaybackLog.clear();
        call.resolve();
    }

    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        JSObject out = new JSObject();
        out.put("text", session.diagnostics());
        call.resolve(out);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        JSObject out = new JSObject();
        out.put("playing", session.isPlaying());
        out.put("channel", session.channelOn());
        call.resolve(out);
    }
}
