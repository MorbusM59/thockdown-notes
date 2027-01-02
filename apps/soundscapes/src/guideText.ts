/**
 * THE PHONE'S USER GUIDE: one document in sections, drawn by UserGuide.tsx. The
 * info button of each tab opens it at the section of what is shown there
 * (`guideSectionOf`), and from there every other section is reached.
 *
 * It says what the reader does and what follows from it (docs/working-rules.md,
 * 8.5). An entry's lines are split at a newline; one about an interaction starts
 * with the gesture between three asterisks, bold and italic as in Markdown.
 */
import type { MobileTab } from './mobileTabList'

/** Icons are Font Awesome's solid ones, by name, or the app's own by their classes (glyphs.css). */
export interface GuideEntry { icon: string; title: string; body: string }
export interface GuideSection { id: GuideSectionId; title: string; icon: string; entries: readonly GuideEntry[] }

export type GuideSectionId =
  | 'basics' | 'dashboard' | 'songs' | 'soundscapes' | 'soundstages' | 'schedule' | 'visualization'
  | 'visualizer' | 'notes' | 'editor' | 'reader' | 'library' | 'layouts' | 'keyboard' | 'options'

const entry = (icon: string, title: string, ...lines: string[]): GuideEntry => ({ icon, title, body: lines.join('\n') })

/** What every list of presets has in common; `noun` is one of them. */
const presetEntries = (noun: string): GuideEntry[] => [
  entry('fa-star', 'Presets',
    `The ${noun} pressed in is the one in use, and whatever you change is kept in it.`,
    '***Tap:*** Uses one.',
    '***Tap +:*** Copies the one in use into one of your own.'),
  entry('fa-pen-to-square', 'The dock',
    `Names the ${noun} in use.`,
    '***Tap the icon:*** Picks another. Hold it for the original one.',
    '***Tap the name:*** Renames it, in the context bar.',
    '***Tap the circle:*** Sets everything in it to neutral.',
    '***Hold the last button:*** Brings one that comes with the app back as it was, or trashes one of yours.'),
]

