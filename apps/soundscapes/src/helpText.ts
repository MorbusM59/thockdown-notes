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
    'Tabs: This is the dashboard, which allows you to pick what plays. The other tabs create and edit the choices.',
    'Volumes: The music volume on the left, the soundscape volume on the right. Schedule playback uses its own.\n***Drag:*** Sets the volume.',
    'Sliders: \n***Hold:*** Resets a slider to its default.',
    'Options: \n***Tap:*** Opens the options in place of the song list.',
    'Song sets button: \n***Tap:*** Shows the song sets in place of the song list.\n***Hold:*** Switches the music in or out of the mix. A dashed frame shows it is in. Schedule playback ignores this switch.',
    'Song sets: \n***Tap:*** Adds a set to the songs that play, or takes it out.\n***Hold:*** Makes it the only set.',
    'Soundscapes button: \n***Tap:*** Shows the soundscapes in place of the song list.\n***Hold:*** Switches the soundscape in or out of the mix. A dashed frame shows it is in. Schedule playback ignores this switch.',
    'Soundscapes: \n***Tap:*** Chooses one. A playing soundscape fades into it.',
    'Song: The title of the playing song, then its artist and album.\n***Tap:*** Finds the song in the song list.',
    'Filter button: \n***Tap:*** Switches the filter on or off. While it is on, its field shows under the song.',
    'Filter field: Only songs whose title, artist, album or folder contain every word you type are picked. Start with $ for artists, § for albums, # for titles.\n***Leave:*** Applies the filter and plays the first song that matches, unless the playing song does.',
    'Sort button: Shows the play order.\n***Tap:*** Shows the three orders under the song.',
    'Play orders: Priority shuffles, with the songs you like most earlier. Folder order follows the folder tree. Artist and album sorts by artist, album and title.',
    'Position: How far into the song playback is, and its length.\n***Tap or drag:*** Moves through the song.',
    'Arrows: \n***Tap:*** Plays the previous or the next song.',
    'Visualizer button: \n***Tap:*** Starts the visualizer. The back gesture closes it.',
    'Schedule button: A dashed frame shows the schedule is playing.\n***Tap:*** Switches the schedule on or off.',
    'Layouts button: Shows the layout.\n***Tap:*** Shows the layouts in the bottom row. Tap again to hide them.',
    'Layouts: \n***Tap the sun or moon:*** Switches between light and dark layouts.\n***Tap a layout:*** Uses it.',
    'Play button: Shows what a tap does, or the time left while a timer runs.\n***Tap:*** Plays, or pauses the music and the soundscape together.\n***Hold:*** Chooses the audio output.',
    'Timer button: Shows the timer length.\n***Tap:*** Shows the lengths in place of the song list.',
    'Soundstages button: Shows the soundstage.\n***Tap:*** Shows the soundstages in the bottom row. Tap again to hide them.',
    'Soundstages: \n***Tap:*** Uses one. Edit them on the Soundstages tab.',
    'Manual and scheduled: Playing yourself overrides the schedule. Pausing during schedule playback switches the schedule off. When the timer ends, the schedule takes over.',
    'Help button: \n***Tap:*** Explains the tab you are on. Tap again to return.',
  ],
  Options: [
    'UI Font: The font and text size.',
    'Files button: \n***Tap:*** Loads soundscapes from a file.\n***Hold:*** Saves your own soundscapes to a file.',
    'Record button: \n***Tap:*** Saves the chosen soundscape as an audio file.\n***Hold and drag up or down:*** Sets the length: 2, 5, 15, 30 or 60 minutes.',
    'Debugging: Tools for tracing problems.',
    'About: The version, licenses and credits.',
  ],
  Songs: [
    'Song sets: Which sets play is chosen on the Dashboard.\n***Tap:*** Opens a set: its songs show below.\n***Tap the plus:*** Creates a set.',
    'Open set: Shown in the dock with its song count.\n***Tap the icon:*** Chooses another icon.\n***Hold the name:*** Renames the set.\n***Tap the file:*** Adds songs you pick one by one.\n***Tap the folder:*** Adds a folder and everything in it.\n***Hold the trash:*** Deletes the set, or restores a factory set.',
    'Songs: \n***Tap:*** Plays the song. The music then carries on with the sets chosen on the Dashboard.\n***Hold the cross:*** Removes the song, or on a group, the whole group.',
    'Hearts: How much you like a song. A broken heart means less. Set in the visualizer.',
    'Grouping: The pair at the left of the dock.\n***Tap:*** Groups the songs by artist (top) or by folder (bottom).',
  ],
  Visualizer: [
    'Presets: Every setting on this tab belongs to the preset in use, except the delay.\n***Tap:*** Uses a preset.\n***Tap the plus:*** Copies the one in use.\n***Hold the trash:*** Deletes it.',
    'Modes: \n***Tap:*** Switches the visualizer upright or sideways, double size, or whether the spectrum shows the soundscape too.',
    'Delay: Play a calibration loop and set the delay until the flashes land on the beat you hear.',
    'Signal: How loud the music must be for a full response, and what counts as a hit: the low end, sharp sounds, and the busy top.',
    'Orb: In the visualizer.\n***Tap:*** Plays or pauses.\n***Swipe right or left:*** Next or previous layout, light and dark.\n***Swipe up or down:*** Next or previous soundstage.\n***Twist with two fingers:*** Turns the visualizer a quarter turn.\n***Spread or pinch two fingers on it:*** Double size on or off.\n***Spread or pinch elsewhere:*** Larger or smaller text.',
    'Spectrum: In the visualizer.\n***Tap the right or left quarter:*** Next or previous song.\n***Tap the middle:*** Shows or hides the song and the lists.\n***Swipe from the middle to the right or left quarter:*** Likes the playing song more or less. A song you like comes back sooner.',
  ],
  Soundstages: [
    'Soundstages: The Dashboard picks from these. The active one shows in the dock.',
    'Equalization: \n***Drag a point:*** Shapes how the music sounds.',
    'Room Parameters: The width of the music and the room it plays in.',
  ],
  Schedule: [
    'Rows: Each row plays a song set, a soundscape, or both, from its start to its stop time on its active days. A stop before the start ends the next day; equal times play for 24 hours.',
    'Overlaps: Where rows overlap, the top one plays alone. Music you start yourself takes priority.',
    'Plus button: \n***Tap:*** Adds an empty row.\n***Drop a soundscape:*** Adds a row for it.',
    'Check button: \n***Tap:*** Turns the row on or off. A row that is off is dimmed.',
    'Song set and soundscape: \n***Tap:*** Chooses below the row; the first choice clears it.\n***Drop a soundscape:*** Changes it.',
    'Times: \n***Tap an hour or minute:*** Chooses it below the row. Tap outside to keep it.',
    'Heading: \n***Hold and drag:*** Moves the row.',
    'Edit button: \n***Tap:*** Shows the row in the dock and plays it, to rename it, mix it, or delete it with a hold on the bin. Tap again to put it back.',
    'Mix: Schedule playback plays at the row\'s own volumes and soundstage, set in the dock, whatever the live settings are.',
    'Days: \n***Tap a day:*** Turns it on or off.\n***Tap the calendar:*** Every day; tap again for your days.\n***Hold the calendar:*** No days.',
    'Fades: Schedule playback fades in over 15 seconds from its start, and is silent by its stop. One entry following another blends into it over 15 seconds, at full level by its start.',
  ],
  Timer: [
    'Lengths: \n***Tap:*** Limits playback to that length. Tap the active one to turn the timer off.\n***Hold and drag up or down:*** Changes a length, from 1 minute to 24 hours.',
    'Countdown: Restarts when you start the music or start or switch a soundscape, and ends when you pause. At the end, a timer of 10 minutes or less stops at once and a longer one fades out over 15 seconds; schedule playback due then blends in instead.',
    'Time left: Shown in brackets under the playing soundscape\'s name.',
  ],
  Presets: [
    'Soundscapes: Which one plays is chosen on the Dashboard; changes to the playing one are heard at once.\n***Tap:*** Edits it.\n***Hold and drag:*** Moves it, or drops it on a schedule row or the schedule\'s plus.',
    'Plus button: \n***Tap:*** Copies the soundscape you are editing. Changes always save to the one you edit, factory ones included.',
    'Active Soundscape: \n***Tap the icon:*** Chooses another.\n***Hold the icon:*** Restores the original.\n***Hold the name:*** Renames it.',
    'Reset button: \n***Tap:*** Turns every channel off and resets the environment.',
    'Bin button: \n***Hold:*** Deletes one of your soundscapes, or on a factory one, restores the original.',
  ],
  Environment: [
    'Volume: The volume of this soundscape.',
    'Size: How large the space is: the spacing and length of its echoes.',
    'Foliage: What fills the space. Bare gives clear echoes, like a valley; dense a dark, soft wash, like a forest.',
    'Brilliance: The tone, from warm to crisp. It does not change the volume.',
    'Amount: How much room sound you hear.',
    'Weather: A wind that rises into gusts and falls into calm. Gusts sets their strength, pace how often they come.',
    'Weather per channel: How much a channel follows the wind. At zero it ignores it.',
  ],
  Channels: [
    'Channels: Eighteen sound sources, such as wind, rain, fire and chimes.\n***Tap:*** Shows its settings below.\n***Hold and release:*** Turns it on or off.\n***Double-tap:*** Hears only it; again to hear all.\n***Hold and drag up or down:*** Sets the volume of a channel that is on.',
  ],
  Sound: ['How the selected channel sounds: its loudness and tone.'],
  Motion: ['How the selected channel changes over time: how much and how fast it swells and fades, and how regularly.'],
  Place: ['Where you hear the selected channel: its distance, width and drift from left to right.'],
}

/** A subsection's help as paragraphs; one opening "Label:" is drawn as a heading (SubsectionHelp). */
export function helpFor(heading: string): string[] | null {
  return HELP[heading] ?? null
}
