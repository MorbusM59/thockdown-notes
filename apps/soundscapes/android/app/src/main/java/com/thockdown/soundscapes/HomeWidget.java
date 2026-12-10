package com.thockdown.soundscapes;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.util.HashMap;
import java.util.Map;

/**
 * The home-screen widget: a fourth view of the one session the notification,
 * the lock screen and Android Auto show (SoundscapePlaybackService), drawn by
 * the launcher from RemoteViews, so nothing of ours runs while it is merely
 * on screen.
 *
 * SIZES. Four layouts, handed to the launcher together on Android 12+ (it
 * picks one as the widget is resized, without asking us): 2x1 art, play and
 * next; 2x2 (narrow and tall) art and play over the music and soundscape
 * toggles; 4x1 adds the text; 4x2 adds a second row (music, soundscape,
 * schedule, visualizer, next) under the text and play; 4x3 adds the song's
 * progress and steppers for the soundstage and the soundscape. Before
 * Android 12 the 4x1 layout is drawn at every size. The second row and the
 * first share one grid of five equal cells, so next sits exactly under play.
 *
 * UPDATES. Pushed only when something shown changed: every state change
 * already asks the service to redraw (refreshIfRunning, sourceChanged), and
 * that is where `changed` is called, coalesced to one pass per main-thread
 * turn and skipped when the drawn state is the same. No updatePeriodMillis
 * and no alarms. The song's elapsed time is a Chronometer, which the
 * launcher ticks itself; the bar is redrawn at each tenth of the song, and
 * only while the screen is on (PROGRESS_STEPS): the next change redraws it
 * after the screen comes back.
 *
 * TAPS. Play, pause and next go to the service exactly as the notification's
 * do; the toggles and steppers come here as broadcasts and act on the
 * sessions directly. A tap on a widget is a user interaction, which is what
 * lets either start the foreground service from the background. The art
 * opens the app on the dashboard's pool song list, the text on the
 * dashboard, the visualizer button on the visualizer (MainActivity's launch
 * targets).
 *
 * The launcher draws with the system font: a widget cannot load the app's
 * fonts.
 */
public class HomeWidget extends AppWidgetProvider {
    private static final String ACTION_MUSIC = "com.thockdown.soundscapes.widget.MUSIC";
    private static final String ACTION_SOUNDSCAPE = "com.thockdown.soundscapes.widget.SOUNDSCAPE";
    private static final String ACTION_SCHEDULE = "com.thockdown.soundscapes.widget.SCHEDULE";
    private static final String ACTION_STAGE_PREVIOUS = "com.thockdown.soundscapes.widget.STAGE_PREVIOUS";
    private static final String ACTION_STAGE_NEXT = "com.thockdown.soundscapes.widget.STAGE_NEXT";
    private static final String ACTION_SOUNDSCAPE_PREVIOUS = "com.thockdown.soundscapes.widget.SOUNDSCAPE_PREVIOUS";
    private static final String ACTION_SOUNDSCAPE_NEXT = "com.thockdown.soundscapes.widget.SOUNDSCAPE_NEXT";

    /** The bar moves in this many steps over a song: a redraw each, and none with the screen off. */
    private static final int PROGRESS_STEPS = 10;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Context appContext;
    /** Whether any widget is placed: null until asked, then kept by the provider's callbacks. */
    private static Boolean placed;
    private static boolean pending;
    /** What was last drawn, so a change that shows nothing new sends nothing. */
    private static String drawnKey;
    private static final Runnable REDRAW = HomeWidget::redraw;

    /** Something the widget may show changed: redraw once this turn, if any widget is placed. */
    static void changed() {
        if (appContext == null || Boolean.FALSE.equals(placed) || pending) return;
        pending = true;
        MAIN.post(() -> {
            pending = false;
            redraw();
        });
    }

    /** The sessions hand their context over too, so a widget placed earlier follows from their first change. */
    static void remember(Context context) {
        if (appContext == null) appContext = context.getApplicationContext();
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        remember(context);
        placed = true;
        drawnKey = null;
        redraw();
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        // Android 12+ picks among the sizes itself; before it, only one layout is ever drawn.
        remember(context);
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        remember(context);
        placed = null;
    }

    @Override
    public void onDisabled(Context context) {
        placed = false;
        drawnKey = null;
        MAIN.removeCallbacks(REDRAW);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        remember(context);
        String action = intent.getAction();
        if (action != null && action.startsWith("com.thockdown.soundscapes.widget.")) {
            Transport.request(context, Transport.Source.WIDGET, intentOf(action), action.substring(action.lastIndexOf('.') + 1), () -> act(context, action));
            return;
        }
        super.onReceive(context, intent);
    }

    /** What a widget button asks the Transport for. */
    private static Transport.Intent intentOf(String action) {
        switch (action) {
            case ACTION_MUSIC:
            case ACTION_SOUNDSCAPE: return Transport.Intent.CHANNEL;
            case ACTION_SCHEDULE: return Transport.Intent.SCHEDULE_STATE;
            case ACTION_STAGE_PREVIOUS:
            case ACTION_STAGE_NEXT: return Transport.Intent.STAGE;
            default: return Transport.Intent.STEP_SOUNDSCAPE;
        }
    }

