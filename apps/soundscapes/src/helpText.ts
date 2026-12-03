/**
 * What help mode says (the help button at the bottom right of every dock): a
 * tab's help section (Dashboard, Songs, Visualizer, Soundstages) or, on
 * Soundscapes and Schedules, the text under each subsection heading; a
 * concise account of the controls it stands in for, for a finger. Keyed by
 * the heading as it is shown. The soundscape panel's
 * own subsections are reached through its `help` option (SoundscapeControls).
 */
const HELP: Record<string, string[]> = {
  Dashboard: [
    'Tabs: The Dashboard picks what plays. The other tabs create and edit the choices.',
    'Song sets button: Tap it to show the song sets in place of the song list. Tap a set there to add it to the songs that play, or to take it out; hold one to make it the only set. Hold the button to switch the music in or out of the mix: a dashed frame shows it is in.',
    'Soundscapes button: Tap it to show the soundscapes in place of the song list, and tap one to choose it. While a soundscape plays, it fades into the one you chose; otherwise the play button starts it. Hold the button to switch the soundscape in or out of the mix: a dashed frame shows it is in. A channel that is switched out stays silent, whether you or the schedule plays it.',
    'Top row: The music volume, the options, then the soundscape volume.',
    'Options: The cogwheel opens them in place of the song list. UI Font sets the font and text size. Import & Export: the files button loads soundscapes from a file; hold it to save your own soundscapes to a file. The record button saves the soundscape you picked as an audio file; hold it and drag up or down to set the length: 2, 5, 15, 30 or 60 minutes.',
    'Debugging: Tools for tracing problems.',
    'About: The version, licenses and credits.',
    'Song: The title of the song that plays, then its artist and album. Tap it to find that song in the pool list, opening the list with the song at the top if needed.',
    'Filter button: Under the song sets button. Switches the song filter on and off; while it is on, its field takes the song\'s third row, and only songs whose title, artist, album or folder contain every word you type are picked. Start with $ for artists, § for albums, # for titles. Leaving the field applies what you typed and plays the first song that matches, unless the playing song does. Switching the filter on or off changes the next song, never the one playing.',
    'Sort button: Under the soundscapes button, showing the play order. Tap it to show the three orders in the song\'s third row. Priority puts the most-liked songs earlier in a shuffled list. Folder order sorts by folder tree. Artist and album sorts by artist, album and song title. In the last two, the next song is the next one in the list.',
    'Song pool: The Dashboard opens on the pool list. Tapping an open pane\'s button again, or the back gesture, returns to it.',
    'Position: Shows how far into the song playback is, and its length. Tap or drag to move through the song. The buttons at its ends play the previous and the next song.',
    'Visualizer button: Opens into four buttons: upright or sideways, double size, whether the spectrum shows the soundscape too, and the rocket, which starts the visualizer. The back gesture closes it, and the back gesture on the Dashboard folds the four buttons away.',
    'Schedule button: Switches the schedule on or off. A dashed frame shows the schedule is playing.',
    'Timer: Shows its length; tap it to choose a length, or off.',
    'Layouts and soundstages: Each shows its current choice. Tap one to give the bottom row to its choices, with the play button half as tall: the sun or moon switches between light and dark layouts, then the five layouts; or the six soundstages. Tap the same button again to give the row back. Edit soundstages on the Soundstages tab.',
    'Play button: Shows what a tap does: play, or pause the music and the soundscape together. While playback runs with a timer, it shows the time left instead.',
    'Playback modes: Soundscapes play in one of two modes, manual or scheduled. Both are controlled from the Dashboard.',
    'Manual: Starts when you tap the play button, or choose a soundscape while one plays, and overrides the schedule while it plays. Pausing during a schedule row switches the clock button off. An expired timer hands over to the schedule.',
    'Scheduled: Active whenever manual playback is not playing, while the clock button is on. Each schedule row plays during its time slot. Where rows compete for a time slot, the top one plays; hold the heading of a row and drag it to change the order.',
    'Help button: Explains the tab you are on. Tap it again to return.',
  ],
  Songs: [
    'Song sets: Tap a set to edit it: its songs show below. Which sets play is chosen on the Dashboard. The plus button creates a set.',
    'Open set: Shown in the dock with its song count. Tap its icon to choose another; hold the name to rename it. The folder button adds a folder and everything under it, with a bar above the dock while its songs are read; a hold on the trash deletes the set, or restores a factory set.',
    'Songs: Tap a song to play it; the music then carries on with the sets chosen on the Dashboard. Hold its cross to remove it from the set; the cross on a group removes the whole group.',
    'Hearts: How much you like a song, set in the visualizer. A broken heart means less.',
    'Grouping: The dock groups the songs by folder or by artist.',
  ],
  Visualizer: [
    'Presets: Tap one to use it; the plus copies the one in use. Every setting on this tab belongs to the preset in use, except the delay. The dock renames it, changes its icon, resets it, and a hold on the trash deletes it.',
    'Delay: Play a calibration loop and set the delay until the flashes land on the beat you hear.',
    'Signal: How loud the music must be for a full response, and what counts as a hit: the low end, sharp sounds cutting through, and the busy top.',
    'Scene settings: The sections below tune the visualizer: its edge, pane, glaze, wave, pulse and spectrum. It is opened from the Dashboard.',
    'Orb: In the visualizer, tap the orb to play or pause. Swipe right or left for the next or previous soundstage, down to mute the soundscape, up to bring it back, and up again for the next soundscape.',
    'Spectrum: Tap it to show or hide the song and the lists. Swipe right on it to like the playing song more, left to like it less. A song you like comes back sooner in the mix.',
  ],
  Soundstages: [
    'Soundstages: Create and edit the soundstages the Dashboard picks from. The active one shows in the dock.',
    'Equalization: Drag a point to shape how the music sounds.',
    'Room Parameters: The width of the music and the room it plays in.',
  ],
  Schedule: [
    'Rows: Each row plays a song set, a soundscape, or both, from its start time to its stop time on its active days. A stop time earlier than the start time ends on the next day. Equal start and stop times play for 24 hours.',
    'Overlaps: Music and soundscapes are scheduled separately. Where two rows with a song set overlap, the top one plays; the same goes for soundscapes. A row with only a song set plays alongside a lower row\'s soundscape. Music you start yourself takes priority over the schedule.',
    'Plus button: Tap to add an empty row. Drag a soundscape from Presets onto it to add a row for that soundscape.',
    'Check button: Tap to turn the row on or off. A row that is off is dimmed.',
    'Song set and soundscape: Each button shows what the row plays. Tap one to choose below the row; the first choice clears it. Drag a soundscape from Presets onto the soundscape button to change it.',
    'Times: Tap an hour or a minute to choose it in the box below the row. Tap outside to keep it.',
    'Heading: Hold it and drag onto another row to move the row there.',
    'Edit button: Shows the row\'s name in the dock, to rename it there, with the bin beside it. Hold the bin to delete the row. Tap the edit button again to put it back.',
    'Days: Tap a day to turn it on or off. The calendar button sets all days for the moment: tap for every day, hold for none, tap again to return to your days. Changing a day meanwhile keeps the days as shown.',
    'Fades: A row fades in at its start time and is silent at its stop time. Each fade lasts a tenth of the length of the row, at most five minutes.',
  ],
  Timer: [
    'Timer buttons: Tap a length to limit playback to it. Tap the active length again to turn the timer off; playback is then continuous, shown by the active infinity button. Hold a length and drag up or down to change it, from 1 minute to 24 hours.',
    'Countdown: The timer counts while a soundscape or your music plays, restarts whenever you start or switch a soundscape or start the music, and ends when you pause. Playback fades out at the end, music included, over a tenth of the length, at most five minutes, then stops; a schedule row due then crossfades in instead.',
    'Time left: Shown in brackets under the name of the playing soundscape, for a timer or a schedule row.',
  ],
  Presets: [
    'Soundscapes: Tap one to edit it. Which one plays is chosen on the Dashboard; changes to the playing one are heard at once. Hold and drag a soundscape to move it, or onto a schedule row or the plus button of the schedule.',
    'Plus button: Adds a copy of the soundscape you are editing. All changes are saved to the soundscape you are editing, factory ones included.',
    'Active Soundscape: Shows the soundscape you are editing. Tap its icon to choose another; hold it to restore the original. Hold the name to rename it.',
    'Reset button: Turns every channel off and resets the environment.',
    'Bin button: Hold to delete one of your own soundscapes. On a factory soundscape it is an undo arrow: hold it to restore the original.',
  ],
  Environment: [
    'Volume: The volume of this soundscape.',
    'Size: How large the space is: the delay, spacing and length of its echoes.',
    'Foliage: What fills the space. Bare gives clear echoes and a bright ring, like a valley; dense gives a dark, soft wash, like a forest. Combined with a small size: bare is a closed room, dense a padded room.',
    'Brilliance: The tone. Left is warm and soft, the middle neutral, right crisp with fuller bass. It does not change the volume.',
    'Amount: How much room sound you hear.',
    'Weather: A wind across the whole scene that rises into gusts and falls into calm. Gusts sets their strength, pace how often they come.',
    'Weather per channel: Each channel has a weather setting. The higher it is, the more the channel follows the wind: noise grows louder and brighter, rain heavier, fire stronger, chimes ring more, thunder comes sooner. At zero, the channel ignores the weather.',
  ],
  Channels: [
    'Channels: Eighteen sound sources, such as wind, rain, fire and chimes. Tap one to show its settings below.',
    'On and off: Hold a channel and release to turn it on or off.',
    'Solo: Double-tap a channel to hear only it. Double-tap again to hear all.',
    'Volume: Hold a channel that is on and drag up or down out of it.',
  ],
  Sound: ['The settings below shape how the selected channel sounds: its loudness and tone.'],
  Motion: ['The settings below shape how the selected channel changes over time: how much and how fast it swells and fades, and how regularly.'],
  Place: ['The settings below set where you hear the selected channel: its distance, width and drift from left to right.'],
}

/** A subsection's help as paragraphs; one opening "Label:" is drawn as a heading (SubsectionHelp). */
export function helpFor(heading: string): string[] | null {
  return HELP[heading] ?? null
}
