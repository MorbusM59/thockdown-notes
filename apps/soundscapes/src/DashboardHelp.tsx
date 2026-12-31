import type { ReactElement } from 'react'
import { PLAY_MODE_CHOICES, type PlayMode } from '@thockdown/visualizer/shared/musicPool'
import { HelpSection, type HelpEntry } from './HelpSection'

/**
 * The dashboard's help, in its content area while the dashboard's info button
 * is on. The dashboard only picks what plays, so it has no content-pane
 * controls for the info dock (InfoDock.tsx) to explain, and its dock is the
 * thing that needs explaining: the help stands in for the page and the dock
 * stays usable beside it.
 */
export function DashboardHelp({ layoutFace, stageFace, playMode }: {
  layoutFace: ReactElement
  stageFace: ReactElement
  playMode: PlayMode
}) {
  const sortFace = PLAY_MODE_CHOICES.find((choice) => choice.mode === playMode)?.icon ?? 'fa-shuffle'
  const entries: HelpEntry[] = [
    ['fa-play', 'Tabs', 'The bar on top holds the parts of the app, the row under it the sections of the one you are in. This is Soundkeeper\'s dashboard, where you pick what plays. Its other sections create and edit the choices: songs, soundscapes, soundstages, schedules and the visualization.'],
    ['fa-volume-high', 'Volumes', 'The music volume on the left, the soundscape volume on the right. Schedule playback uses its own.\n***Drag:*** Sets the volume.'],
    ['fa-sliders', 'Sliders', '***Hold:*** Resets a slider to its default.'],
    ['fa-gear', 'Options', '***Tap:*** Opens the Options tab.'],
    ['fa-volume-high', 'Audio output button', 'Shows the audio output playback goes to. Its icon is dimmed while the output is disconnected.\n***Tap:*** Shows the audio outputs in place of the song list, the one playing pressed. Tap one to play through it.'],
    ['fa-compact-disc', 'Song sets button', '***Tap:*** Shows the song sets in place of the song list.\n***Hold:*** Switches the music in or out of the mix. Its icon is dimmed while it is out. Schedule playback ignores this switch.'],
    ['fa-compact-disc', 'Song sets', '***Tap:*** Adds a set to the songs that play, or takes it out.\n***Hold:*** Makes it the only set.'],
    ['fa-podcast', 'Soundscapes button', '***Tap:*** Shows the soundscapes in place of the song list.\n***Hold:*** Switches the soundscape in or out of the mix. Its icon is dimmed while it is out. Schedule playback ignores this switch.'],
    ['fa-podcast', 'Soundscapes', '***Tap:*** Chooses one. A playing soundscape fades into it.'],
    ['fa-music', 'Song', 'The title of the playing song, then its artist and album.\n***Tap:*** Finds the song in the song list.'],
    ['fa-filter', 'Filter button', 'Its icon is dimmed while no filter is on.\n***Tap:*** Opens the filter field in place of the position.\n***Hold:*** Switches the filter off, keeping its text. Hold again to switch it back on.'],
    ['fa-filter', 'Filter field', 'Only songs whose title, artist, album or folder contain every word you type are picked. Start with $ for artists, § for albums, # for titles.\n***Enter:*** Switches the filter on and closes the field. A playing song it leaves out moves on to the next song that matches.'],
    [sortFace, 'Sort button', 'Shows the play order. Its icon is dimmed unless an artist, album, folder or tags narrow the songs that play.\n***Tap:*** Shows the three orders in place of the position.\n***Hold:*** Plays all songs of the sets again.'],
    ['fa-user', 'Song list headings', '***Tap an artist, album or folder:*** Plays only its songs. A dashed frame marks it.\n***Tap it again:*** Stops narrowing to it.'],
    [sortFace, 'Play orders', 'Priority shuffles, with the songs you like most earlier. Folder order follows the folder tree. Artist and album sorts by artist, album and title.'],
    ['fa-sliders', 'Position', 'How far into the song playback is, and its length.\n***Tap or drag:*** Moves through the song.'],
    ['fa-layer-group', 'Songs that play', 'The row under the position names what plays: the sets, then the artist (album) or /folder, the <tags> and the "filter" where they narrow it.\n***Tap:*** Shows the tags of the songs that play in place of the song list: your Thockdown Tags, then the genre, subgenre, mood and grouping read from the files. Tap one to play only songs with it and return to the song list; tap the row again to narrow further, or to close them.\n***Hold:*** Removes every tag narrowing the songs. Sets, artist, folder and filter stay.'],
    ['fa-tag', 'Song cards', 'A song you like has its number of likes in a square in front, one you dislike a caret down.\n***Tap:*** Plays the song.\n***Hold:*** Shows its Thockdown Tags in place of the list: tap the bin to remove one, tap a tag below to add it, or + to type a new one. Hold the song again, or go back, to close them.'],
    ['fa-eye', 'Visualizer button', '***Tap:*** Starts the visualizer. The back gesture closes it.'],
    ['fa-clock', 'Schedule button', 'Its icon is dimmed while the schedule is off, and glows while the schedule plays.\n***Tap:*** Opens the schedule, a section of its own.\n***Hold:*** Switches the schedule on or off.'],
    [layoutFace, 'Layouts button', 'Shows the layout.\n***Tap:*** Shows the layouts in the bottom row. Tap again to hide them.'],
    [layoutFace, 'Layouts', '***Tap the sun or moon:*** Switches between light and dark layouts.\n***Tap a layout:*** Uses it. The Layouts tab has the same ones.'],
    ['fa-play', 'Play button', 'Shows what a tap does, or the time left while a timer runs.\n***Tap:*** Plays, or pauses the music and the soundscape together.\n***Hold:*** Shows the play presets in place of the bottom rows.'],
    ['fa-backward-step', 'Previous and next', 'Beside the play button.\n***Tap:*** Plays the previous or the next song.\n***Hold:*** In folder order, plays the first song of the previous or the next folder; in artist order, of the previous or the next artist. In priority order a hold plays one song on, like a tap.'],
    ['fa-plus', 'Play presets', 'Six numbered slots, the same as in the car. Each preset shows its soundstage, play order, music and soundscape; the music and soundscape icons are dimmed while out of the mix. The preset matching your current settings shows pressed.\n***Tap:*** Selects the preset and returns.\n***Hold:*** Saves your current settings to it.\n***Tap +:*** Saves your current settings in that empty slot.\n***Tap anywhere else:*** Returns without a change.'],
    ['fa-stopwatch', 'Timer button', 'Dimmed while the timer is off.\n***Tap:*** Opens the timer page in place of the song list: drag away from hours, minutes or seconds to set them, then Set timer! (switches it on). The quick access lengths above set it with a tap; hold one to edit or delete it, and the save button adds the lengths you dragged.\n***Hold:*** Switches the timer on or off.'],
    [stageFace, 'Soundstages button', 'Shows the soundstage.\n***Tap:*** Shows the soundstages in the bottom row. Tap again to hide them.\n***Hold:*** Opens the soundstages to edit and add to, a section of their own.'],
    [stageFace, 'Soundstages', '***Tap:*** Uses one.'],
    ['fa-clock', 'Manual and scheduled', 'Playing yourself overrides the schedule. Pausing during schedule playback switches the schedule off. When the timer ends, the schedule takes over.'],
    ['fa-circle-info', 'Help button', '***Tap:*** Explains the tab you are on. Tap again to return.'],
  ]

  return <HelpSection heading="Dashboard" entries={entries} />
}

const OPTIONS_HELP: HelpEntry[] = [
  ['fa-table-list', 'UI Font', 'The font and text size.'],
  ['fa-book', 'Library folder', 'The one folder this app writes to. Your notes are backed up to it, notes you send to the Library go there, and it is in the Library like any other. ***Folder:*** Chooses it. In an app without notes, that brings back the notes of the newest backup in it. ***Shield:*** Backs up now rather than once a day. ***Page with an arrow:*** Writes all notes as Markdown files into a new folder there.'],
  ['fa-rotate', 'Files button', '***Tap:*** Loads soundscapes from a file.\n***Hold:*** Saves your own soundscapes to a file.'],
  ['fa-circle-down', 'Record button', '***Tap:*** Saves the chosen soundscape as an audio file.\n***Hold and drag up or down:*** Sets the length: 2, 5, 15, 30 or 60 minutes.'],
  ['fa-bug', 'Debugging', 'Tools for tracing problems.'],
  ['fa-circle-info', 'About', 'The version, licenses and credits.'],
]

/** The Options tab's help, in its place too: what its buttons do on a hold or a drag. */
export const OptionsHelp = () => <HelpSection heading="Options" entries={OPTIONS_HELP} />
