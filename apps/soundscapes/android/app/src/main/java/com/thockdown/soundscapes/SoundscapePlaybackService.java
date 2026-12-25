package com.thockdown.soundscapes;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaDescription;
import android.media.MediaMetadata;
import android.media.browse.MediaBrowser;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.service.media.MediaBrowserService;
import java.util.ArrayList;
import java.util.List;

/**
 * Foreground service of type mediaPlayback, running whenever a soundscape
 * session (SoundscapeSession) or the music (MusicSession) exists, playing
 * or paused. Its presence is
 * what keeps Android from freezing or killing the process with the app in
 * the background or the screen off.
 *
 * It DRAWS the session and RELAYS its controls, and holds no state of its
 * own: the media session (the lock screen and the system's media controls)
 * and the notification show the session's title and what is going on --
 * "Playing", "Paused", or "Scheduled until 07:30" when what is heard is the
 * schedule's -- and their play, pause, next, previous and stop go to the
 * session's control methods. Every change redraws from the session
 * (refresh). Closing the app (onTaskRemoved) is a stop.
 *
 * With music, the controls drive BOTH together (Joe's choice, 2026-11-23):
 * play and pause pause and resume the music and the soundscape alike, stop
 * ends both; next and previous step the songs while music plays (previous
 * goes back to the start of the song, as the native player keeps no
 * history) and the soundscapes otherwise. The notification shows the song
 * while there is music, the soundscape otherwise.
 *
 * It stays in the foreground while paused, so the controls stay, and a
 * paused soundscape can be resumed from the lock screen: a foreground
 * service may not be started again from the background. Stop (the
 * notification's close control, or dismissing it) ends the session and the
 * service.
 *
 * The partial wake lock is held while playing only. Whether it is needed at
 * all (an active audio output may already keep the CPU awake) is still to
 * be settled on a device; if playback survives without it, delete it.
 *
 * It is also the app's MediaBrowserService, which is how Android Auto (and
 * any other media browser) reaches it: a browser BINDS it, with or without a
 * session, sees the session's soundscapes as one browsable list
 * (SoundscapeSession.entries, stored, so it is there before the app has
 * run), and plays one by id. Bound without a session it is NOT in the
 * foreground and shows no notification; the media session then reports
 * STOPPED. The foreground follows the session, not the binding: a session
 * that starts while bound still STARTS the service (startForegroundService,
 * through SoundscapeSession.refreshService), so it outlives the browser
 * unbinding, and a session that ends leaves the foreground while a browser
 * may keep the service alive (sourceChanged).
 */
public class SoundscapePlaybackService extends MediaBrowserService {
    private static final String ROOT_ID = "root";
    private static final String SUGGESTED_ID = "suggested";
    static final String SOUNDSCAPES_ID = "soundscapes";
    static final String SETS_ID = "sets";
    static final String FILTERS_ID = "filters";
    static final String CONTROLS_ID = "controls";
    /** Playable ids that are not soundscapes: a set to toggle, a filter to use ("filter:" alone switches it off), a control. */
    private static final String SET_PREFIX = CarLibrary.SET_PREFIX;
    private static final String LIBRARY_ID = "library";
    private static final String ARTISTS_ID = "library:artists";
    private static final String FOLDERS_ID = "library:folders";
    private static final String FILTER_PREFIX = "filter:";
    static final String CONTROL_PREFIX = "control:";
    // The browse content styles a car honours (Android Auto's media browse extras).
    private static final String CONTENT_STYLE_SUPPORTED = "android.media.browse.CONTENT_STYLE_SUPPORTED";
    private static final String CONTENT_STYLE_PLAYABLE_HINT = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT";
    private static final String CONTENT_STYLE_BROWSABLE_HINT = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT";
    private static final int CONTENT_STYLE_LIST = 1;
    private static final String CONTENT_STYLE_SINGLE_ITEM_HINT = "android.media.browse.CONTENT_STYLE_SINGLE_ITEM_HINT";
    private static final int CONTENT_STYLE_CATEGORY_LIST = 3;

    static final String ACTION_PLAY = "com.thockdown.soundscapes.PLAY";
    static final String ACTION_PAUSE = "com.thockdown.soundscapes.PAUSE";
    static final String ACTION_NEXT = "com.thockdown.soundscapes.NEXT";
    private static final String ACTION_PREVIOUS = "com.thockdown.soundscapes.PREVIOUS";
    private static final String ACTION_STOP = "com.thockdown.soundscapes.STOP";

    private static final String CHANNEL_ID = "soundscape-playback";
    private static final int NOTIFICATION_ID = 1;

    private static SoundscapePlaybackService running;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** Browse shortcuts. The playback actions are built separately by PlaybackMenu. */
    private static final String ACTION_NEXT_SOUNDSTAGE = "next_soundstage";
    private static final String ACTION_NEXT_SOUNDSCAPE = "next_soundscape";
    static final String PLAY_MUSIC = "control:play_music";
    static final String OPEN_PLAYER = "control:player";
    static final String ACTION_MUSIC_CHANNEL = "music_channel";
    static final String ACTION_SOUNDSCAPE_CHANNEL = "soundscape_channel";
    private static final String ACTION_FILTER_OFF = "filter_off";
    /** Notification fallback when a track has no cover. */
    private android.graphics.Bitmap artwork;

    private SoundscapeSession soundscape;
    /** The audio device connection: while disconnected nothing is heard, and play resumes it (AudioConnection). */
    private AudioConnection connection;
    private MusicSession music;
    private MediaSession session;
    private PowerManager.WakeLock wakeLock;
    /**
     * Whether the service was STARTED for the session (onStartCommand with
     * one active), rather than only bound by a browser. Only a started
     * service may be redrawn into the foreground: a merely bound one has to
     * be started first, or it would end with the browser's binding.
     * Volatile: the session sets it from its own thread when it ends.
     */
    private volatile boolean started;

    /**
     * Redraw the service from the sessions; false when it is not started.
     * A service only BOUND (Android Auto's browser) is redrawn too: its media
     * session is what the car shows, and a state published only while
     * started was left standing whenever something changed while merely
     * bound, so the car's play button showed what had last been true.
     */
    static boolean refreshIfRunning() {
        HomeWidget.changed();
        SoundscapePlaybackService service = running;
        if (service == null) return false;
        service.requestRefresh();
        return service.started;
    }

    /** Whether a redraw is already posted: every change before it runs is drawn by that one. */
    private final java.util.concurrent.atomic.AtomicBoolean refreshPosted = new java.util.concurrent.atomic.AtomicBoolean();

    /**
     * Redraw once the main thread is free, from any thread. One start changes
     * many things in a row (a channel, the catalog, a stage, a soundscape, the
     * music), each of which asks for a redraw; they are drawn as ONE publish
     * of the state they leave, not one publish per change, so the car and the
     * lock screen never see the steps in between.
     */
    private void requestRefresh() {
        if (refreshPosted.compareAndSet(false, true)) MAIN.post(() -> {
            refreshPosted.set(false);
            refresh();
        });
    }

    /** The published soundscapes changed: browsers re-read the list. */
    static void libraryChanged() {
        SoundscapePlaybackService service = running;
        if (service != null) MAIN.post(() -> service.notifyChildrenChanged(SOUNDSCAPES_ID));
    }

    /**
     * The session's callback with every hardware key read by MediaKeys and
     * answered by the same methods the on-screen controls call. Each key is
     * a line in the Playback log, named, whether or not the app uses it:
     * what a car's button sends is known only by pressing it.
     */
    abstract static class KeyCallback extends MediaSession.Callback {
        private final MediaKeys keys;

        KeyCallback(Handler handler, java.util.function.BooleanSupplier heard) {
            keys = new MediaKeys(new MediaKeys.Actions() {
                @Override public void next() { onSkipToNext(); }
                @Override public void previous() { onSkipToPrevious(); }
                @Override public void playPause() {
                    if (heard.getAsBoolean()) onPause();
                    else onPlay();
                }
            }, new MediaKeys.Timer() {
                @Override public void start(Runnable task) {
                    handler.postDelayed(task, android.view.ViewConfiguration.getDoubleTapTimeout());
                }
                @Override public void cancel(Runnable task) { handler.removeCallbacks(task); }
            });
        }

