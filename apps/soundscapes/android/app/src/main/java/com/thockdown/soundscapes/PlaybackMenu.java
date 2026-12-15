package com.thockdown.soundscapes;

import java.util.ArrayList;
import java.util.List;

/** Session commands carry their meaning, never a screen position. A late press
 * from a previous menu can't invoke the new command in the same slot. */
final class PlaybackMenu {
    static final long TIMEOUT_MS = 10_000;
    enum Mode {
        MUSIC("Music volume", R.drawable.ic_auto_library_music),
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

    // Put the three direct choices first, then the two overflow choices.
    static final String[] SCENES = { "storm", "temple", "cloudburst", "stormy-night", "wild-sea" };
    static final String[] STAGES = { "muted", "crisp", "thocky", "wide", "amped" };
    static final int[] TIMES = { 120, 900 };
    private static final int[] SCENE_ICONS = { R.drawable.ic_auto_flash_on, R.drawable.ic_auto_temple_buddhist,
        R.drawable.ic_auto_cloud, R.drawable.ic_auto_thunderstorm, R.drawable.ic_auto_waves };
    private static final int[] STAGE_ICONS = { R.drawable.ic_auto_grain, R.drawable.ic_auto_auto_awesome,
        R.drawable.ic_auto_piano, R.drawable.ic_auto_surround_sound, R.drawable.ic_auto_bolt };
    private static final int[] TIME_ICONS = { R.drawable.ic_auto_preset_2m, R.drawable.ic_auto_preset_15m };

    Mode mode;
    // Both volume channels share one main action. Keep their command IDs distinct.
    private Mode volumeChannel = Mode.MUSIC;
    long deadline;
    final List<Button> buttons = new ArrayList<>();

    void enter(Mode next, long now) {
        mode = next;
        if (next == Mode.MUSIC || next == Mode.AMBIENCE) volumeChannel = next;
        deadline = next == null ? 0 : now + TIMEOUT_MS;
    }

    void touch(long now) {
        if (mode != null) deadline = now + TIMEOUT_MS;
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

    /** List the choices in action order, leaving out the shared navigation controls. */
    String choiceLabels() {
        StringBuilder labels = new StringBuilder();
        for (Button button : buttons) {
            switch (button.command) {
                case "back":
                case "forward":
                case "exit":
                    continue;
            }
            if (labels.length() > 0) labels.append(" | ");
            labels.append(button.label);
        }
        return labels.toString();
    }

    /** Return a command only if the host is showing a currently valid action. */
    String command(String id, long now) {
        if (mode != null && now >= deadline) return null;
        for (Button button : buttons) {
            if (button.id.equals(id)) return button.command;
        }
        return null;
    }

    void buildMain(boolean scheduled) {
        buttons.clear();
        add(volumeChannel.name(), "Volume", R.drawable.ic_auto_volume_up);
        for (Mode choice : new Mode[] { Mode.SONG, Mode.SCENE, Mode.STAGE, Mode.TIMER }) {
            add(choice.name(), choice.label, choice.icon);
        }
        add(scheduled ? "scheduleOff" : "scheduleOn", scheduled ? "Schedule off" : "Schedule on",
            scheduled ? R.drawable.ic_auto_schedule_off : R.drawable.ic_widget_schedule);
    }

    /** `picks`: the names of the mode's quick picks (SCENES or STAGES, in order), read from the shared catalog. */
    void build(boolean channel, boolean timerOn, String order, String[] picks) {
        buttons.clear();
        // The first two custom actions can occupy the unreserved skip slots.
        boolean numeric = mode == Mode.MUSIC || mode == Mode.AMBIENCE || mode == Mode.TIMER;
        add("back", numeric ? "Decrease" : "Previous", numeric ? R.drawable.ic_auto_remove : R.drawable.ic_auto_arrow_back);
        add("forward", numeric ? "Increase" : "Next", numeric ? R.drawable.ic_auto_add : R.drawable.ic_auto_arrow_forward);
        boolean volume = mode == Mode.MUSIC || mode == Mode.AMBIENCE;
        add("exit", (volume ? "Volume" : mode.label) + " · Return to playback",
            volume ? R.drawable.ic_auto_volume_up : mode.icon);
        switch (mode) {
            case MUSIC:
            case AMBIENCE:
                add("MUSIC", mode == Mode.MUSIC ? "[Music]" : "Music", Mode.MUSIC.icon);
                add("AMBIENCE", mode == Mode.AMBIENCE ? "[Soundscape]" : "Soundscape", Mode.AMBIENCE.icon);
                add(channel ? "off" : "on", channel ? "Mute" : "Unmute",
                    channel ? R.drawable.ic_auto_volume_off : R.drawable.ic_auto_volume_up);
                break;
            case SONG:
                boolean folder = "folder".equals(order);
                boolean mix = !folder && !"artist".equals(order);
                add("order", mix ? "Mix" : folder ? "Folder" : "Artist",
                    mix ? R.drawable.ic_auto_shuffle : folder ? R.drawable.ic_auto_folder : R.drawable.ic_auto_person);
                if (mix) {
                    add("dislike", "Dislike song", R.drawable.ic_auto_thumb_down);
                    add("like", "Like song", R.drawable.ic_auto_thumb_up);
                } else {
                    add(folder ? "previousFolder" : "previousArtist", "Previous " + order, R.drawable.ic_auto_skip_previous);
                    add(folder ? "nextFolder" : "nextArtist", "Next " + order, R.drawable.ic_auto_skip_next);
                }
                break;
            case SCENE:
            case STAGE:
                for (int i = 0; i < 5; i++) {
                    add("pick" + i, picks[i], mode == Mode.SCENE ? SCENE_ICONS[i] : STAGE_ICONS[i]);
                }
                break;
            case TIMER:
                add(timerOn ? "disable" : "start", timerOn ? "Disable timer" : "Start timer",
                    timerOn ? R.drawable.ic_auto_timer_off : R.drawable.ic_auto_timer);
                for (int i = 0; i < TIMES.length; i++) add("pick" + i, duration(TIMES[i]), TIME_ICONS[i]);
                break;
        }
    }
}