export const GUIDE_SECTIONS: readonly GuideSection[] = [
  {
    id: 'basics', title: 'Finding Your Way', icon: 'fa-compass',
    entries: [
      entry('fa-table-cells-large', 'Tab bar', 'At the top: the parts of the app. Soundkeeper, the visualizer, Notes, the Library, Layouts over Keyboard, and the options.'),
      entry('fa-ellipsis', 'Section bar', 'Below the tab bar: the sections of the part you are in.'),
      entry('fa-grip', 'Dock', 'Everything below the page: the buttons, or the keyboard.'),
      entry('fa-circle-info', 'This guide',
        'The info button is the last one in the section bar.',
        '***Tap:*** Opens the guide at the section for what you are looking at. Tap again, or go back, to return to it.',
        '***Tap the name in the dock:*** Lists the sections of the guide. The arrows beside it go to the one before or after.'),
      entry('fa-arrow-left', 'Back gesture', 'Undoes one step at a time: it closes what is open, then returns to the Dashboard, and leaves the app from there.'),
      entry('fa-sliders', 'Sliders', '***Tap:*** Shows the value in place of the name, in the half the thumb is not in. The value stays as it is.', '***Tap again:*** One step lower on the left half, one step higher on the right half.', '***Hold:*** Sets the slider to that spot.', '***Drag sideways:*** Sets the value, and catches the default as you pass it. An arrow beside the value points right when it is above the default, left when it is below.'),
      entry('fa-circle-info', 'Context bar', 'The top of the dock. What it shows depends on what you are doing. In Songs, Soundscapes, Soundstages, the schedule and Visualization it says what the control you touched last does.'),
      entry('fa-circle-half-stroke', 'Dimmed icons', 'What the button stands for is off, or there is nothing for it to do right now.'),
    ],
  },
  {
    id: 'dashboard', title: 'Dashboard', icon: 'fa-play',
    entries: [
      entry('fa-play', 'Dashboard', 'Where you pick what plays. The other sections of Soundkeeper create and edit the choices.'),
      entry('fa-layer-group', 'Songs that play',
        'The context bar names what plays: the sets, then the artist (album) or /folder, the <tags> and the "filter" where they narrow it.',
        '***Tap:*** Puts two fields in its place to narrow the songs further, the filter and the tags. The back gesture brings the line back.',
        '***Hold:*** Plays all songs of the sets again: removes the filter, the tags and the artist, album or folder.'),
      entry('fa-music', 'Song', 'The title of the playing song, then its artist and album.', '***Tap:*** Finds the song in the song list.'),
      entry('fa-sliders', 'Position', 'How far into the song playback is, and its length.', '***Hold or drag:*** Moves through the song.', '***Tap:*** Goes back 5 seconds on the left half, ahead 30 on the right half. Several taps add up, and the song jumps once you stop.'),
      entry('fa-filter', 'Filter', 'The left of the two fields. Shows the filter, dimmed while it is off.', '***Tap:*** Opens it to type in. Only songs whose title, artist, album or folder contain every word you type are picked. Start with $ for artists, § for albums, # for titles.', '***Enter:*** Switches the filter on and closes the field. A playing song it leaves out moves on to the next song that matches.', '***Hold:*** Switches the filter off, keeping its text. Hold again to switch it back on.'),
      entry('fa-tag', 'Tags', 'The right of the two fields. Names the tags you picked.', '***Tap:*** Shows the tags of the songs that play in place of the song list: your Thockdown Tags, then the genre, subgenre, mood and grouping read from the files. Tap one to play only songs with it. Tap the field again to close them.'),
      entry('fa-shuffle', 'Play orders', 'The three buttons left of play, the one in use pressed in.', '***The large one:*** Shuffles, with the songs you like most earlier.', '***The upper small one:*** Sorts by artist, album and title.', '***The lower small one:*** Follows the folder tree.'),
      entry('fa-user', 'Song list headings', '***Tap an artist, album or folder:*** Plays only its songs. A dashed frame marks it.', '***Tap it again:*** Stops narrowing to it.'),
      entry('fa-tag', 'Song cards', 'A song you like has its number of likes in a square in front, one you dislike a caret down.', '***Tap:*** Plays the song.', '***Hold:*** Shows its Thockdown Tags in place of the list. Tap the bin to remove one, a tag below to add it, or + to type a new one. Hold the song again, or go back, to close them.'),
      entry('fa-volume-high', 'Volumes', 'The music volume on the left, the soundscape volume on the right. Schedule playback uses its own.', '***Drag:*** Sets the volume.'),
      entry('fa-play', 'Play button', 'Shows what a tap does, or the time left while a timer runs.', '***Tap:*** Plays, or pauses the music and the soundscape together.', '***Hold:*** Shows the audio outputs in place of the song list, the one playing pressed in. Tap one to play through it. Hold play again, or go back, to close them.', 'A broken link in place of the play icon means that the output playback was on is gone. A tap goes on with the one available.'),
      entry('fa-backward-step', 'Previous and next', 'On either side of the position.', '***Tap:*** Plays the previous or the next song.', '***Hold:*** In folder order, plays the first song of the previous or the next folder; in artist order, of the previous or the next artist.'),
      entry('fa-star', 'Play presets', 'The star shows them in place of the bottom rows: six numbered slots, the same as in the car. Each shows its soundstage, play order, music and soundscape; music and soundscape are dimmed while out of the mix. The one matching your current settings is pressed in.', '***Tap:*** Selects the preset and returns.', '***Hold:*** Saves your current settings to it.', '***Tap +:*** Saves your current settings in that empty slot.', '***Tap anywhere else:*** Returns without a change.'),
      entry('fa-compact-disc', 'Song sets button', 'Dimmed while the music is out of the mix. Schedule playback ignores this switch.', '***Tap:*** Shows the song sets in place of the song list. There, tap a set to add it to the songs that play or take it out; hold it to make it the only one.', '***Hold:*** Switches the music in or out of the mix.'),
      entry('fa-podcast', 'Soundscapes button', 'Dimmed while the soundscape is out of the mix. Schedule playback ignores this switch.', '***Tap:*** Shows the soundscapes in place of the song list. Tap one to choose it.', '***Hold:*** Switches the soundscape in or out of the mix.'),
      entry('fa-wave-square', 'Soundstages button', 'Between the volumes. Shows the soundstage, which is how the music is made to sound.', '***Tap:*** Shows the soundstages in place of the volumes, to tap one. A tap anywhere else hides them.', '***Hold:*** Opens the Soundstages section.'),
      entry('fa-stopwatch', 'Timer button', 'Dimmed while the timer is off. When the time is up, playback pauses.', '***Tap:*** Opens the timer in place of the song list. Drag away from hours, minutes or seconds to set them, then tap Set timer! The lengths above set it with a tap; hold one to edit or delete it. The save button adds the length you dragged.', '***Hold:*** Switches the timer on or off.'),
      entry('fa-clock', 'Schedule button', 'Dimmed while the schedule is off, and glows while the schedule plays.', '***Tap:*** Opens the schedule.', '***Hold:*** Switches the schedule on or off.'),
    ],
  },
  {
    id: 'songs', title: 'Songs', icon: 'fa-compact-disc',
    entries: [
      entry('fa-compact-disc', 'Song sets', 'Where you put songs into sets. Which sets play is picked on the Dashboard. A song can be in several sets.', '***Tap:*** Opens a set to edit.', '***Hold and drag:*** Moves it to another place.', '***Tap +:*** Makes a new, empty set.'),
      entry('fa-folder-open', 'Adding music', 'The two buttons in the dock add to the open set.', '***Tap the folder:*** Adds a folder with everything below it.', '***Tap the file:*** Adds single songs.'),
      entry('fa-music', 'Songs of the set', 'Under their artists or their folders.', '***Tap a heading:*** Folds its songs in or out.', '***Tap a song:*** Plays it by itself, until it ends or you leave Songs.', '***Hold a song:*** Shows its tags to change them.', '***Hold the cross:*** Takes the song, or everything under a heading, out of the set. The files stay where they are.'),
      entry('fa-folder-tree', 'Grouping', 'The two small buttons at the left of the dock.', '***Tap:*** Lists the songs by artist, or by folder.'),
      entry('fa-pen-to-square', 'The dock', 'Names the open set, with the number of its songs.', '***Tap the icon:*** Picks another. Hold it for the original one.', '***Tap the name:*** Renames the set, in the context bar.', '***Hold the last button:*** Empties a set that comes with the app and gives it its name and icon back, or deletes one of yours.'),
    ],
  },
  {
    id: 'soundscapes', title: 'Soundscapes', icon: 'fa-podcast',
    entries: [
      entry('fa-podcast', 'Soundscapes', 'The one pressed in is the one you hear and edit, and whatever you change is kept in it. In this section it plays without the music.', '***Tap:*** Opens one and plays it.', '***Hold and drag:*** Moves it to another place.', '***Tap +:*** Copies the open one into one of your own.'),
      entry('fa-torii-gate', 'Environment', 'What the whole soundscape shares.', '***volume:*** Of the whole soundscape. Too high, and loud moments push the rest down.', '***size:*** From a room to a wide valley: how far apart the echoes are and how long they ring.', '***foliage:*** Bare gives clear, bright echoes; dense a dark, soft wash, with distant sounds muffled.', '***brilliance:*** From warm to crisp, neutral in the middle.', '***amount:*** How much of the space you hear.', '***gusts:*** How far a gust or a lull moves the layers that follow the weather.', '***pace:*** The time between gusts.'),
      entry('fa-chart-simple', 'Channels', 'The layers a soundscape is mixed from: wind, rain, thunder, streams, fire and chimes. Each has its own sliders below.', '***Tap:*** Shows the sliders of a layer.', '***Double tap:*** Plays it alone. Again, plays all.', '***Hold:*** Switches it on or off.', '***Hold, then drag:*** Sets its volume.'),
      entry('fa-location-dot', 'Place', 'Every layer has these.', '***distance:*** Far away is quieter, darker and has more of the space in it.', '***pan:*** From left to right. Off the center it also gets narrower.', '***weather:*** How closely it follows the gusts.'),
      entry('fa-wind', 'Wind', 'Noise that rises and falls.', '***color, bright, focus:*** From deep to white, how much treble passes, and from broad to a whistle.', '***depth, period, curve, skew:*** How far it swells, how long one swell takes, and its shape.', '***sweep, vary:*** How much brighter or darker a swell gets, and how much each differs from the last.', '***sway:*** How far it wanders from side to side.'),
      entry('fa-cloud-rain', 'Rain', '***surface, ring:*** What it falls on, from leaves to glass, and how long that rings.', '***drops, wash, drips:*** Single drops, the steady rain behind them, and heavy drops from gutters and branches. Each has a level and a tone.', '***wet:*** How much standing water there is to splash in.'),
      entry('fa-bolt-lightning', 'Thunder', '***share, length:*** How much of the time it rumbles, and how long a peal lasts.', '***character, contrast:*** From a smooth swell to a harsh growl, and how far loud and quiet are apart.', '***random:*** How much the peals differ.'),
      entry('fa-droplet', 'Stream', '***tumble:*** From an even flow to bursts over stones.', '***bubbles, size, spread:*** How many there are, how deep they sound and how much they differ.', '***rise, ring:*** How far the pitch of a bubble climbs and how long it sounds.', '***rush:*** The flow beneath them, from gravel to smooth.'),
      entry('fa-fire', 'Fire', '***size:*** From embers to a blaze.', '***crackle, pops, sizzle:*** How often each is heard. Each has a level and a tone.', '***flicker, period, dynamics:*** How far the roar swings, how fast and how suddenly.'),
      entry('fa-bell', 'Chimes', '***pitch, tubes, scale:*** The lowest tube, how many there are and the notes they play.', '***material, hardness, ring:*** From bamboo to glass, how hard they are struck, and how long they sound.', '***activity, unison:*** How often they are struck without wind, and from single notes to a cascade.'),
      entry('fa-pen-to-square', 'The dock', 'Names the open soundscape, with the time left while a timer runs.', '***Tap the icon:*** Picks another. Hold it for the original one.', '***Tap the name:*** Renames it, in the context bar.', '***Tap the circle:*** Sets everything in it to neutral.', '***Hold the last button:*** Brings one that comes with the app back as it was, or trashes one of yours.'),
    ],
  },
  {
    id: 'soundstages', title: 'Soundstages', icon: 'fa-wave-square',
    entries: [
      entry('fa-wave-square', 'Soundstages', 'How the music is made to sound. Soundscapes are not affected.'),
      ...presetEntries('soundstage'),
      entry('fa-bezier-curve', 'Equalization', 'How loud each pitch is, from 20 Hz on the left to 20 kHz on the right. The dashed line leaves the music as it is.', '***Tap the graph:*** Adds a point. While a point is selected, lets go of it instead.', '***Drag a point:*** Moves it.', '***The rows under the graph:*** One for each point, with its frequency, its gain in dB and how round the curve is there, and buttons to add or remove one.', '***Tap a number:*** Says what it is. Tap it again to type another with the keys that come up in the context bar. Enter or a tap anywhere else keeps it.'),
      entry('fa-up-down-left-right', 'Room Parameters', '***width:*** From mono to wider than recorded.', '***reverb:*** How much of a room you hear around the music.', '***size:*** From a small room to a wide valley.', '***softening:*** From bare and bright to dense and dark.'),
    ],
  },
  {
    id: 'schedule', title: 'Schedule', icon: 'fa-clock',
    entries: [
      entry('fa-clock', 'Schedule', 'Plays a mix of its own at set times. The schedule button on the Dashboard opens this page with a tap, and switches the schedule on or off with a hold.'),
      entry('fa-plus', 'New schedule', '***Tap:*** Adds an entry.'),
      entry('fa-check', 'An entry', '***Tap the check mark:*** Switches the entry on or off.', '***Tap the two buttons beside it:*** Chooses its song set and its soundscape, or none.', '***Tap an hour or a minute:*** Sets when it starts, in the row with the play icon, or stops, in the row with the stop icon.', '***Tap a day:*** Plays on that day, or not.'),
      entry('fa-calendar-days', 'Calendar button', '***Tap:*** Plays every day. Tap again for the days you chose.', '***Hold:*** Plays on no day.'),
      entry('fa-pen-to-square', 'Editing an entry', '***Tap the pen:*** Plays the entry for you to hear, and shows its name, volumes and soundstage below. Tap it again when you are done.', '***Tap the name:*** Renames it, in the context bar.', '***Hold the bin:*** Deletes it.', '***phone, music, soundscape:*** The volume the phone is set to while the entry plays, and those of its music and its soundscape.', '***Tap a soundstage:*** Uses it for this entry alone.'),
      entry('fa-arrow-up', 'Overlapping entries', 'The one higher up in the list plays alone.', '***Hold a heading and drag:*** Moves the entry up or down.'),
      entry('fa-hand', 'Manual and scheduled', 'Playing yourself overrides the schedule. Pausing during schedule playback switches the schedule off. When the timer ends, the schedule takes over.'),
    ],
  },
  {
    id: 'visualization', title: 'Visualization', icon: 'fa-sliders',
    entries: [
      entry('fa-eye', 'Visualization', 'How the visualizer looks and follows the music. The Visualizer tab shows it.'),
      ...presetEntries('preset'),
      entry('fa-sliders', 'Modes', '***Tap an arrow:*** Turns the visualizer that way up.', '***Tap the two circles:*** Double size, a coarser picture that is easier on the phone.', '***Tap the soundscape icon:*** The spectrum shows the soundscape too.'),
      entry('fa-font', 'Font', 'The letters, their size, and the line height, which sets the size of the boxes.'),
      entry('fa-stopwatch', 'Delay', 'Lines what you see up with what you hear. Each audio output keeps its own.', '***Tap the strip:*** Plays a drum loop. Tap again to stop it.', '***Drag the strip or the slider sideways:*** Moves the picture earlier or later until it meets the drums.'),
      entry('fa-wave-square', 'Signal', 'The three kinds of beat everything below follows. A thump is a kick or a bass you feel in the chest, a pierce a snare or a clap, a tick the hats and shakers.', '***response:*** How quiet music may be and still move the picture in full.', '***contrast:*** How much the strong beats stand out from the weak ones.', '***pattern:*** How far a weak beat is lifted because the bars around it have one at the same place.'),
      entry('fa-cube', 'Thumper', 'The solid in the middle, which jumps on a beat.', '***rest, max:*** Its size at rest, and at the strongest beat.', '***spring, damping:*** How fast it swings back, and how soon it is still.'),
      entry('fa-border-all', 'Mixes', 'The edge, the pane, the glaze, the wave and the pulse each have a slider for thump, pierce and tick: how much each kind of beat moves them. All at zero, and nothing does.'),
      entry('fa-table-cells', 'Edge and pane', 'The edge is the frame round the picture, the pane the outlines of its boxes.', '***effect:*** How far a beat changes them. Below zero it dims them instead.', '***shape, fall:*** The way back after a beat, and how long it takes.', '***spread, blur:*** How wide and how soft the edge is.'),
      entry('fa-sun', 'Glaze', 'The light over the picture: glare is stripes, flair is rays.', '***glare, flair, offset:*** How strong they are, compared to the layout, and the least a layout counts as.', '***stacks, sources:*** The fewest layers of each.', '***sway, cycle, depth:*** How far the layers sway, how many beats that takes, and how much less the ones further back move.', '***drift:*** A steady movement of the stripes, either way.', '***push, return:*** How far a beat pushes the stripes, and how much of that they slide back.', '***orbit, cycle:*** How far the point the stripes run towards circles, and how many beats a turn takes.'),
      entry('fa-water', 'Wave', 'Runs along the lines of the grid on a beat.', '***wave:*** Its length in boxes.', '***travel:*** How many beats it takes to move that far.', '***cycle:*** How fast it turns, and which way. In the middle it stays upright.'),
      entry('fa-bullseye', 'Pulse', 'The rings that leave the middle on a beat.', '***pulse, slow:*** How fast they set off, and how soon they slow down.', '***fade:*** How long they last.', '***soft, width:*** The edge of a ring, and how wide it is.', '***boost:*** How much a weak beat is drawn like a strong one.', '***round:*** The corners of the middle, from a square to a circle.'),
      entry('fa-chart-simple', 'Spectrum', '***base delay, base fall:*** How long a bar hangs, and how fast it falls.', '***crest delay, crest fall:*** How much longer the line above it hangs, and how much slower it falls.', '***rows:*** How high the spectrum is.'),
    ],
  },
  {
    id: 'visualizer', title: 'Visualizer', icon: 'fa-eye',
    entries: [
      entry('fa-eye', 'Visualizer', 'Shows the music over the whole screen. Its look is set in the Visualization section of Soundkeeper.', '***Tap the tab:*** Starts it. The back gesture ends it.'),
      entry('fa-cube', 'The middle', '***Tap:*** Plays or pauses.', '***Swipe left or right:*** Changes the layout.', '***Swipe up or down:*** Changes the soundstage, which the solid in the middle stands for.'),
      entry('fa-chart-simple', 'The spectrum', '***Tap its middle:*** Shows or hides the lists.', '***Tap its left or right end:*** Plays the previous or the next song.', '***Swipe from its middle to the right:*** Likes the song, so it comes up earlier. To the left, dislikes it.'),
      entry('fa-music', 'The lists', '***Tap a song:*** Plays it.', '***Tap a song set:*** Adds it to the songs that play, or takes it out. Hold it to make it the only one.', '***Tap the filter:*** Types a filter, as on the Dashboard.'),
      entry('fa-sliders', 'The bars', '***Tap the upper one:*** Moves through the song. Its ends play the previous and the next.', '***Tap the lower one:*** Sets the music volume.'),
      entry('fa-hand-peace', 'Two fingers', '***Twist:*** Turns the picture.', '***Pinch in the middle:*** Switches double size on or off.', '***Pinch elsewhere:*** Changes the font size.'),
    ],
  },
  {
    id: 'notes', title: 'Notes', icon: 'fa-file-lines',
    entries: [
      entry('fa-file-lines', 'Notes', 'What you write. A note is called by its first line, and saves itself. Its card shows when you last edited it, and the sentence you last wrote in it.', '***Tap:*** Opens a note, in the Editor or the Reader, as the fifth button of the section bar shows.'),
      entry('fa-table-list', 'The section bar', 'The button lit is what you are looking at: one of the four lists, or a note. While a note is open, its title stands there instead: tap the title for the buttons, and anywhere else for the title again. A tap on a list closes the open note.', '***The pin:*** Pinned notes. There is no way to pin a note yet.', '***The bars:*** All notes, the last edited first.', '***The tags:*** All notes by their first tag, and under it by their second. Those without a tag are under Uncategorized.', '***The trash can:*** The Trash.', '***The fifth button:*** The note. Tap it in a list to return to the note you last had open. Hold it, in a list or in a note, to switch between the Editor (the pen) and the Reader (the tablet).'),
      entry('fa-filter', 'Filter', 'The context bar below a list names the filter, or the list while there is none, and how many notes are shown. All four lists keep to it.', '***Tap the bar:*** Opens it to type in. Shows the notes with all the words you type, wherever they are in a note. Cards then show the line they were found in. "Quotes" keep words together, # looks for a tag.', '***Hold the bar:*** Shows all notes again: removes the words and the dates.'),
      entry('fa-calendar-days', 'Months and years', 'Below the context bar. They show the notes last edited then: with months and years chosen, those months of those years.', '***Tap:*** Adds a month or a year, or takes it out.', '***Hold:*** Chooses it alone.'),
      entry('fa-plus', 'New note', 'While you are in Notes, its button in the tab bar is a plus.', '***Tap:*** Makes an empty note and opens it in the Editor, with the keyboard out.'),
      entry('fa-trash-can', 'Trash', '***Hold it on a note, by date:*** Moves the note to the Trash.', '***In the Trash:*** A note can be restored, with all of its undo steps, or deleted for good by holding its cross.'),
      entry('fa-file-export', 'Send to the Library', 'On the card of a note, by date, and beside its name in the Editor.', '***Hold:*** Puts the note, as it is now, into your library folder as a file, with its pictures. Send it again later and the Library shows the new version. Go on writing here: what you sent stays as it was.'),
    ],
  },
  {
    id: 'editor', title: 'Editor', icon: 'fa-pen-to-square',
    entries: [
      entry('fa-pen-to-square', 'One note, two modes', 'The Editor shows the open note as plain text in a grid of boxes, the Reader shows it as a page. Hold the fifth button of the section bar to switch; its icon is a pen in the Editor and a tablet in the Reader. Switching, or Escape on a keyboard, stays at the text you are at.'),
      entry('fa-mobile-screen', 'Landscape', 'The lying phone below the note, or above the keyboard, turns the open note on its side; in the Reader, holding the full screen button does. It can be held with either side of the phone up. The note stands between two docks, and the keyboard has one half in each.', '***Tap again, or the back gesture:*** Turns it back. So does closing the note.'),
      entry('fa-i-cursor', 'Caret', '***Tap:*** Puts the caret on the box under your finger. The arrow keys of a connected keyboard move it.'),
      entry('fa-keyboard', 'Typing', '***Tap the keyboard, below the note:*** Puts a keyboard for two thumbs in place of the buttons. The same button above the keys brings them back, and so does the back gesture. A connected keyboard types at the caret at any time, and the one on the screen stays away while it is there.'),
      entry('fa-hand-pointer', 'Selecting', '***Hold:*** Selects the word under your finger. Hold on it again for more: the clause, the sentence, the line, the paragraph; in a table, the cell, the row, the table.', '***Hold, then drag:*** Selects from that word to your finger, and scrolls at the top and bottom edge.', '***Tap:*** Lets go of the selection.'),
      entry('fa-scissors', 'Editing', "The row under the note's name undoes, redoes, cuts, copies and pastes. Undo goes back past the last time you closed the app, and typing after it takes no older text away."),
      entry('fa-paragraph', 'Text formats', '***Tap:*** Shows the formats: bold, headings, lists, a table and more. Each works on the selection, or where the caret is. A format the caret is in is pressed in.'),
      entry('fa-font', 'Editor font', '***Tap:*** Shows the fonts of the Editor, their size, and the width (x-box) and height (y-box) of the boxes. The Reader keeps its own font.'),
      entry('fa-table-list', 'Keys', 'On a connected keyboard.', '***Tab / Shift + Tab:*** Indents a line or a list item, or takes it back; in a table, goes to the next cell or the one before.', '***Ctrl + B, I, Shift + X:*** Bold, italic, struck through.', '***Ctrl + T, U, O:*** Heading, bulleted list, numbered list.', '***Ctrl + Z, Y:*** Undo, redo.', '***Shift + arrows:*** Selects.', '***Ctrl + C, X, V:*** Copies, cuts, pastes.'),
    ],
  },
  {
    id: 'reader', title: 'Reader', icon: 'fa-glasses',
    entries: [
      entry('fa-heading', 'The title in the section bar', 'Names the open text.', '***Tap:*** Shows the buttons of the section bar. Tap a list to go there; the text opens again where you left it. Tap anything else, and the title is back.', '***The back gesture:*** Closes the text too, or returns to the text whose link you followed.'),
      entry('fa-bars-staggered', 'Context bar', 'Shows the chapter you are in, or the title of a text without chapters.', '***Tap:*** Lists the chapters, which are the headings, and the sections of this one. Tap one to go there.'),
      entry('fa-chevron-left', 'Previous and next', '***Tap:*** Opens the text before or after this one in the list.', '***Hold:*** Goes to the next chapter, or back to the start of this one, and from there to the one before.'),
      entry('fa-book-open', 'Page by page', '***Tap:*** Shows the text a page at a time instead of scrolling it. Previous and next then turn the pages. So does a swipe to the side, or a tap on the left or right third of the text; a hold there moves by chapter.', 'Two bars then frame the text in place of the scrollbar. The one above fills up as you get through the whole text, the one below as you get through the chapter.', '***Tap on a bar:*** Goes to the page there.', '***Drag along a bar:*** Goes through the pages.'),
      entry('fa-angles-down', 'Auto scroll', 'The first of two ways to speed read.', '***Tap:*** The text glides up at your words per minute, which take the place of the chapter, with the time left at that pace. A finger on the text stops it for as long as it stays, and can move the text meanwhile. The back gesture or another tap here ends it where you got to.'),
      entry('td-glyph td-glyph-word-boxes', 'Words in boxes', 'The other way, and how the Editor speed reads.', '***Tap:*** Shows a few words at a time in one row of boxes, at a pace of its own; another tap ends it. The words stand until you play them. While one way is on, the button of the other goes over to it, reading on. A finger held on the text stops playing words for as long as it stays, and has standing ones go on; a tap shows the next words, one on the left third the words before. The slider in the dock sets how many boxes the row is wide.', 'When it ends, you are back in the Reader, or in the Editor where you began there, at the last words.'),
      entry('fa-play', 'Play', 'Beside the pace, with words in boxes.', '***Tap:*** The words go on by themselves, and with another tap stand.'),
      entry('fa-backward', 'Words before', 'On the other side of the pace.', '***Tap:*** Stops the words and shows the ones before.', '***Hold:*** Goes on backwards, at your pace.'),
      entry('fa-plus-minus', 'Slower and faster', 'In place of previous and next while speed reading.', '***Tap:*** 5 words per minute.', '***Hold:*** Goes on changing.'),
      entry('fa-keyboard', 'Speed reading keys', 'On a connected keyboard.', '***Space or down:*** Held, stops what goes on by itself, or reads on in standing boxes.', '***Up:*** The words before.', '***Left / right:*** Slower, faster.', '***Escape:*** The other way of the two, reading on.'),
      entry('fa-expand', 'Full screen', '***Tap:*** Gives the text the whole screen. There, a tap in the middle of the text shows the buttons, and another hides them. The back gesture leaves full screen; while speed reading it shows the buttons first.', '***Hold, with a note:*** Turns it on its side. Hold again, or go back, to turn it upright.'),
      entry('fa-font', 'Reader font', '***Tap:*** Shows the fonts, and the size, spacing and line height of the text. Tap again to hide them.'),
    ],
  },
  {
    id: 'library', title: 'Library', icon: 'fa-book',
    entries: [
      entry('fa-book', 'Library', 'What you read: the .md and .txt files of the folders and files you added here, and the notes you sent. Nothing in the Library changes a file.'),
      entry('fa-table-list', 'The section bar', 'The button lit is what you are looking at: one of the four lists, or a book, whose title then stands in place of the buttons. Tap the title for the buttons.', '***The pin:*** Pinned books. There is no way to pin one yet.', '***The folder:*** All texts by the folder you added them with.', '***The tags:*** Texts by their tags. There is no way to tag one yet.', '***The vault:*** The notes you sent here, the last one sent first.', '***The fifth button:*** The book you last had open.'),
      entry('fa-folder-plus', 'Add a folder', '***Tap:*** Picks a folder and everything below it. New files in it join the list by themselves.'),
      entry('fa-file-circle-plus', 'Add files', '***Tap:*** Picks single files. They share one group at the end of the list.'),
      entry('fa-folder', 'Folders', 'Files in subfolders are listed too, with the subfolder under the name.', '***Tap:*** Opens a folder and closes the others.'),
      entry('fa-xmark', 'Remove', '***Hold:*** Takes the open folder off the list. Its files are not touched.'),
      entry('fa-file-import', 'Copy to Notes', '***Hold:*** Makes a note of every file in the open folder, for you to write in, with the pictures of that folder. Notes you sent are left out while their note is still there. The file stays as it is, and the note goes its own way.'),
      entry('fa-pen-to-square', 'Writing in a text', 'The pen on its card. It is lit when a note you sent has changed since.', '***Tap:*** Opens the note the text was sent from, in the Editor. Of any other text it makes a note first, with its pictures, and opens that. The file stays as it is.'),
      entry('fa-clock-rotate-left', 'Versions', 'The clock on the card of a note you sent, which opens as you last sent it.', '***Tap:*** Lists every version you sent.', '***Tap one:*** Reads it.', '***Hold the arrow beside it, longer than other buttons:*** Makes its note that version again, also when the note was deleted for good. Undo in the Editor takes you back to what you had written since.'),
      entry('fa-link', 'Pictures and links', 'A file in a folder you added shows the pictures in that folder, and its links to other files there open them. A file added by itself has neither, because Android gives access to that file alone.'),
    ],
  },
  {
    id: 'layouts', title: 'Layouts', icon: 'fa-rectangle-list',
    entries: [
      entry('fa-rectangle-list', 'Layouts', 'The colors and textures of the whole app, in the section bar.', '***Tap:*** Uses one. The context bar names it.'),
      entry('fa-moon', 'Light and dark', 'The last button of the section bar.', '***Tap:*** Switches to the layouts of the other mode. Each mode keeps the one you chose.'),
    ],
  },
  {
    id: 'keyboard', title: 'Keyboard', icon: 'fa-keyboard',
    entries: [
      entry('fa-keyboard', 'Thumb keyboard', 'It comes up for every text field, such as a filter or a name, in place of what is below the field, and in the Editor with its keyboard button. In a text field it has a shape of its own, and its sound, touch and colors from here. With a connected keyboard it stays away, except in this tab. A thumb has to land near the middle of a letter: between two letters it types nothing.', '***Enter, or the back gesture:*** Leaves a text field, and the keyboard with it.', '***Hold Backspace:*** Goes on deleting.', '***123:*** Numbers, symbols and umlauts. Tap it again for the letters. In the Editor it is above the keys, in a text field at the left of the key bar.'),
      entry('fa-table-columns', 'Key bar', 'The bar at the very bottom has eight sections, and you decide which key each of them is. Neighbors with the same key become one wide key. Here a touch counts anywhere on a key.', '***Key Bar, Assign keys:*** Then tap a section on the keyboard, or slide across several, and choose a key above. Besides characters there are undo, indent and the text formats; those do nothing in a text field and are dimmed there.', '***Space, Backspace, Enter:*** Always keep at least one section each.', '***123:*** Is above the keys in the Editor, except while the text formats are there. Give it a section to have it near at any time, and to see its keys here.'),
      entry('fa-arrows-up-down-left-right', 'Slides on a key', 'There is no Shift key. A key types as you touch it, and a slide before you lift changes what it typed. The directions follow the line the key stands in.', '***Up, across the line:*** The capital, or the small character in the upper corner of the key.', '***Along the line, to the middle:*** The accents of the letter, shown above it. Slide on to the one you want and lift.', '***Down, across the line:*** The accent you last picked on that key, at first ä, ö, ü or ß. On . and , it is the small character in the lower corner.', '***Along the line, outwards:*** Makes the last such letter before it a capital instead, in this word or the one before.', '***Back to where you started:*** The plain letter again.'),
      entry('fa-table-cells', 'Context bar', 'Above the keys in the Editor: 123, undo, paste, landscape, and the button that puts the keyboard away.', '***Tap the paragraph sign:*** Puts the text formats in the bar, and the usual buttons back.', '***Tap the sliders:*** Opens this tab. The back gesture, or the Notes tab, returns to the note where you left it.'),
      entry('fa-pen', 'Trying it out', 'The empty rows above the keys are there to type in while you change things. What you type there is not kept.'),
      entry('fa-star', 'Keyboard presets', 'A preset holds everything set here: sound, shape, letters, key bar, marks and haptic feedback. Whatever you change is kept in the one in use.', '***The section bar:*** The presets that come with the app. The crossed circle is silence.', '***Your Keyboards:*** The plus copies the one in use into one of your own.', '***The context bar:*** The one in use. Tap its icon for another, hold its name to rename it. The circle clears it: no sound, and the keyboard as it ships.', '***Hold the last button:*** Brings a preset that comes with the app back as it was, or trashes one of yours.'),
      entry('fa-keyboard', 'Shape', '***keys, touch:*** How large the keys are drawn, and how near their middle a touch must be. While you hold the touch slider, circles show where a touch counts.', '***letters, radius:*** How large the letters are on their keys, and how round the corners. The keys are as round as the layout until you choose otherwise.', '***gap, lines, shift, edge:*** How far apart the keys and the lines are, how far each line starts beyond the one above it, and how far from the sides they begin.', '***bend, slope:*** How much the lines bend, and how steep they are. The letters turn with them, unless you choose upright ones.', '***marks, fade:*** How strongly it shows where your thumb landed, and for how long. A tap that hit no key leaves a mark without a glow, with the circle of the key it came nearest to.'),
      entry('fa-mobile-screen', 'Screen corners', 'For a note in landscape, whose bars stand in the corners of the screen. The same for all presets.', '***rounding:*** How round the corners of your screen are. While you hold it, a line shows where the corners of the bars will be.'),
      entry('fa-volume-high', 'Keystroke sounds', 'They follow the media volume, and come from the phone while the music goes to a wireless or HDMI output.', '***Channels:*** What a sound is made of. Tap one for its volume, jitter (how much each press differs) and pitch; hold it to switch it on or off.', '***Mix:*** What all of them go through: volume, pitch, variance (how far the keys are apart in pitch), reverb, room, and spatial, which places the keys from left to right.'),
      entry('fa-hand-pointer', 'Haptic feedback', 'Three kinds of tap to choose from and how strong they are, off at 0. The touch feedback setting of Android does not apply to them.'),
    ],
  },
  {
    id: 'options', title: 'Options', icon: 'fa-gear',
    entries: [
      entry('fa-table-list', 'UI Font', 'The font and text size.'),
      entry('fa-book', 'Library folder', 'The one folder this app writes to. Your notes are backed up to it, notes you send to the Library go there, and it is in the Library like any other.', '***Tap the folder:*** Chooses it. In an app without notes, that brings back the notes of the newest backup in it.', '***Tap the shield:*** Backs up now rather than once a day.', '***Tap the page with an arrow:*** Writes all notes as Markdown files into a new folder there.'),
      entry('fa-rotate', 'Files button', '***Tap:*** Loads soundscapes from a file.', '***Hold:*** Saves your own soundscapes to a file.'),
      entry('fa-circle-down', 'Record button', '***Tap:*** Saves the chosen soundscape as an audio file.', '***Hold and drag up or down:*** Sets the length: 2, 5, 15, 30 or 60 minutes.'),
      entry('fa-bug', 'Debugging', 'Tools for tracing problems.'),
      entry('fa-circle-info', 'About', 'The version, licenses and credits.'),
    ],
  },
]

const SECTION_OF: Record<MobileTab, GuideSectionId> = {
  dashboard: 'dashboard',
  songs: 'songs',
  soundscapes: 'soundscapes',
  soundstages: 'soundstages',
  schedules: 'schedule',
  visualizer: 'visualization',
  editor: 'editor',
  notes: 'reader',
  library: 'library',
  layouts: 'layouts',
  keyboard: 'keyboard',
  options: 'options',
}

/** The section about what `tab` shows: of Notes and the Library, their list, or the mode the text open from it (`isTextOpen`) is in. */
export function guideSectionOf(tab: MobileTab, isTextOpen: boolean): GuideSectionId {
  if (tab === 'library' && isTextOpen) return 'reader'
  if ((tab === 'editor' || tab === 'notes') && !isTextOpen) return 'notes'
  return SECTION_OF[tab]
}
