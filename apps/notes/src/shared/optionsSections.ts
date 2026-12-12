/**
 * The options panel's SECTIONS: the groups the section selector bar
 * switches between, one at a time (`sidebar/OptionsSectionBar.tsx`). Each
 * section holds subsections (the collapsible headings), and a subsection may
 * hold dividers (`OptionsSubsectionLabel`). Exactly one section is shown;
 * a search in the options panel looks through all of them.
 *
 * Which one is selected is persisted (`PersistedMenuState.optionsSection`),
 * so Options reopens where the reader left it. Kept free of the DOM so the
 * main process's `sanitizeMenu` can use it.
 */

export const OPTIONS_SECTION_IDS = ['fonts', 'animation', 'tools', 'dataSync', 'thockquest', 'about'] as const

export type OptionsSectionId = typeof OPTIONS_SECTION_IDS[number]

export const DEFAULT_OPTIONS_SECTION: OptionsSectionId = 'fonts'

export const OPTIONS_SECTIONS: ReadonlyArray<{ id: OptionsSectionId; label: string; icon: string }> = [
  { id: 'fonts', label: 'Fonts', icon: 'fa-solid fa-font' },
  { id: 'animation', label: 'Animation', icon: 'fa-solid fa-spinner' },
  { id: 'tools', label: 'Tools', icon: 'fa-solid fa-toolbox' },
  { id: 'dataSync', label: 'Data Sync', icon: 'fa-solid fa-arrows-rotate' },
  { id: 'thockquest', label: 'ThockQuest', icon: 'fa-solid fa-dice-d20' },
  { id: 'about', label: 'About', icon: 'fa-solid fa-circle-info' },
]

export function sanitizeOptionsSection(value: unknown): OptionsSectionId {
  return (OPTIONS_SECTION_IDS as readonly unknown[]).includes(value) ? value as OptionsSectionId : DEFAULT_OPTIONS_SECTION
}

/**
 * The subsections that dock their preset list's active entry below the
 * panel while they are unfolded (App.tsx): Soundkeeper > Visualization's Caret
 * Pulse, whose dock replaces the visualizer presets' dock while it is open. (Layouts, Keystroke
 * Sounds and Soundstages are views of their own whose dock always shows.)
 */
export type PresetSubsectionId = 'flashing'

/**
 * The sidebar VIEWS this panel draws besides Options (see `view`): Layouts,
 * Keystroke Sounds (their own view buttons), and
 * Soundkeeper's Soundstages and Visualizer sections. Each is the sidebar
 * mode of the same name.
 */
export const OPTIONS_PANEL_VIEWS = ['layouts', 'keystrokeSounds', 'soundstages', 'visualizer'] as const
export type OptionsPanelView = typeof OPTIONS_PANEL_VIEWS[number]
export function isOptionsPanelView(mode: unknown): mode is OptionsPanelView {
  return (OPTIONS_PANEL_VIEWS as readonly unknown[]).includes(mode)
}
