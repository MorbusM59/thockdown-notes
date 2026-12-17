import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'

/**
 * The dashboard's help, in its content area while the dashboard's info button
 * is on. The dashboard only picks what plays, so it has no content-pane
 * controls for the info dock (InfoDock.tsx) to explain, and its dock is the
 * thing that needs explaining: the help stands in for the page and the dock
 * stays usable beside it.
 */
const HELP: Record<'Dashboard' | 'Options', string[]> = {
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
}

/**
 * A help paragraph's body: one line per interaction, split on newlines, a
 * line opening with "***Tap:***" (bold and italic, as in Markdown) naming the
 * interaction it describes.
 */
function helpBody(body: string) {
  return body.split('\n').map((line, index) => {
    const interaction = /^\*\*\*([^*]+):\*\*\*\s*([\s\S]*)$/.exec(line)
    return (
      <span key={index}>
        {index > 0 ? <br /> : null}
        {interaction ? <><strong><em>{interaction[1]}:</em></strong> {interaction[2]}</> : line}
      </span>
    )
  })
}

function HelpTile({ paragraphs }: { paragraphs: readonly string[] }) {
  return (
    <div className="options-loadout-grid options-subsection-help-grid">
      <div className="btn-icon options-chip options-loadout-btn options-subsection-help">
        {paragraphs.map((paragraph) => {
          const labelled = /^([^:.]{1,40}):\s+([\s\S]*)$/.exec(paragraph)
          return (
            <p key={paragraph} className="options-subsection-help-paragraph">
              {labelled ? <><strong>{labelled[1]}:</strong><br />{helpBody(labelled[2])}</> : helpBody(paragraph)}
            </p>
          )
        })}
      </div>
    </div>
  )
}

export function DashboardHelp() {
  return (<>
    {(['Dashboard', 'Options'] as const).map((heading) => (
      <OptionsFixedSection key={heading} heading={heading} iconClass="fa-circle-question">
        <HelpTile paragraphs={HELP[heading]} />
      </OptionsFixedSection>
    ))}
  </>)
}