    // Runs inside a Transport request (TransportContractTest).
    private static void act(Context context, String action) {
        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        switch (action) {
            case ACTION_MUSIC: SoundscapePlaybackService.switchMusicChannel(context, !music.channelOn()); break;
            case ACTION_SOUNDSCAPE: SoundscapePlaybackService.switchSoundscapeChannel(context, !soundscape.channelOn()); break;
            case ACTION_SCHEDULE: SoundscapeSchedule.setEnabled(context, !SoundscapeSchedule.load(context).enabled); break;
            case ACTION_STAGE_PREVIOUS: music.stepStage(-1); break;
            case ACTION_STAGE_NEXT: music.stepStage(1); break;
            case ACTION_SOUNDSCAPE_PREVIOUS: soundscape.controlStep(-1); break;
            case ACTION_SOUNDSCAPE_NEXT: soundscape.controlStep(1); break;
            default: return;
        }
        changed();
    }

    private static void redraw() {
        Context context = appContext;
        if (context == null) return;
        MAIN.removeCallbacks(REDRAW);
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, HomeWidget.class));
        placed = ids.length > 0;
        if (!placed) return;

        MusicSession music = MusicSession.get(context);
        SoundscapeSession soundscape = SoundscapeSession.get(context);
        SoundscapePlaybackService.Shown shown = SoundscapePlaybackService.shown(context, music, soundscape, AudioConnection.get(context));
        boolean musicOn = music.channelOn();
        boolean soundscapeOn = soundscape.channelOn();
        boolean scheduleOn = SoundscapeSchedule.load(context).enabled;
        boolean scheduleCanSwitchOn = scheduleOn || SoundscapeSchedule.canArm(context);
        String stage = music.stageName();
        String soundscapeName = soundscape.name();

        long durationMs = shown.song == null ? 0 : Math.round(shown.song.optDouble("durationSec", 0) * 1000);
        long positionMs = durationMs > 0 ? Math.max(0, Math.min(durationMs, Math.round(music.heardPosition() * 1000))) : 0;
        int step = durationMs > 0 ? (int) (positionMs * PROGRESS_STEPS / durationMs) : 0;
        // The chronometer's base to the second: a redraw that only moved the playhead by playing sends nothing.
        long base = (SystemClock.elapsedRealtime() - positionMs) / 1000;

        String key = shown.playing + "|" + shown.title + "|" + shown.subtitle + "|" + musicOn + "|" + soundscapeOn
            + "|" + scheduleOn + "|" + scheduleCanSwitchOn + "|" + stage + "|" + soundscapeName
            + "|" + durationMs + "|" + step + "|" + (shown.playing ? base : positionMs / 1000);
        if (!key.equals(drawnKey)) {
            drawnKey = key;
            Drawn drawn = new Drawn(context, shown, musicOn, soundscapeOn, scheduleOn, scheduleCanSwitchOn,
                stage, soundscapeName, durationMs, positionMs, step);
            manager.updateAppWidget(ids, drawn.views());
        }

        // The next tenth of the song, while it plays and someone can see it.
        if (shown.playing && durationMs > 0 && step < PROGRESS_STEPS
                && ((PowerManager) context.getSystemService(Context.POWER_SERVICE)).isInteractive()) {
            long nextAt = (step + 1) * durationMs / PROGRESS_STEPS;
            MAIN.postDelayed(REDRAW, Math.max(250, nextAt - positionMs));
        }
    }

    /** One drawing of the widget, in every size. */
    private static final class Drawn {
        private final Context context;
        private final SoundscapePlaybackService.Shown shown;
        private final boolean musicOn, soundscapeOn, scheduleOn, scheduleCanSwitchOn;
        private final String stage, soundscapeName;
        private final long durationMs, positionMs;
        private final int step;

        Drawn(Context context, SoundscapePlaybackService.Shown shown, boolean musicOn, boolean soundscapeOn,
              boolean scheduleOn, boolean scheduleCanSwitchOn, String stage, String soundscapeName,
              long durationMs, long positionMs, int step) {
            this.context = context;
            this.shown = shown;
            this.musicOn = musicOn;
            this.soundscapeOn = soundscapeOn;
            this.scheduleOn = scheduleOn;
            this.scheduleCanSwitchOn = scheduleCanSwitchOn;
            this.stage = stage;
            this.soundscapeName = soundscapeName;
            this.durationMs = durationMs;
            this.positionMs = positionMs;
            this.step = step;
        }

        RemoteViews views() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return bind(R.layout.widget_wide);
            Map<SizeF, RemoteViews> sizes = new HashMap<>();
            sizes.put(new SizeF(100f, 40f), bind(R.layout.widget_small));
            sizes.put(new SizeF(100f, 100f), bind(R.layout.widget_square));
            sizes.put(new SizeF(200f, 40f), bind(R.layout.widget_wide));
            sizes.put(new SizeF(200f, 100f), bind(R.layout.widget_tall));
            sizes.put(new SizeF(200f, 170f), bind(R.layout.widget_large));
            return new RemoteViews(sizes);
        }

        /** Everything a layout may hold; a view a layout lacks is passed over by the launcher. */
        private RemoteViews bind(int layout) {
            RemoteViews views = new RemoteViews(context.getPackageName(), layout);
            views.setOnClickPendingIntent(R.id.widget_art, open("pool", 10));
            views.setOnClickPendingIntent(R.id.widget_text, open(null, 11));
            views.setTextViewText(R.id.widget_title, shown.title);
            views.setTextViewText(R.id.widget_subtitle, shown.subtitle);

            views.setImageViewResource(R.id.widget_play, shown.playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play);
            views.setContentDescription(R.id.widget_play, shown.playing ? "Pause" : "Play");
            views.setOnClickPendingIntent(R.id.widget_play, transport(
                shown.playing ? SoundscapePlaybackService.ACTION_PAUSE : SoundscapePlaybackService.ACTION_PLAY, 20));
            views.setOnClickPendingIntent(R.id.widget_next, transport(SoundscapePlaybackService.ACTION_NEXT, 21));

            toggle(views, R.id.widget_music, musicOn, musicOn ? R.drawable.ic_action_music : R.drawable.ic_action_music_off,
                musicOn ? "Music off" : "Music on", broadcast(ACTION_MUSIC, 30));
            toggle(views, R.id.widget_soundscape, soundscapeOn, soundscapeOn ? R.drawable.ic_action_soundscape : R.drawable.ic_action_soundscape_off,
                soundscapeOn ? "Soundscape off" : "Soundscape on", broadcast(ACTION_SOUNDSCAPE, 31));
            // Switching the schedule on needs exact alarms, which only the app can ask for.
            toggle(views, R.id.widget_schedule, scheduleOn, R.drawable.ic_widget_schedule,
                scheduleOn ? "Schedule off" : "Schedule on",
                scheduleCanSwitchOn ? broadcast(ACTION_SCHEDULE, 32) : open(null, 12));
            views.setOnClickPendingIntent(R.id.widget_visualizer, open("visualizer", 13));

            boolean withSong = durationMs > 0;
            views.setViewVisibility(R.id.widget_progress_row, withSong ? View.VISIBLE : View.INVISIBLE);
            if (withSong) {
                views.setProgressBar(R.id.widget_progress, PROGRESS_STEPS, step, false);
                views.setChronometer(R.id.widget_elapsed, SystemClock.elapsedRealtime() - positionMs, null, shown.playing);
                views.setTextViewText(R.id.widget_duration, clock(durationMs));
            }

            views.setViewVisibility(R.id.widget_stage_row, shown.withMusic ? View.VISIBLE : View.INVISIBLE);
            views.setTextViewText(R.id.widget_stage, stage);
            views.setOnClickPendingIntent(R.id.widget_stage_previous, broadcast(ACTION_STAGE_PREVIOUS, 40));
            views.setOnClickPendingIntent(R.id.widget_stage_next, broadcast(ACTION_STAGE_NEXT, 41));
            views.setTextViewText(R.id.widget_soundscape_name, soundscapeName);
            views.setOnClickPendingIntent(R.id.widget_soundscape_previous, broadcast(ACTION_SOUNDSCAPE_PREVIOUS, 42));
            views.setOnClickPendingIntent(R.id.widget_soundscape_next, broadcast(ACTION_SOUNDSCAPE_NEXT, 43));
            return views;
        }

        private void toggle(RemoteViews views, int id, boolean on, int icon, String description, PendingIntent intent) {
            views.setImageViewResource(id, icon);
            views.setInt(id, "setBackgroundResource", on ? R.drawable.widget_button_on : R.drawable.widget_button);
            views.setContentDescription(id, description);
            views.setOnClickPendingIntent(id, intent);
        }

        private PendingIntent transport(String action, int requestCode) {
            Intent intent = new Intent(context, SoundscapePlaybackService.class).setAction(action);
            return PendingIntent.getForegroundService(context, requestCode, intent, PendingIntent.FLAG_IMMUTABLE);
        }

        private PendingIntent broadcast(String action, int requestCode) {
            return PendingIntent.getBroadcast(context, requestCode,
                new Intent(context, HomeWidget.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
        }

        /** The app, on the dashboard, or on `target` (MainActivity.LAUNCH_TARGET). */
        private PendingIntent open(String target, int requestCode) {
            Intent intent = new Intent(context, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            intent.putExtra(MainActivity.LAUNCH_TARGET, target == null ? "dashboard" : target);
            return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        }

        private static String clock(long ms) {
            long seconds = ms / 1000;
            return seconds / 60 + ":" + String.format(java.util.Locale.ROOT, "%02d", seconds % 60);
        }
    }
}
