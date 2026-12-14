package com.thockdown.soundscapes;

import java.util.ArrayList;
import java.util.List;

/** Session commands carry their meaning, never a screen position. A late press
 * from a previous menu can't invoke the new command in the same slot. */
final class PlaybackMenu {
    static final long TIMEOUT_MS = 10_000;
    enum Mode {
        MUSIC("Music volume", R.drawable.ic_auto_volume_up),
        AMBIENCE("Soundscape volume", R.drawable.ic_auto_water_drop),
        SONG("Song", R.drawable.ic_auto_music_note),
        SCENE("Soundscape", R.drawable.ic_auto_landscape),
        STAGE("Soundstage", R.drawable.ic_auto_equalizer),
        TIMER("Timer", R.drawable.ic_auto_timer);

        final String label;
        final int icon;
        Mode(String label, int icon) { this.label = label; this.icon = icon; }
    }

    static final class Button {
        final String id;
        final String command;
        final String label;
        final int icon;
        Button(Mode mode, String command, String label, int icon) {
            this.command = command;
            this.id = "soundkeeper." + (mode == null ? "main" : mode.name()) + "." + command;
            this.label = label;
            this.icon = icon;
        }
    }

    static final String[] SCENES = { "stormy-night", "wild-sea", "storm", "temple", "cloudburst" };
    static final String[] STAGES = { "muted", "wide", "crisp", "amped", "thocky" };
    static final int[] TIMES = { 120, 300, 900, 3600 };
    private static final String[] SCENE_NAMES = { "Stormy Night", "Wild Sea", "Thunderstorm", "Temple", "Cloud Burst" };
    private static final String[] STAGE_NAMES = { "Muted", "Wide", "Crisp", "Amped", "Thocky" };
    private static final int[] SCENE_ICONS = { R.drawable.ic_auto_thunderstorm, R.drawable.ic_auto_waves,
        R.drawable.ic_auto_flash_on, R.drawable.ic_auto_temple_buddhist, R.drawable.ic_auto_cloud };
    private static final int[] STAGE_ICONS = { R.drawable.ic_auto_grain, R.drawable.ic_auto_surround_sound,
        R.drawable.ic_auto_auto_awesome, R.drawable.ic_auto_bolt, R.drawable.ic_auto_piano };
    private static final int[] LEVEL_ICONS = { R.drawable.ic_auto_preset_25, R.drawable.ic_auto_preset_50,
        R.drawable.ic_auto_preset_75, R.drawable.ic_auto_preset_100 };
    private static final int[] TIME_ICONS = { R.drawable.ic_auto_preset_2m, R.drawable.ic_auto_preset_5m,
        R.drawable.ic_auto_preset_15m, R.drawable.ic_auto_preset_1h };

    Mode mode;
    long deadline;
    private Integer pendingSong;
    private String pendingArtist;
    private int confirmation;
    final List<Button> buttons = new ArrayList<>();

    void enter(Mode next, long now) {
        mode = next;
        deadline = next == null ? 0 : now + TIMEOUT_MS;
        cancel();
    }

    void touch(long now) {
        if (mode != null) deadline = now + TIMEOUT_MS;
    }

    void cancel() { pendingSong = null; pendingArtist = null; }

    void ask(Integer song, String artist) {
        if (mode != Mode.SONG || song == null || artist.trim().isEmpty()) return;
        pendingSong = song;
        pendingArtist = artist;
        confirmation++;
    }

    boolean confirming(Integer song, String artist) {
        if (pendingSong == null || !pendingSong.equals(song) || !pendingArtist.equals(artist)) cancel();
        return pendingSong != null;
    }

    static int volumeStep(int percent, int direction) {
        return Math.max(0, Math.min(100, percent + 5 * direction));
    }

    static String duration(int sec) {
        if (sec <= 90) return sec + " s";
        if (sec % 3600 == 0) return sec / 3600 + " h";
        return sec / 60 + " min";
    }

    private void add(String command, String label, int icon) {
        buttons.add(new Button(mode, command, label, icon));
    }

    /** Return a command only if the host is showing a currently valid action. */
    String command(String id, long now) {
        if (mode != null && now >= deadline) return null;
        for (Button button : buttons) {
            if (button.id.equals(id)) return button.command;
        }
        return null;
    }

    void build(boolean channel, boolean timerOn, boolean filtered, boolean all, String order, Integer song, String artist) {
        buttons.clear();
        if (mode == null) {
            for (Mode choice : Mode.values()) add(choice.name(), choice.label, choice.icon);
            return;
        }
        if (confirming(song, artist)) {
            add("cancel", "Cancel", R.drawable.ic_auto_close);
            add("confirm" + confirmation, "Remove " + artist + " from all sets", R.drawable.ic_auto_check);
            return;
        }
        // The first two custom actions can occupy the unreserved skip slots.
        boolean numeric = mode == Mode.MUSIC || mode == Mode.AMBIENCE || mode == Mode.TIMER;
        add("back", numeric ? "Decrease" : "Previous", numeric ? R.drawable.ic_auto_remove : R.drawable.ic_auto_arrow_back);
        add("forward", numeric ? "Increase" : "Next", numeric ? R.drawable.ic_auto_add : R.drawable.ic_auto_arrow_forward);
        add("exit", mode.label + " · Return to playback", mode.icon);
        switch (mode) {
            case MUSIC:
            case AMBIENCE:
                add(channel ? "off" : "on", channel ? "Mute" : "Unmute",
                    channel ? R.drawable.ic_auto_volume_off : R.drawable.ic_auto_volume_up);
                for (int i = 0; i < 4; i++) add("pick" + i, (i + 1) * 25 + "%", LEVEL_ICONS[i]);
                break;
            case SONG:
                add(filtered ? "clear" : "artist", filtered ? "Clear filter" : "Filter by artist",
                    filtered ? R.drawable.ic_auto_filter_alt_off : R.drawable.ic_auto_filter_alt);
                add(all ? "songSets" : "allSets", all ? "Song sets" : "All sets",
                    all ? R.drawable.ic_auto_library_music : R.drawable.ic_auto_select_all);
                boolean mix = "mix".equals(order), folder = "folder".equals(order);
                add("order", mix ? "Mix" : folder ? "Folder" : "Artist",
                    mix ? R.drawable.ic_auto_shuffle : folder ? R.drawable.ic_auto_folder : R.drawable.ic_auto_person);
                add("like", "Like more", R.drawable.ic_auto_thumb_up);
                add("remove", "Remove artist…", R.drawable.ic_auto_person_remove);
                break;
            case SCENE:
            case STAGE:
                for (int i = 0; i < 5; i++) {
                    if (mode == Mode.SCENE) add("pick" + i, SCENE_NAMES[i], SCENE_ICONS[i]);
                    else add("pick" + i, STAGE_NAMES[i], STAGE_ICONS[i]);
                }
                break;
            case TIMER:
                add(timerOn ? "disable" : "start", timerOn ? "Disable timer" : "Start timer",
                    timerOn ? R.drawable.ic_auto_timer_off : R.drawable.ic_auto_timer);
                for (int i = 0; i < 4; i++) add("pick" + i, duration(TIMES[i]), TIME_ICONS[i]);
                break;
        }
    }
}