        @Override public boolean onMediaButtonEvent(Intent intent) {
            android.view.KeyEvent key = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
            if (key == null) return super.onMediaButtonEvent(intent);
            boolean down = key.getAction() == android.view.KeyEvent.ACTION_DOWN;
            if (down && key.getRepeatCount() == 0) {
                PlaybackLog.add("media key: " + android.view.KeyEvent.keyCodeToString(key.getKeyCode()));
            }
            return keys.press(key.getKeyCode(), down, key.getRepeatCount()) || super.onMediaButtonEvent(intent);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        // The car can start this process without the page, whose switch the log follows.
        PlaybackLog.restore(this);
        registerReceiver(displayOn, new android.content.IntentFilter(Intent.ACTION_SCREEN_ON));
        soundscape = SoundscapeSession.get(this);
        music = MusicSession.get(this);
        session = new MediaSession(this, "ThockdownSoundscape");
        session.setCallback(new KeyCallback(MAIN, () -> mixHeard(this)) {
            @Override public void onPlay() {
                traceCommand("onPlay", null, null);
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.PLAY, "", () -> play()); }
            @Override public void onCustomAction(String action, Bundle extras) {
                traceCommand("onCustomAction", null, extras);
                handlePlaybackAction(action);
            }
            @Override public void onPause() {
                traceCommand("onPause", null, null);
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.PAUSE, "", () -> pause()); }
            @Override public void onSkipToNext() {
                traceCommand("onSkipToNext", null, null);
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.STEP_SONG, "+1", () -> skip(1)); }
            @Override public void onSkipToPrevious() {
                traceCommand("onSkipToPrevious", null, null);
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.STEP_SONG, "-1", () -> skip(-1)); }
            // Pause is the only way to silence (SoundscapeSession): a stop from a media controller is one.
            @Override public void onStop() {
                traceCommand("onStop", null, null);
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.PAUSE, "stop", () -> pause()); }
            @Override public void onPlayFromMediaId(String mediaId, Bundle extras) {
                traceCommand("onPlayFromMediaId", mediaId, extras);
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.CATALOG, mediaId, () -> playFrom(mediaId));
            }
            @Override public void onSeekTo(long positionMs) {
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.SEEK, String.valueOf(positionMs / 1000.0), () -> {
                    touchMenu();
                    music.seek(positionMs / 1000.0);
                });
            }
            @Override public void onSkipToQueueItem(long id) {
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, Transport.Intent.PICK_SONG, String.valueOf(id), () -> {
                    closeMenu();
                    if (!music.channelOn()) music.setChannel(true);
                    music.choose((int) id, true);
                });
            }
            // A voice search ("play ... in Thockdown") is the pool filter; nothing said plays.
            // (Typed search needs MediaBrowserServiceCompat's onSearch, which the framework service lacks.)
            @Override public void onPlayFromSearch(String query, Bundle extras) {
                traceCommand("onPlayFromSearch", null, extras);
                boolean empty = query == null || query.trim().isEmpty();
                Transport.request(SoundscapePlaybackService.this, Transport.Source.MEDIA, (empty ? Transport.Intent.PLAY : Transport.Intent.CATALOG), empty ? "search" : "search " + query.trim(), () -> {
                    touchMenu();
                    if (empty) play();
                    else editCatalog("filter", query.trim());
                });
            }
        });
        session.setActive(true);
        setSessionToken(session.getSessionToken());
        connection = AudioConnection.get(this);
        refresh();
    }

    private final PlaybackMenu menu = new PlaybackMenu();
    private String feedback = "";
    private final java.util.Map<Integer, android.graphics.Bitmap> modeArt = new java.util.HashMap<>();

    private android.graphics.Bitmap modeArtwork(int icon) {
        android.graphics.Bitmap cached = modeArt.get(icon);
        if (cached != null) return cached;
        android.graphics.Bitmap image = android.graphics.Bitmap.createBitmap(TILE_PX, TILE_PX, android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Canvas canvas = new android.graphics.Canvas(image);
        canvas.drawColor(0xff183b43);
        int inset = TILE_PX / 5;
        canvas.drawBitmap(tile(icon), null, new android.graphics.Rect(inset, inset, TILE_PX - inset, TILE_PX - inset),
            new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
        modeArt.put(icon, image);
        return image;
    }
    private final Runnable expireMenu = () -> {
        closeMenu();
        refresh();
    };

    private void closeMenu() {
        MAIN.removeCallbacks(expireMenu);
        menu.enter(null, 0);
        feedback = "";
    }

    private void touchMenu() {
        if (menu.mode == null) return;
        menu.touch(android.os.SystemClock.uptimeMillis());
        MAIN.removeCallbacks(expireMenu);
        MAIN.postAtTime(expireMenu, menu.deadline);
    }

    private int duration() {
        int active = soundscape.timerSeconds();
        return active > 0 ? active : getSharedPreferences("playback", MODE_PRIVATE).getInt("duration", 900);
    }

    private int level() {
        return PlaybackOptions.get(this).percent(menu.mode == PlaybackMenu.Mode.MUSIC
            ? music.listenerGain() : soundscape.listenerGain());
    }

    /** Only override the media session. The queue, notification and widget still refer to the real track. */
    private void publishMenu(MediaMetadata.Builder metadata, Shown shown) {
        if (menu.mode == null) {
            boolean enabled = music.channelOn();
            String order = enabled ? music.playMode() : null;
            menu.buildMain(enabled, soundscape.channelOn(), order);
            metadata.putString(MediaMetadata.METADATA_KEY_TITLE, PlaybackMenu.playbackTitle(order, shown.song, shown.title));
            if (!feedback.isEmpty()) metadata.putString(MediaMetadata.METADATA_KEY_ARTIST, feedback);
            return;
        }
        String value;
        switch (menu.mode) {
            case MUSIC:
            case AMBIENCE:
                menu.volume(music.channelOn(), soundscape.channelOn());
                boolean on = menu.mode == PlaybackMenu.Mode.MUSIC ? music.channelOn() : soundscape.channelOn();
                value = level() + "%" + (on ? "" : " · Off");
                break;
            case SONG:
            case SCENE:
                String order = music.playMode();
                menu.sources(order, music.channelOn(), soundscape.channelOn());
                if (menu.mode == PlaybackMenu.Mode.SONG) {
                    PlaybackMenu.SongText text = PlaybackMenu.songText(order, shown.song, shown.title, shown.subtitle);
                    metadata.putString(MediaMetadata.METADATA_KEY_TITLE, text.title)
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, feedback.isEmpty() ? text.subtitle : feedback);
                    return;
                }
                value = soundscape.name();
                break;
            case STAGE:
                menu.stages(PlaybackOptions.get(this).namesOf(PlaybackMenu.STAGES), music.stageId());
                return; // The recording subtitle already identifies the active stage.
            case TIMER:
                menu.timer(soundscape.timerSeconds() > 0, SoundscapeSchedule.load(this).enabled);
                return; // Keep the song title, with the live or preview duration.
            default: throw new AssertionError(menu.mode);
        }
        metadata.putString(MediaMetadata.METADATA_KEY_TITLE, menu.mode.label + ": " + value)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, feedback);
    }

    // Runs inside a Transport request (TransportContractTest).
    private void setChannelLevel(boolean isMusic, int percent) {
        float gain = PlaybackOptions.get(this).gains[percent];
        if (isMusic) music.setVolume(gain);
        else soundscape.setListenerGain(gain);
        music.carSetting(isMusic ? "music" : "ambience", percent);
    }

    private void handlePlaybackAction(String action) {
        long now = android.os.SystemClock.uptimeMillis();
        String command = menu.command(action, now);
        if (command == null) return;
        feedback = "";
        MAIN.removeCallbacks(expireMenu);
        if ("scheduleOn".equals(command) || "scheduleOff".equals(command)) {
            closeMenu();
            boolean on = "scheduleOn".equals(command);
            Transport.request(this, Transport.Source.MEDIA, Transport.Intent.SCHEDULE_STATE, command, () -> {
                SoundscapeSchedule.setEnabled(this, on);
                if (SoundscapeSchedule.load(this).enabled != on) {
                    feedback = on && !SoundscapeSchedule.canArm(this)
                        ? "Allow alarms on your phone" : "Check schedule on your phone";
                    MAIN.postDelayed(expireMenu, PlaybackMenu.TIMEOUT_MS);
                }
            });
        } else if (menu.mode == null && "like".equals(command)) {
            Transport.request(this, Transport.Source.MEDIA, Transport.Intent.CATALOG, command, () -> songAction(command));
        } else if (menu.mode == null && ("nextSong".equals(command) || "nextFolder".equals(command) || "nextArtist".equals(command))) {
            Transport.request(this, Transport.Source.MEDIA, Transport.Intent.STEP_SONG, command, () -> songAction(command));
        } else if (menu.mode == null) {
            menu.enter(PlaybackMenu.Mode.valueOf(command), now);
        } else if ("SCENE".equals(command)) {
            menu.enter(PlaybackMenu.Mode.SCENE, now);
            if (!soundscape.channelOn()) {
                Transport.request(this, Transport.Source.MEDIA, Transport.Intent.CHANNEL, command,
                    () -> switchSoundscapeChannel(true));
            }
        } else if (command.startsWith("exit.")) {
            closeMenu();
        } else {
            if ("mix".equals(command) || "artist".equals(command) || "folder".equals(command)) {
                menu.enter(PlaybackMenu.Mode.SONG, now);
            }
            Transport.Intent intent;
            switch (menu.mode) {
                case STAGE: intent = Transport.Intent.STAGE; break;
                case SCENE: intent = Transport.Intent.STEP_SOUNDSCAPE; break;
                case SONG: intent = Transport.Intent.CATALOG; break;
                case TIMER: intent = Transport.Intent.TIMER; break;
                default: intent = Transport.Intent.CHANNEL;
            }
            Transport.request(this, Transport.Source.MEDIA, intent, command, () -> applyPlaybackAction(command));
        }
        touchMenu();
        refresh();
    }

    // Runs inside a Transport request (TransportContractTest).
    private void applyPlaybackAction(String command) {
        int direction = "back".equals(command) ? -1 : "forward".equals(command) ? 1 : 0;
        switch (menu.mode) {
            case MUSIC:
            case AMBIENCE:
                if ("resetVolume".equals(command)) {
                    setChannelLevel(true, 100);
                    setChannelLevel(false, 100);
                    if (!music.channelOn()) switchMusicChannel(true);
                    if (!soundscape.channelOn()) switchSoundscapeChannel(true);
                    closeMenu();
                    break;
                }
                if ("musicOff".equals(command) || "sceneOff".equals(command)) {
                    if ("musicOff".equals(command)) switchMusicChannel(false);
                    else switchSoundscapeChannel(false);
                    closeMenu();
                    break;
                }
                if (direction == 0) {
                    menu.enter(PlaybackMenu.Mode.valueOf(command), android.os.SystemClock.uptimeMillis());
                    if (menu.mode == PlaybackMenu.Mode.MUSIC && !music.channelOn()) switchMusicChannel(true);
                    if (menu.mode == PlaybackMenu.Mode.AMBIENCE && !soundscape.channelOn()) switchSoundscapeChannel(true);
                    break;
                }
                boolean isMusic = menu.mode == PlaybackMenu.Mode.MUSIC;
                int percent = PlaybackMenu.volumeStep(level(), direction);
                setChannelLevel(isMusic, percent);
                break;
            case SCENE:
                soundscape.controlSkip(direction);
                break;
            case STAGE:
                if (direction != 0) music.stepStage(direction);
                else {
                    music.pickStage(command);
                    closeMenu();
                }
                break;
            case SONG:
                songAction(command);
                break;
            case TIMER:
                android.content.SharedPreferences prefs = getSharedPreferences("playback", MODE_PRIVATE);
                if (direction == 0) closeMenu();
                if ("save".equals(command)) {
                    prefs.edit().putInt("savedTimer", duration()).apply();
                    break;
                }
                boolean restore = "restore".equals(command);
                PlaybackOptions options = PlaybackOptions.get(this);
                int selected = restore ? prefs.getInt("savedTimer", duration()) : duration();
                int index = options.timerIndex(selected);
                index = Math.max(0, Math.min(options.seconds.length - 1, index + direction));
                int seconds = options.seconds[index];
                boolean enabled = restore || "start".equals(command);
                prefs.edit().putInt("duration", seconds).apply();
                soundscape.setTimer(enabled ? seconds : 0, options.fades[index], restore);
                music.carSetting("timer", enabled ? seconds : -seconds);
                break;
        }
    }

    // Runs inside a Transport request (TransportContractTest).
    private void editSong(String key, Object value) {
        try {
            if (!music.editFromPlayback(new org.json.JSONObject().put(key, value).toString())) {
                if ("order".equals(key)) {
                    // A paused, disabled channel may have released its renderer.
                    music.recall(music.selection().put("playMode", value), null, false).run();
                } else {
                    feedback = "Start music first";
                }
            }
        } catch (org.json.JSONException invalid) {
            feedback = "Cannot edit song";
        }
    }

    // Runs inside a Transport request (TransportContractTest).
    private void songAction(String command) {
        Integer id = music.heardSong();
        switch (command) {
            case "mix":
            case "artist":
            case "folder":
                if (!command.equals(music.playMode())) editSong("order", command);
                if (!music.channelOn()) switchMusicChannel(true);
                break;
            case "like":
            case "dislike":
                if (id == null) feedback = "No current song";
                else editSong(command, id);
                break;
            case "nextSong": music.skip(); break;
            case "previousFolder": music.jump(-1, "folder"); break;
            case "nextFolder": music.jump(1, "folder"); break;
            case "previousArtist": music.jump(-1, "artist"); break;
            case "nextArtist": music.jump(1, "artist"); break;
        }
    }

    // --- Browsing (Android Auto) ---

    // Only log known route names. Dynamic IDs can contain personal library data.
    private static String route(String id) {
        if (id == null) return "-";
        if (CarTags.menuKind(id) != null) return id;
        for (String known : new String[]{ROOT_ID, SUGGESTED_ID, CONTROLS_ID, LIBRARY_ID,
                FILTERS_ID, SOUNDSCAPES_ID, ARTISTS_ID, FOLDERS_ID, SETS_ID, DELETE_MENU, SAVE_MENU,
                OPEN_PLAYER, SoundkeeperApplication.PHONE}) {
            if (known.equals(id)) return known;
        }
        for (String prefix : new String[]{PRESET, DELETE_PRESET, SAVE_SLOT, SET_PREFIX, CarLibrary.PREFIX,
                CarTags.PREFIX, FILTER_PREFIX, CONTROL_PREFIX}) {
            if (id.startsWith(prefix)) return prefix + "*";
        }
        return "scene-or-unknown";
    }

    private void traceRequest(String event, boolean controller, Bundle extras) {
        if (!getPackageName().endsWith(".dev")) return;
        try {
            String caller = "unknown";
            if (android.os.Build.VERSION.SDK_INT >= 28) {
                caller = (controller ? session.getCurrentControllerInfo() : getCurrentBrowserInfo()).getPackageName();
            }
            android.util.Log.i("SoundkeeperBrowse", "client=" + caller + " " + event
                    + " playing=" + mixHeard(this) + " keys=" + (extras == null ? "none" : extras.keySet()));
        } catch (RuntimeException unavailable) {
            android.util.Log.i("SoundkeeperBrowse", event + " context unavailable");
        }
    }

    private void traceCommand(String command, String id, Bundle extras) {
        if (getPackageName().endsWith(".dev")) {
            traceRequest(command + " route=" + route(id), true, extras);
        }
    }

    @Override
    public void onLoadItem(String itemId, Result<MediaBrowser.MediaItem> result) {
        if (getPackageName().endsWith(".dev")) traceRequest("item=" + route(itemId), false, null);
        super.onLoadItem(itemId, result);
    }

    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        boolean dev = getPackageName().endsWith(".dev");
        boolean requested = rootHints != null && rootHints.getBoolean(BrowserRoot.EXTRA_SUGGESTED, false);
        boolean suggestions = BrowseRoot.useSuggestions(dev, clientPackageName, requested);
        if (dev) {
            android.util.Log.i("SoundkeeperBrowse", "client=" + clientPackageName
                + " suggested=" + requested + " root=" + (suggestions ? SUGGESTED_ID : ROOT_ID)
                + " hints=" + (rootHints == null ? "none" : rootHints.keySet()));
        }
        AlbumArtProvider.allowAndroidAuto(this, clientPackageName);
        Bundle extras = new Bundle();
        extras.putBoolean(CONTENT_STYLE_SUPPORTED, true);
        extras.putInt(CONTENT_STYLE_BROWSABLE_HINT, CONTENT_STYLE_LIST);
        extras.putInt(CONTENT_STYLE_PLAYABLE_HINT, CONTENT_STYLE_LIST);
        if (suggestions) {
            if (requested) extras.putBoolean(BrowserRoot.EXTRA_SUGGESTED, true);
            return new BrowserRoot(SUGGESTED_ID, extras);
        }
        return new BrowserRoot(ROOT_ID, extras);
    }

    @Override
    public void onLoadChildren(String parentId, Result<List<MediaBrowser.MediaItem>> result) {
        List<MediaBrowser.MediaItem> items = new ArrayList<>();
        if (ROOT_ID.equals(parentId)) {
            // Browsable nodes rather than playable items at the root: Android
            // Auto shows a root's browsable children as its tabs. All tabs use lists.
            items.add(node(CONTROLS_ID, "Presets", CONTENT_STYLE_LIST));
            items.add(node(LIBRARY_ID, "Library", CONTENT_STYLE_LIST));
            items.add(node(FILTERS_ID, "Tags", CONTENT_STYLE_LIST));
        } else if (LIBRARY_ID.equals(parentId)) {
            AlbumArtProvider.prepareFolders(music);
            items.add(category(SOUNDSCAPES_ID, "Soundscapes", "fa-podcast"));
            items.add(category(ARTISTS_ID, "Artists", "fa-user"));
            items.add(category(FOLDERS_ID, "Folders", "fa-folder-tree"));
            items.add(category(SETS_ID, "Sets", "fa-layer-group"));
        } else if (ARTISTS_ID.equals(parentId) || FOLDERS_ID.equals(parentId)) {
            try {
                CarLibrary library = new CarLibrary(music.library());
                boolean artists = ARTISTS_ID.equals(parentId);
                List<CarLibrary.Row> rows = artists ? library.artists() : library.folders();
                AlbumArtProvider.publish(parentId, rows);
                if (!artists) AlbumArtProvider.folderRows(rows);
                for (CarLibrary.Row row : rows) {
                    MediaDescription.Builder description = new MediaDescription.Builder()
                        .setMediaId(row.id).setTitle(row.label).setSubtitle(row.subtitle);
                    description.setIconUri(AlbumArtProvider.uri(this, row.tracks));
                    items.add(new MediaBrowser.MediaItem(description.build(), MediaBrowser.MediaItem.FLAG_PLAYABLE));
                }
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot read music library", invalid);
            }
        } else if (SOUNDSCAPES_ID.equals(parentId)) {
            String selected = soundscape.currentId();
            for (SoundscapeSession.Entry entry : soundscape.entries()) {
                items.add(browseRow(entry.id, entry.name, null,
                    icons().assigned("scenes", entry.id, entry.icon, entry.name, entry.id.equals(selected))));
            }
        } else if (SETS_ID.equals(parentId)) {
            LibraryView library = LibraryView.of(music.library());
            items.add(browseRow(SET_PREFIX + CarLibrary.ALL, "All pools", null, icons().action("fa-layer-group", false)));
            for (LibraryView.SetRow set : library.sets) {
                items.add(browseRow(SET_PREFIX + set.id, set.name, null,
                    icons().assigned("sets", String.valueOf(set.id), set.icon, set.name, set.active)));
            }
        } else if (FILTERS_ID.equals(parentId)) {
            try {
                CarTags tags = new CarTags(music.library());
                String clearLabel = tags.clearLabel();
                if (clearLabel != null) {
                    items.add(browseRow(CarTags.CLEAR, clearLabel, null, icons().action("fa-filter-circle-xmark", false)));
                }
                for (CarTags.Kind kind : CarTags.MENUS) {
                    android.graphics.Bitmap image = kind == CarTags.Kind.PERSONAL
                        ? tile(R.mipmap.ic_launcher_monochrome) : icons().action(kind.icon, false);
                    items.add(listRow(CarTags.menuId(kind), kind.heading, null, image, MediaBrowser.MediaItem.FLAG_BROWSABLE));
                }
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot read tag categories", invalid);
            }
        } else if (CarTags.menuKind(parentId) != null) {
            try {
                for (CarTags.Row row : new CarTags(music.library()).choices(CarTags.menuKind(parentId))) {
                    MediaDescription description = new MediaDescription.Builder()
                        .setMediaId(row.id).setTitle(row.name).build();
                    items.add(new MediaBrowser.MediaItem(description, MediaBrowser.MediaItem.FLAG_PLAYABLE));
                }
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot read tags", invalid);
            }
        } else if (CONTROLS_ID.equals(parentId) || DELETE_MENU.equals(parentId) || SAVE_MENU.equals(parentId) || SUGGESTED_ID.equals(parentId)) {
            try {
                homeItems(items, parentId);
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot read listening presets", invalid);
            }
        }
        if (getPackageName().endsWith(".dev")) {
            String rows = "";
            if (SUGGESTED_ID.equals(parentId) || CONTROLS_ID.equals(parentId)) {
                for (MediaBrowser.MediaItem item : items) rows += " " + route(item.getMediaId());
            }
            traceRequest("children=" + route(parentId) + " count=" + items.size() + rows, false, null);
        }
        result.sendResult(items);
    }

    private static MediaBrowser.MediaItem node(String id, String title, int childStyle) {
        Bundle extras = new Bundle();
        extras.putInt(CONTENT_STYLE_PLAYABLE_HINT, childStyle);
        return new MediaBrowser.MediaItem(new MediaDescription.Builder()
            .setMediaId(id).setTitle(title).setExtras(extras).build(), MediaBrowser.MediaItem.FLAG_BROWSABLE);
    }

    /** A control's tile: its vector icon drawn once into a bitmap, which every browser can show. */
    private final java.util.Map<Integer, android.graphics.Bitmap> tiles = new java.util.HashMap<>();

    private android.graphics.Bitmap tile(int drawable) {
        android.graphics.Bitmap cached = tiles.get(drawable);
        if (cached != null) return cached;
        android.graphics.Bitmap bitmap = renderIcon(drawable, TILE_PX);
        tiles.put(drawable, bitmap);
        return bitmap;
    }

    private android.graphics.Bitmap renderIcon(int drawable, int pixels) {
        android.graphics.drawable.Drawable icon = androidx.core.content.ContextCompat.getDrawable(this, drawable);
        android.graphics.Bitmap bitmap = android.graphics.Bitmap.createBitmap(pixels, pixels, android.graphics.Bitmap.Config.ARGB_8888);
        if (icon != null) {
            icon.setBounds(0, 0, pixels, pixels);
            icon.draw(new android.graphics.Canvas(bitmap));
        }
        return bitmap;
    }

    private BrowseIcons browserIcons;

    private BrowseIcons icons() {
        if (browserIcons == null) browserIcons = new BrowseIcons(this);
        return browserIcons;
    }
    private static final int TILE_PX = 256;
    private static final String PRESET = "home:recall:";
    private static final String SAVE_MENU = "home:save-menu";
    private static final String SAVE_SLOT = "home:save:";
    private static final String DELETE_MENU = "home:delete-menu";
    private static final String DELETE_PRESET = "home:delete:";

    /** The phone's dock recalled or wrote a listening preset: the car's preset rows follow. */
    static void listeningPresetsChanged() {
        if (running == null) return;
        running.notifyChildrenChanged(CONTROLS_ID);
        running.notifyChildrenChanged(DELETE_MENU);
        running.notifyChildrenChanged(SAVE_MENU);
        running.notifyChildrenChanged(SUGGESTED_ID);
    }

    static void phonePresetChanged() {
        if (running != null) running.notifyChildrenChanged(CONTROLS_ID);
    }

    /**
     * The car's presets (ListeningPresets: six numbered slots, shared with the
     * phone's dock). The Presets list shows the phone's own settings (while
     * projected), then every filled slot by its number, then "Save to a slot"
     * and "Delete a preset", each a menu: saving lists all six slots, a filled
     * one overwritten and an empty one filled by a tap; deleting lists the
     * filled ones and leaves an empty slot. The dashboard suggests the first
     * three filled slots, and Resume while fewer than three are filled.
     */
    private void homeItems(List<MediaBrowser.MediaItem> items, String parentId) throws org.json.JSONException {
        boolean deleting = DELETE_MENU.equals(parentId);
        boolean saving = SAVE_MENU.equals(parentId);
        boolean suggested = SUGGESTED_ID.equals(parentId);
        ListeningPresets presets = ListeningPresets.load(this);
        if (suggested && presets.suggestResume()) {
            // Dashboard suggestions can outlive the session. Never cache a Pause action there.
            items.add(browseRow(OPEN_PLAYER, "Resume playback", null, icons().action("fa-play", false)));
        }
        LibraryView library = LibraryView.of(music.library());
        if (saving) {
            for (int i = 0; i < ListeningPresets.SLOTS; i++) {
                if (presets.filled(i)) addPreset(items, library, SAVE_SLOT + i, presets.settings(i), i);
                else items.add(browseRow(SAVE_SLOT + i, (i + 1) + " \u00b7 Empty: tap to save here", null, icons().action("fa-plus", false)));
            }
            return;
        }
        if (!deleting && !suggested) {
            org.json.JSONObject phone = SoundkeeperApplication.phonePreset(this);
            if (phone != null) addPreset(items, library, SoundkeeperApplication.PHONE, phone, -1);
        }
        for (int i : suggested ? presets.suggested() : presets.filledSlots()) {
            addPreset(items, library, (deleting ? DELETE_PRESET : PRESET) + presets.id(i), presets.settings(i), i);
        }
        if (!deleting && !suggested) {
            items.add(browseRow(SAVE_MENU, "Save to a slot", null, icons().action("fa-floppy-disk", false)));
            if (!presets.filledSlots().isEmpty()) items.add(browseRow(DELETE_MENU, "Delete a preset", null, icons().action("fa-trash-can", false)));
        }
    }

    /** A preset's title as its row shows it: the soundstage and the soundscape by name. */
    private String presetTitle(org.json.JSONObject state) throws org.json.JSONException {
        String scene = state.getString("scene");
        for (SoundscapeSession.Entry entry : soundscape.entries()) {
            if (entry.id.equals(scene)) scene = entry.name;
        }
        return ListeningPresets.title(state, music.stageLabel(state.getString("stage")), scene);
    }

    /** A preset's row; `slot` (0-based) numbers its title, -1 for the phone's own settings. */
    private void addPreset(List<MediaBrowser.MediaItem> items, LibraryView library, String id,
                           org.json.JSONObject state, int slot) throws org.json.JSONException {
        String title = (slot >= 0 ? (slot + 1) + " \u00b7 " : "") + presetTitle(state);
        String subtitle = ListeningPresets.musicLine(state, library);
        String mode = state.getString("playMode");
        String icon = "artist".equals(mode) ? "fa-user" : "folder".equals(mode) ? "fa-folder-tree" : "fa-shuffle";
        items.add(browseRow(id, title, subtitle, icons().action(icon, false)));
    }

    private MediaBrowser.MediaItem browseRow(String id, String label, String subtitle, android.graphics.Bitmap bitmap) {
        boolean menu = DELETE_MENU.equals(id) || SAVE_MENU.equals(id);
        return listRow(id, label, subtitle, bitmap, menu ? MediaBrowser.MediaItem.FLAG_BROWSABLE : MediaBrowser.MediaItem.FLAG_PLAYABLE);
    }

    private MediaBrowser.MediaItem category(String id, String label, String icon) {
        return listRow(id, label, null, icons().action(icon, false), MediaBrowser.MediaItem.FLAG_BROWSABLE);
    }

    private MediaBrowser.MediaItem listRow(String id, String label, String subtitle, android.graphics.Bitmap bitmap, int flags) {
        Bundle extras = new Bundle();
        extras.putInt(CONTENT_STYLE_SINGLE_ITEM_HINT, CONTENT_STYLE_CATEGORY_LIST);
        extras.putInt(CONTENT_STYLE_PLAYABLE_HINT, CONTENT_STYLE_LIST);
        return new MediaBrowser.MediaItem(new MediaDescription.Builder()
            .setMediaId(id).setTitle(label).setSubtitle(subtitle).setIconBitmap(bitmap).setExtras(extras).build(), flags);
    }

    // Runs inside a Transport request (TransportContractTest).
    private void homeAction(String id) throws org.json.JSONException {
        ListeningPresets presets = ListeningPresets.load(this);
        if (id.startsWith(SAVE_SLOT)) {
            int slot;
            try {
                slot = Integer.parseInt(id.substring(SAVE_SLOT.length()));
            } catch (NumberFormatException invalid) {
                return;
            }
            presets.write(slot, SoundkeeperApplication.snapshot(this));
            presets.persist(this);
        } else if (id.startsWith(DELETE_PRESET)) {
            presets.remove(id.substring(DELETE_PRESET.length()));
            presets.persist(this);
        } else if (SoundkeeperApplication.PHONE.equals(id) || id.startsWith(PRESET)) {
            org.json.JSONObject settings = SoundkeeperApplication.PHONE.equals(id)
                ? SoundkeeperApplication.phonePreset(this) : presets.find(id.substring(PRESET.length()));
            if (settings == null) return;
            // Music started from silence shows nothing of its own until its first song is heard with its tags:
            // until then the car is told the preset it is starting, as its row named it (startingTitle).
            if (settings.getBoolean("musicOn") && !(music.isPlaying() && music.heardComplete())) {
                startingTitle = presetTitle(settings);
                startingSubtitle = ListeningPresets.musicLine(settings, LibraryView.of(music.library()));
            }
            SoundkeeperApplication.applyPreset(this, settings, true);
        }
        notifyChildrenChanged(CONTROLS_ID);
        notifyChildrenChanged(DELETE_MENU);
        notifyChildrenChanged(SAVE_MENU);
        notifyChildrenChanged(SUGGESTED_ID);
    }

    // Runs inside a Transport request (TransportContractTest).
    private void startHome() {
        if (mixHeard(this)) return;
        if (!music.channelOn() && !soundscape.channelOn()) {
            music.setChannel(true, false);
            soundscape.setChannel(true, true);
        }
        soundscape.controlPlay();
        if (music.channelOn()) music.startHome(false, () -> {
            if (soundscape.channelOn()) return;
            Transport.request(this, Transport.Source.MEDIA, Transport.Intent.PLAY, "empty music pool", () -> {
                soundscape.setChannel(true, true);
                soundscape.controlPlay();
            });
        });
    }

    /** A browsed item played: a set toggled, a filter used, a control pressed, else a soundscape. */
    // Runs inside a Transport request (TransportContractTest).
    private void playFrom(String mediaId) {
        closeMenu();
        if (PLAY_MUSIC.equals(mediaId)) {
            music.setChannel(true);
            music.start();
        } else if (OPEN_PLAYER.equals(mediaId)) {
            startHome();
        } else if ("home:pause".equals(mediaId)) {
            pause();
        } else if (mediaId.startsWith("home:")) {
            try {
                homeAction(mediaId);
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot apply listening preset", invalid);
            }
        } else if (mediaId.startsWith(SET_PREFIX) || mediaId.startsWith(CarLibrary.PREFIX) || mediaId.startsWith(CarTags.PREFIX)) {
            try {
                org.json.JSONObject selected = mediaId.startsWith(CarTags.PREFIX)
                    ? new CarTags(music.library()).select(mediaId)
                    : new CarLibrary(music.library()).select(mediaId);
                if (selected == null) return;
                music.setChannel(true, false);
                Runnable tellPage = music.recall(ListeningPresets.selection(selected), null, true);
                music.startHome(false, () -> {});
                tellPage.run();
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot play library selection", invalid);
            }
        } else if (mediaId.startsWith(FILTER_PREFIX)) {
            editCatalog("filter", mediaId.substring(FILTER_PREFIX.length()));
        } else if (mediaId.equals(CONTROL_PREFIX + ACTION_MUSIC_CHANNEL)) {
            switchMusicChannel(!music.channelOn());
        } else if (mediaId.equals(CONTROL_PREFIX + ACTION_SOUNDSCAPE_CHANNEL)) {
            switchSoundscapeChannel(!soundscape.channelOn());
        } else if (mediaId.equals(CONTROL_PREFIX + ACTION_FILTER_OFF)) {
            editCatalog("filter", "");
        } else if (mediaId.equals(CONTROL_PREFIX + ACTION_NEXT_SOUNDSTAGE)) {
            music.nextStage();
        } else if (mediaId.equals(CONTROL_PREFIX + ACTION_NEXT_SOUNDSCAPE)) {
            soundscape.controlSkip(1);
        } else {
            soundscape.controlPlayFrom(mediaId);
        }
    }

    /**
     * The dashboard's channel toggles (Dashboard.tsx, mixTransport.ts's
     * switchSoundscapeChannel), for the car: switched out, a channel falls
     * silent; switched in while the mix is heard, it joins at once rather
     * than waiting for the next play.
     */
    private void switchMusicChannel(boolean on) {
        switchMusicChannel(this, on);
        showControls();
    }

    private void switchSoundscapeChannel(boolean on) {
        switchSoundscapeChannel(this, on);
        showControls();
    }

    /** The music channel switched by a control outside the page: the car, or the home-screen widget. */
    // Runs inside a Transport request (TransportContractTest).
    static void switchMusicChannel(Context context, boolean on) {
        MusicSession music = MusicSession.get(context);
        boolean heard = mixHeard(context);
        music.setChannel(on);
        if (on && heard) music.start();
    }

    // Runs inside a Transport request (TransportContractTest).
    // A soundscape still playing with its channel out is not heard, so the mix
    // can be silent with it playing; switched in, it makes the mix heard, and the
    // music, if its channel is in, starts with it, as mixTransport.ts's
    // switchSoundscapeChannel. Without that the car's "Enable both channels"
    // showed playing over a music channel that was in and silent
    // (docs/failure-log.md, 2026-12-20). The rule every switch keeps: while the
    // mix is heard, every channel switched in plays.
    static void switchSoundscapeChannel(Context context, boolean on) {
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        boolean heard = mixHeard(context);
        boolean audible = soundscape.isAudible();
        soundscape.setChannel(on, true);
        if (on && heard && !audible) soundscape.controlPlay();
        if (on && !heard && audible) {
            MusicSession music = MusicSession.get(context);
            if (music.channelOn()) music.start();
        }
    }

    /** Whether anything is heard: the transport's pause, as mixTransport.ts's mixHeard. */
    private static boolean mixHeard(Context context) {
        MusicSession music = MusicSession.get(context);
        return (music.isActive() && music.isPlaying()) || SoundscapeSession.get(context).isHeard();
    }

    // Runs inside a Transport request (TransportContractTest).
    private void editCatalog(String key, Object value) {
        try {
            music.editCatalog(new org.json.JSONObject().put(key, value).toString());
        } catch (org.json.JSONException ignored) {
            // A string or an int always serialises.
        }
    }

    /** The catalog changed (the page's or the car's edit): a browser showing sets or filters re-reads them. */
    static void catalogChanged() {
        MAIN.post(() -> {
            SoundscapePlaybackService service = running;
            if (service == null) return;
            service.notifyChildrenChanged(SETS_ID);
            service.notifyChildrenChanged(ARTISTS_ID);
            service.notifyChildrenChanged(FOLDERS_ID);
            if (service.menu.mode == null || service.menu.mode == PlaybackMenu.Mode.SONG || service.menu.mode == PlaybackMenu.Mode.SCENE) service.requestRefresh();
            service.notifyChildrenChanged(FILTERS_ID);
            for (CarTags.Kind kind : CarTags.MENUS) service.notifyChildrenChanged(CarTags.menuId(kind));
            service.notifyChildrenChanged(CONTROLS_ID);
            service.notifyChildrenChanged(SUGGESTED_ID);
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        PlaybackLog.add("service: start command " + action + ", active " + active());
        // A notification or widget button (both are this service's intents).
        if (ACTION_PLAY.equals(action)) Transport.request(this, Transport.Source.MEDIA, Transport.Intent.PLAY, "button", this::play);
        else if (ACTION_PAUSE.equals(action)) Transport.request(this, Transport.Source.MEDIA, Transport.Intent.PAUSE, "button", this::pause);
        else if (ACTION_NEXT.equals(action)) Transport.request(this, Transport.Source.MEDIA, Transport.Intent.STEP_SONG, "+1 button", () -> skip(1));
        else if (ACTION_PREVIOUS.equals(action)) Transport.request(this, Transport.Source.MEDIA, Transport.Intent.STEP_SONG, "-1 button", () -> skip(-1));
        else if (ACTION_STOP.equals(action)) {
            Transport.request(this, Transport.Source.MEDIA, Transport.Intent.STOP, "button", this::stop);
            return START_NOT_STICKY;
        }
        if (!active()) {
            started = false;
            // Started for a session that has already ended (it was stopped
            // between startForegroundService and this call). Android 8+
            // still requires startForeground from a service started that
            // way, and on Android 12+ a stopSelf without it crashes the app
            // (ForegroundServiceDidNotStartInTimeException), so enter the
            // foreground for an instant and leave it again.
            try {
                startForegroundWith(buildNotification(getString(R.string.app_name), "", false, null));
            } catch (RuntimeException ignored) {
                // Not started with startForegroundService, and not allowed here: nothing was owed.
            }
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            // The session shows that nothing plays, whatever it last showed.
            refresh();
            return START_NOT_STICKY;
        }
        started = true;
        // Every start command owes the system a startForeground, whatever is shown already.
        shownNotification = null;
        refresh();
        // Not sticky: if the system kills the process, the session is gone
        // with it, and a restarted service would announce a soundscape that
        // is not playing.
        return START_NOT_STICKY;
    }

    // --- The controls, on both together ---

    private boolean active() {
        // Keep the unmute action reachable when the only active channel was muted.
        return soundscape.isActive() || music.isActive()
            || menu.mode == PlaybackMenu.Mode.MUSIC || menu.mode == PlaybackMenu.Mode.AMBIENCE;
    }

    /** Resume what is paused; with nothing at all, the soundscape last heard (as before there was music). */
    // Every press is the listener's, heard at once rather than after a deep background buffer: Transport.decide applies that rule (PRESS) before this runs.
    // A play while halted never gets here: the Transport's halt gate lifts the halt instead.
    // Runs inside a Transport request (TransportContractTest).
    private void play() {
        touchMenu();
        // The app's transport (mixTransport.ts's toggleMix): both channels
        // play together, the music started rather than only resumed, so a
        // play from the car is the same press as the app's.
        android.util.Log.i("ThockdownAudio", "media play: music channel " + music.channelOn() + ", soundscape channel " + soundscape.channelOn());
        if (music.channelOn()) music.start();
        soundscape.controlPlay();
    }

    // Runs inside a Transport request (TransportContractTest).
    private void pause() {
        touchMenu();
        pauseAll(this, true);
    }

    /**
     * THE LISTENER'S PAUSE, from any control (the app's transport and orb,
     * the notification, the lock screen, headphones): the music and the
     * soundscape fall silent together and, when a scheduled run is under way,
     * the schedule is switched OFF -- visibly, the app's schedule button
     * following -- since a run that carried on would not be a pause, and one
     * held back unseen would be a blocker the listener cannot find. The
     * music's run is handed to the listener first, so play resumes it.
     * Returns the soundscape's outcome; `announce` as in controlPause.
     */
    // Runs inside a Transport request (TransportContractTest).
    static SoundscapeSession.State pauseAll(Context context, boolean announce) {
        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        boolean runInForce = SoundscapeSchedule.load(context).runInForce();
        music.pause();
        if (runInForce) music.adoptRun();
        if (runInForce) SoundscapeSchedule.switchOff(context);
        // Paused after the switch, so the outcome (and its announcement) carries the schedule off.
        return soundscape.controlPause(announce);
    }

    // Runs inside a Transport request (TransportContractTest).
    private void skip(int direction) {
        closeMenu();
        if (!music.isActive()) soundscape.controlSkip(direction);
        else if (direction > 0) music.skip();
        else music.jump(-1);
    }

    // Runs inside a Transport request (TransportContractTest).
    private void stop() {
        music.stop();
        soundscape.controlStop();
    }

    /**
     * The music or a soundscape started, changed or ended: redraw, start the
     * service if something plays and it is not started, or end it if nothing
     * is left. Decided on the main thread, where neither session's lock is
     * held, so the two sessions never wait on each other. Returns false when
     * the service had to be started and the system refused (from the
     * background): the caller ends what it started.
     */
    static boolean sourceChanged(android.content.Context context, boolean starting) {
        HomeWidget.changed();
        if (refreshIfRunning()) return true;
        if (!starting) {
            MAIN.post(() -> {
                SoundscapePlaybackService service = running;
                if (service == null || service.active()) return;
                service.started = false;
                context.stopService(new Intent(context, SoundscapePlaybackService.class));
                service.refresh();
            });
            return true;
        }
        try {
            androidx.core.content.ContextCompat.startForegroundService(context, new Intent(context, SoundscapePlaybackService.class));
            return true;
        } catch (RuntimeException refused) {
            return false;
        }
    }

    /** The channels last shown on the Controls tab, so a refresh with the same ones re-reads nothing. */
    private String shownControls = null;
    private String shownScene;

    /** The car's Controls name each channel by what a press does: re-read when a channel was switched. */
    private void showControls() {
        String scene = soundscape.currentId();
        if (!java.util.Objects.equals(scene, shownScene)) {
            shownScene = scene;
            notifyChildrenChanged(SOUNDSCAPES_ID);
        }
        String now = mixHeard(this) + "|" + music.channelOn() + "|" + soundscape.channelOn() + "|" + scene + "|"
            + music.stageId() + "|" + music.listenerGain() + "|" + soundscape.listenerGain();
        if (now.equals(shownControls)) return;
        boolean first = shownControls == null;
        shownControls = now;
        if (!first) notifyChildrenChanged(CONTROLS_ID);
    }

    // Only the title changes each second. Avoid rebuilding artwork, queue, controls and notifications.
    private MediaMetadata baseMetadata;

    /**
     * ONE COHERENT STATE PER CHANGE. A song is shown once it is heard AND
     * its tags and cover are read (MusicSession.heardComplete), never in parts:
     * otherwise the car drew "Music" with no queue, then the song with the
     * logo, then swapped in its cover (and, for a song the catalog has no tags
     * for yet, its title), each a full redraw. While music plays without that
     * (a start, or a song begun before its read-ahead finished) the session
     * says BUFFERING and keeps what it last showed whole: the last complete
     * state, or, for a preset starting music from silence, the preset as its
     * row named it (startingTitle). Nothing waits on a clock: the read always
     * answers (MusicRenderer.readTags), and the next redraw after it commits.
     */
    private MediaMetadata committedMetadata;
    private long committedQueueItem = MediaSession.QueueItem.UNKNOWN_ID;
    /** The preset being started from silence, shown until its music is complete; null otherwise. */
    private String startingTitle;
    private String startingSubtitle;
    /** The last publish written to the playback log, so an identical redraw adds no line. */
    private String loggedPublish = "";
    private final Runnable tick = this::publishCountdown;

    private void publishCountdown() {
        if (baseMetadata == null) return;
        long left = soundscape.countdownMillis();
        int preview = menu.mode == PlaybackMenu.Mode.TIMER ? duration() : 0;
        String title = baseMetadata.getString(MediaMetadata.METADATA_KEY_TITLE);
        session.setMetadata(left < 0 && preview == 0 ? baseMetadata : new MediaMetadata.Builder(baseMetadata)
            .putString(MediaMetadata.METADATA_KEY_TITLE, PlaybackMenu.title(title, left, preview)).build());
        // Each redraw is a broadcast to every media controller, and a sleep timer's hours are dark ones.
        long step = isTitleShown() ? 1000 : 60_000;
        if (left > 0) MAIN.postDelayed(tick, (left - 1) % step + 1);
    }

    /** Whether the running title is likely looked at: the display is on, or the car shows it. Turning the display on redraws it at once (displayOn). */
    private boolean isTitleShown() {
        return ((PowerManager) getSystemService(POWER_SERVICE)).isInteractive() || SoundkeeperApplication.isInCar(this);
    }

    private final android.content.BroadcastReceiver displayOn = new android.content.BroadcastReceiver() {
        @Override public void onReceive(android.content.Context context, Intent intent) {
            MAIN.removeCallbacks(tick);
            publishCountdown();
        }
    };

    private void refresh() {
        if (running != this) return;
        MAIN.removeCallbacks(tick);
        showControls();
        if (started && !active()) {
            // Everything ended while started: the service ends too.
            started = false;
            stopSelf();
        }
        if (!active()) {
            closeMenu();
            menu.buttons.clear();
            // Bound by a browser with no session: nothing plays, and the
            // controls a browser offers are choosing a soundscape and play.
            baseMetadata = null;
            committedMetadata = null;
            committedQueueItem = MediaSession.QueueItem.UNKNOWN_ID;
            startingTitle = null;
            startingSubtitle = null;
            logPublish("stopped", null, 0);
            session.setMetadata(null);
            session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_PLAY_FROM_MEDIA_ID
                    | PlaybackState.ACTION_PLAY_FROM_SEARCH
                    | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(PlaybackState.STATE_STOPPED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f)
                .build());
            stopForeground(STOP_FOREGROUND_REMOVE);
            shownNotification = null;
            holdWakeLock(false);
            return;
        }
        Shown shown = shown(this, music, soundscape, connection);
        boolean withMusic = shown.withMusic;
        boolean playing = shown.playing;
        String title = shown.title;
        String status = shown.status;
        org.json.JSONObject song = shown.song;
        // The song's own cover where it has one (Joe 2026-12-04: lock screen and car only), else the logo.
        android.graphics.Bitmap cover = withMusic && song != null ? music.heardCover() : null;
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, shown.subtitle);
        if (song != null) {
            String album = song.optString("album", "").trim();
            if (!album.isEmpty()) metadata.putString(MediaMetadata.METADATA_KEY_ALBUM, album);
            double durationSec = song.optDouble("durationSec", 0);
            if (durationSec > 0) metadata.putLong(MediaMetadata.METADATA_KEY_DURATION, Math.round(durationSec * 1000));
        }
        publishMenu(metadata, shown);
        android.graphics.Bitmap display = menu.mode == null ? cover : modeArtwork(
            menu.mode == PlaybackMenu.Mode.SONG ? PlaybackMenu.songIcon(music.playMode()) : menu.mode.icon);
        metadata.putString(MediaMetadata.METADATA_KEY_ART_URI, AlbumArtProvider.playingUri(this, display).toString());
        // An open menu is the listener's own doing and is drawn as it stands.
        boolean incomplete = withMusic && menu.mode == null && music.isPlaying() && !music.heardComplete();
        Integer heardSong = withMusic ? music.heardSong() : null;
        long queueItem = heardSong == null ? MediaSession.QueueItem.UNKNOWN_ID : heardSong;
        if (!incomplete) {
            baseMetadata = metadata.build();
            committedMetadata = baseMetadata;
            committedQueueItem = queueItem;
            startingTitle = null;
            startingSubtitle = null;
            showQueue(withMusic ? music.queue() : "{}");
        } else {
            if (startingTitle != null) {
                baseMetadata = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, startingTitle)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, startingSubtitle)
                    .putString(MediaMetadata.METADATA_KEY_ART_URI, AlbumArtProvider.playingUri(this, null).toString())
                    .build();
            } else {
                baseMetadata = committedMetadata != null ? committedMetadata : metadata.build();
            }
            queueItem = committedQueueItem;
        }
        publishCountdown();
        logPublish(incomplete ? "buffering" : playing ? "playing" : "paused", baseMetadata, queueItem);
        PlaybackState.Builder state = new PlaybackState.Builder();
        for (PlaybackMenu.Button button : menu.buttons) {
            state.addCustomAction(new PlaybackState.CustomAction.Builder(button.id, button.label, button.icon).build());
        }
        session.setPlaybackState(state
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | (menu.useStandardSkips() ? PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS : 0)
                | PlaybackState.ACTION_PLAY_FROM_MEDIA_ID | PlaybackState.ACTION_PLAY_FROM_SEARCH
                | (withMusic ? PlaybackState.ACTION_SKIP_TO_QUEUE_ITEM | PlaybackState.ACTION_SEEK_TO : 0))
            .setActiveQueueItemId(queueItem)
            .setState(incomplete ? PlaybackState.STATE_BUFFERING : playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                song != null && !incomplete ? Math.round(music.heardPosition() * 1000) : PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                playing && !incomplete ? 1f : 0f, android.os.SystemClock.elapsedRealtime())
            .build());
        if (!started) {
            // Bound but not started (paused, or the warm renderer stocked):
            // the car is shown the real state, and nothing enters the
            // foreground, which only a started service may.
            shownNotification = null;
            holdWakeLock(false);
            return;
        }
        android.graphics.Bitmap image = cover != null ? cover : artwork();
        List<Object> notified = java.util.Arrays.asList(title, status, playing, image);
        if (!notified.equals(shownNotification)) {
            startForegroundWith(buildNotification(title, status, playing, image));
            shownNotification = notified;
        }
        holdWakeLock(playing);
    }

    /** One playback-log line per publish that differs from the last: what the car and the lock screen were told. */
    private void logPublish(String state, MediaMetadata metadata, long queueItem) {
        if (!PlaybackLog.isOn()) return;
        String line = state;
        if (metadata != null) {
            String art = metadata.getString(MediaMetadata.METADATA_KEY_ART_URI);
            line += " | " + metadata.getString(MediaMetadata.METADATA_KEY_TITLE)
                + " | " + metadata.getString(MediaMetadata.METADATA_KEY_ARTIST)
                + " | " + (art != null && art.startsWith("content:") ? "cover" : "logo")
                + " | song " + queueItem;
        }
        if (line.equals(loggedPublish)) return;
        loggedPublish = line;
        PlaybackLog.add("media session: " + line);
    }

    /**
     * What every surface says is going on, worked out once: the lock screen
     * and the car (refresh) and the home-screen widget (HomeWidget) read the
     * same lines, so they cannot disagree.
     */
    static final class Shown {
        final boolean withMusic;
        /** What is HEARD: nothing while the audio device is disconnected. */
        final boolean playing;
        final String title;
        /** The notification's status line. */
        final String status;
        /** Under the title: the song's artist with what it is heard with, else the status. */
        final String subtitle;
        /** The song heard, as the renderer describes it; null without music. */
        final org.json.JSONObject song;

        Shown(boolean withMusic, boolean playing, String title, String status, String subtitle, org.json.JSONObject song) {
            this.withMusic = withMusic;
            this.playing = playing;
            this.title = title;
            this.status = status;
            this.subtitle = subtitle;
            this.song = song;
        }
    }

    static Shown shown(Context context, MusicSession music, SoundscapeSession soundscape, AudioConnection connection) {
        boolean withMusic = music.isActive();
        boolean disconnected = !connection.isConnected();
        // What is HEARD, not what runs: a soundscape switched out of the mix plays on silent.
        boolean soundscapeHeard = soundscape.isActive() && soundscape.channelOn();
        boolean playing = !disconnected && ((withMusic && music.isPlaying()) || soundscape.isHeard());
        String title = withMusic ? music.title() : soundscape.title();
        String status = disconnected ? "Disconnected: play resumes" : withMusic
            ? (playing ? "Playing" : "Paused") + (soundscapeHeard ? " with " + soundscape.title() : "")
            : soundscape.channelOn() ? statusText(context, soundscape, playing) : "Soundscape switched off";
        org.json.JSONObject song = withMusic ? music.heardEntry() : null;
        String subtitle = status;
        if (song != null) {
            subtitle = PlaybackMenu.subtitle(song.optString("artist", "").trim(), song.optString("album", "").trim(),
                music.stageName(), soundscapeHeard ? soundscape.name() : "Off");
        }
        return new Shown(withMusic, playing, title, status, subtitle, song);
    }

    /** What the notification up says (title, status, playing, image): most redraws change none of it. Null while none is up. */
    private List<Object> shownNotification = null;

    private void startForegroundWith(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void holdWakeLock(boolean hold) {
        if (hold && wakeLock == null) {
            PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "thockdown:soundscape");
            wakeLock.acquire();
        } else if (!hold && wakeLock != null) {
            if (wakeLock.isHeld()) wakeLock.release();
            wakeLock = null;
        }
    }

    private PendingIntent control(String action, int requestCode) {
        int immutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        return PendingIntent.getService(this, requestCode,
            new Intent(this, SoundscapePlaybackService.class).setAction(action), immutable);
    }

    /** The queue last given to the session, so a refresh with the same one sends nothing. */
    private String shownQueue = null;

    /**
     * The music's queue (musicSandbox.ts's musicQueueJson: `{ title, songs }`) as the session's:
     * Android Auto's Up next, titled with how the pool was built (poolSources.ts), so the queue
     * says why it holds these songs.
     */
    private void showQueue(String queueJson) {
        if (queueJson.equals(shownQueue)) return;
        shownQueue = queueJson;
        List<MediaSession.QueueItem> queue = new ArrayList<>();
        String title = null;
        try {
            org.json.JSONObject shown = new org.json.JSONObject(queueJson);
            title = shown.optString("title", "").trim();
            org.json.JSONArray songs = shown.optJSONArray("songs");
            for (int i = 0; songs != null && i < songs.length(); i++) {
                org.json.JSONObject song = songs.getJSONObject(i);
                queue.add(new MediaSession.QueueItem(new MediaDescription.Builder()
                    .setMediaId(Integer.toString(song.getInt("id")))
                    .setTitle(song.getString("title"))
                    .setSubtitle(song.optString("artist", ""))
                    .build(), song.getInt("id")));
            }
        } catch (org.json.JSONException ignored) {
            // The renderer wrote it; an unreadable one shows no queue.
        }
        session.setQueue(queue.isEmpty() ? null : queue);
        session.setQueueTitle(queue.isEmpty() || title == null || title.isEmpty() ? null : title);
    }

    /** Decode the notification fallback once, sampled to limit its size. */
    private android.graphics.Bitmap artwork() {
        if (artwork == null) artwork = splash(getResources(), ARTWORK_PX);
        return artwork;
    }

    static android.graphics.Bitmap splash(android.content.res.Resources resources, int size) {
        android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        android.graphics.BitmapFactory.decodeResource(resources, R.drawable.launch_sphere, bounds);
        android.graphics.BitmapFactory.Options options = new android.graphics.BitmapFactory.Options();
        options.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(bounds.outWidth, bounds.outHeight) / size));
        options.inScaled = false;
        return android.graphics.BitmapFactory.decodeResource(resources, R.drawable.launch_sphere, options);
    }

    private static final int ARTWORK_PX = 512;

    @SuppressWarnings("deprecation")
    private Notification.Action action(int icon, String title, PendingIntent intent) {
        return new Notification.Action.Builder(icon, title, intent).build();
    }

    /** What the notification says is going on: playing, paused, or scheduled, and until when, if it ends. */
    private static String statusText(Context context, SoundscapeSession soundscape, boolean playing) {
        String status = soundscape.source() == SoundscapeSession.Source.SCHEDULE ? "Scheduled" : playing ? "Playing" : "Paused";
        long endsAt = soundscape.state().endsAtMs;
        if (endsAt < 0) return status;
        return status + " until " + android.text.format.DateFormat.getTimeFormat(context).format(new java.util.Date(endsAt));
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Closing the app stops what the listener chose; the schedule carries on.
        stop();
        super.onTaskRemoved(rootIntent);
    }

    private Notification buildNotification(String title, String status, boolean playing, android.graphics.Bitmap image) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Soundscape playback", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }
        int immutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent open = PendingIntent.getActivity(this, 0,
            new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), immutable);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        return builder
            .setSmallIcon(R.drawable.ic_stat_soundscape)
            .setLargeIcon(image)
            .setContentTitle(title)
            .setContentText(status)
            .setContentIntent(open)
            .setDeleteIntent(control(ACTION_STOP, 5))
            .setOngoing(playing)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(android.R.drawable.ic_media_previous, "Previous", control(ACTION_PREVIOUS, 1)))
            .addAction(playing
                ? action(android.R.drawable.ic_media_pause, "Pause", control(ACTION_PAUSE, 2))
                : action(android.R.drawable.ic_media_play, "Play", control(ACTION_PLAY, 3)))
            .addAction(action(android.R.drawable.ic_media_next, "Next", control(ACTION_NEXT, 4)))
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    @Override
    public void onDestroy() {
        // No browser is bound any more, so nothing asks for its pictures.
        AlbumArtProvider.release();
        music.releaseCovers();
        unregisterReceiver(displayOn);
        MAIN.removeCallbacks(tick);
        MAIN.removeCallbacks(expireMenu);
        if (running == this) running = null;
        session.setActive(false);
        session.release();
        holdWakeLock(false);
        super.onDestroy();
    }
}
