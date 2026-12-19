package com.thockdown.soundscapes;

import static com.thockdown.soundscapes.SoundscapePlaybackService.*;

import android.content.ComponentName;
import android.content.Intent;
import android.media.browse.MediaBrowser;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.support.v4.media.session.MediaSessionCompat;

import androidx.car.app.CarAppService;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.SessionInfo;
import androidx.car.app.media.MediaConstants;
import androidx.car.app.media.MediaPlaybackManager;
import androidx.car.app.media.model.MediaPlaybackTemplate;
import androidx.car.app.model.*;
import androidx.car.app.validation.HostValidator;
import androidx.core.graphics.drawable.IconCompat;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleEventObserver;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** API 8 hosts render the tabs. The existing browser owns playback and every edit. */
public final class SoundkeeperCarService extends CarAppService {
    @Override public HostValidator createHostValidator() {
        return new HostValidator.Builder(this)
            .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample).build();
    }

    @Override public Session onCreateSession(SessionInfo info) {
        return new Session() {
            private Home home;

            @Override public Screen onCreateScreen(Intent intent) {
                home = new Home(getCarContext());
                onNewIntent(intent);
                return home;
            }

            @Override public void onNewIntent(Intent intent) {
                if (home != null && MediaConstants.ACTION_SHOW_MEDIA_PLAYBACK.equals(intent.getAction())) {
                    home.openPlayer();
                }
            }
        };
    }

    static final class Player extends Screen {
        private final Home home;

        Player(Home home) {
            super(home.getCarContext());
            this.home = home;
        }

        @Override public Template onGetTemplate() {
            Header.Builder header = new Header.Builder().setStartHeaderAction(Action.BACK).setTitle("Soundkeeper");
            header.addEndHeaderAction(new Action.Builder().setIcon(home.icon(R.drawable.ic_fa_list))
                .setTitle("Queue").setOnClickListener(() -> getScreenManager().push(new Queue(home))).build());
            return new MediaPlaybackTemplate.Builder().setHeader(header.build()).build();
        }
    }

    private static final class Queue extends Screen {
        private final Home home;

        Queue(Home home) {
            super(home.getCarContext());
            this.home = home;
        }

        @Override public Template onGetTemplate() {
            List<MediaSession.QueueItem> queue = home.controller == null ? null : home.controller.getQueue();
            RowSection.Builder rows = new RowSection.Builder();
            if (queue == null || queue.isEmpty()) {
                rows.addItem(new Row.Builder().setTitle("No songs queued").build());
            } else for (MediaSession.QueueItem item : queue) {
                rows.addItem(new Row.Builder().setTitle(item.getDescription().getTitle())
                    .setOnClickListener(() -> home.chooseTrack(item.getQueueId())).build());
            }
            return new SectionedItemTemplate.Builder().setHeader(new Header.Builder()
                .setStartHeaderAction(Action.BACK).setTitle("Queue").build()).addSection(rows.build()).build();
        }
    }

    static final class Home extends Screen implements TabTemplate.TabCallback {
        private static final String[] IDS = { CONTROLS_ID, SOUNDSCAPES_ID, SETS_ID, FILTERS_ID };
        private static final String[] NAMES = { "Home", "Scenes", "Sets", "Tags" };
        private static final int[] ICONS = { R.drawable.ic_fa_house, R.drawable.ic_fa_cloud_moon,
            R.drawable.ic_fa_layer_group, R.drawable.ic_fa_filter };
        private final Map<String, List<MediaBrowser.MediaItem>> lists = new HashMap<>();
        private final MediaBrowser browser;
        private MediaController controller;
        private String tab = CONTROLS_ID;
        private boolean pendingPlayer;
        private boolean failed;
        private long current = MediaSession.QueueItem.UNKNOWN_ID;
        private boolean playing;

        Home(CarContext context) {
            super(context);
            browser = new MediaBrowser(context, new ComponentName(context, SoundscapePlaybackService.class),
                new MediaBrowser.ConnectionCallback() {
                    @Override public void onConnected() { connectSession(); }
                    @Override public void onConnectionFailed() { unavailable(); }
                    @Override public void onConnectionSuspended() { unavailable(); }
                }, null);
            getLifecycle().addObserver((LifecycleEventObserver) (owner, event) -> {
                if (event == Lifecycle.Event.ON_CREATE) browser.connect();
                if (event == Lifecycle.Event.ON_DESTROY) {
                    if (controller != null) controller.unregisterCallback(changes);
                    browser.disconnect();
                }
            });
        }

        private void unavailable() {
            if (controller != null) controller.unregisterCallback(changes);
            controller = null;
            failed = true;
            invalidate();
        }

        private final MediaController.Callback changes = new MediaController.Callback() {
            @Override public void onQueueChanged(List<MediaSession.QueueItem> queue) { invalidate(); }

            @Override public void onPlaybackStateChanged(PlaybackState state) {
                if (state == null) return;
                boolean active = state.getState() == PlaybackState.STATE_PLAYING;
                if (playing == active && current == state.getActiveQueueItemId()) return;
                playing = active;
                current = state.getActiveQueueItemId();
                invalidate();
            }
        };

        private void connectSession() {
            failed = false;
            MediaSession.Token token = browser.getSessionToken();
            getCarContext().getCarService(MediaPlaybackManager.class)
                .registerMediaPlaybackToken(MediaSessionCompat.Token.fromToken(token));
            attachController(new MediaController(getCarContext(), token));
            for (String id : IDS) {
                browser.subscribe(id, new MediaBrowser.SubscriptionCallback() {
                    @Override public void onChildrenLoaded(String parent, List<MediaBrowser.MediaItem> items) {
                        lists.put(parent, items);
                        invalidate();
                    }

                    @Override public void onError(String parent) {
                        lists.put(parent, java.util.Collections.emptyList());
                        invalidate();
                    }
                });
            }
            invalidate();
            if (pendingPlayer) openPlayer();
        }

        void attachController(MediaController connected) {
            controller = connected;
            controller.registerCallback(changes);
            changes.onPlaybackStateChanged(controller.getPlaybackState());
        }

        private void openPlayer() {
            pendingPlayer = controller == null;
            if (!pendingPlayer && !(getScreenManager().getTop() instanceof Player)) {
                getScreenManager().push(new Player(this));
            }
        }

        private CarIcon icon(int res) {
            return new CarIcon.Builder(IconCompat.createWithResource(getCarContext(), res)).build();
        }

        private void chooseTrack(long id) {
            if (controller != null) controller.getTransportControls().skipToQueueItem(id);
        }

        private void pick(String id) {
            if (controller != null) controller.getTransportControls().playFromMediaId(id, null);
        }

        private GridItem tile(CharSequence title, String detail, int res, OnClickListener click) {
            GridItem.Builder item = new GridItem.Builder().setTitle(title).setImage(icon(res)).setOnClickListener(click);
            if (!detail.isEmpty()) item.setText(detail);
            return item.build();
        }

        private void start() {
            if (controller == null) return;
            if (!playing) pick(OPEN_PLAYER);
            openPlayer();
        }

        private void home(SectionedItemTemplate.Builder page) {
            MusicSession music = MusicSession.get(getCarContext());
            SoundscapeSession scenes = SoundscapeSession.get(getCarContext());
            List<MediaSession.QueueItem> songs = controller.getQueue();
            List<MediaBrowser.MediaItem> entries = lists.get(SOUNDSCAPES_ID);
            List<GridItem> tracks = new ArrayList<>();
            List<GridItem> sounds = new ArrayList<>();
            if (current != MediaSession.QueueItem.UNKNOWN_ID) {
                tracks.add(tile(music.title(), "Music", R.drawable.ic_fa_music_active, () -> {
                    if (controller != null && !playing) pick(PLAY_MUSIC);
                }));
            }
            if (songs != null) {
                for (MediaSession.QueueItem song : songs) {
                    if (tracks.size() == 3) break;
                    long id = song.getQueueId();
                    if (id == current) continue;
                    tracks.add(tile(song.getDescription().getTitle(), "Song", R.drawable.ic_fa_music, () -> chooseTrack(id)));
                }
            }
            if (tracks.isEmpty()) tracks.add(tile("Play music", "", R.drawable.ic_fa_music, () -> {
                pick(PLAY_MUSIC);
            }));
            if (entries != null && !entries.isEmpty()) {
                int first = 0;
                for (int i = 0; i < entries.size(); i++) {
                    if (entries.get(i).getMediaId().equals(scenes.currentId())) first = i;
                }
                for (int i = 0; i < Math.min(3, entries.size()); i++) {
                    MediaBrowser.MediaItem entry = entries.get((first + i) % entries.size());
                    sounds.add(tile(entry.getDescription().getTitle(), i == 0 ? "Soundscape" : "Scene",
                        i == 0 ? R.drawable.ic_fa_cloud_moon_active : R.drawable.ic_fa_cloud_moon,
                        () -> pick(entry.getMediaId())));
                }
            }
            // Each pair stays together even if the host chooses a different grid width.
            for (int i = 0; i < Math.max(tracks.size(), sounds.size()); i++) {
                GridSection.Builder pair = new GridSection.Builder().setItemSize(GridSection.ITEM_SIZE_LARGE);
                if (i < tracks.size()) pair.addItem(tracks.get(i));
                if (i < sounds.size()) pair.addItem(sounds.get(i));
                page.addSection(pair.build());
            }
            page.addSection(new GridSection.Builder()
                .addItem(tile(playing ? "Pause" : "Play", "", playing ? R.drawable.ic_fa_pause : R.drawable.ic_fa_play, () -> {
                    if (controller == null) return;
                    if (playing) controller.getTransportControls().pause();
                    else start();
                }))
                .addItem(tile(music.channelOn() ? "Music off" : "Music on", "",
                    music.channelOn() ? R.drawable.ic_fa_music_active : R.drawable.ic_fa_music,
                    () -> pick(CONTROL_PREFIX + ACTION_MUSIC_CHANNEL)))
                .addItem(tile(scenes.channelOn() ? "Scene off" : "Scene on", "",
                    scenes.channelOn() ? R.drawable.ic_fa_cloud_moon_active : R.drawable.ic_fa_cloud_moon,
                    () -> pick(CONTROL_PREFIX + ACTION_SOUNDSCAPE_CHANNEL)))
                .addItem(tile("Player", "", R.drawable.ic_fa_list, this::openPlayer)).build());
        }

        @Override public Template onGetTemplate() {
            if (failed) return new MessageTemplate.Builder("Playback service unavailable").build();
            if (controller == null) return new TabTemplate.Builder(this).setLoading(true).build();
            TabTemplate.Builder tabs = new TabTemplate.Builder(this).setHeaderAction(Action.APP_ICON);
            for (int i = 0; i < IDS.length; i++) {
                tabs.addTab(new Tab.Builder().setContentId(IDS[i]).setTitle(NAMES[i]).setIcon(icon(ICONS[i])).build());
            }
            SectionedItemTemplate.Builder page = new SectionedItemTemplate.Builder()
                .setScrollStatePersistenceStrategy(SectionedItemTemplate.SCROLL_STATE_PRESERVE_INDEX);
            if (CONTROLS_ID.equals(tab)) home(page);
            else {
                RowSection.Builder rows = new RowSection.Builder();
                List<MediaBrowser.MediaItem> items = lists.get(tab);
                if (items == null || items.isEmpty()) {
                    rows.addItem(new Row.Builder().setTitle(items == null ? "Loading…" : "No items").build());
                } else for (MediaBrowser.MediaItem item : items) {
                    rows.addItem(new Row.Builder().setTitle(item.getDescription().getTitle())
                        .setOnClickListener(() -> pick(item.getMediaId())).build());
                }
                page.addSection(rows.build());
            }
            page.addAction(new Action.Builder().setIcon(icon(playing ? R.drawable.ic_fa_list : R.drawable.ic_fa_play))
                .setBackgroundColor(CarColor.PRIMARY).setOnClickListener(this::start).build());
            return tabs.setActiveTabContentId(tab).setTabContents(new TabContents.Builder(page.build()).build()).build();
        }

        @Override public void onTabSelected(String id) {
            if (tab.equals(id)) return;
            tab = id;
            invalidate();
        }
    }
}
