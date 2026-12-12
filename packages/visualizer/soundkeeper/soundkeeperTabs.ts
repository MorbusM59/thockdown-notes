/**
 * SOUNDKEEPER'S TABS, in order: the phone's tab bar (apps/soundscapes,
 * MobileTabs.tsx) and the desktop's Soundkeeper view, whose section
 * selector holds the same list (App.tsx, `SOUNDKEEPER_SECTION_ENTRIES`).
 */
export const SOUNDKEEPER_TABS = [
  { tab: 'dashboard', label: 'Dashboard', icon: 'fa-solid fa-play' },
  { tab: 'songs', label: 'Songs', icon: 'fa-solid fa-compact-disc' },
  { tab: 'soundscapes', label: 'Soundscapes', icon: 'fa-solid fa-podcast' },
  { tab: 'soundstages', label: 'Soundstages', icon: 'fa-solid fa-wave-square' },
  { tab: 'schedules', label: 'Schedules', icon: 'fa-solid fa-clock' },
  { tab: 'visualizer', label: 'Visualization', icon: 'fa-solid fa-eye' },
] as const

export type SoundkeeperTab = typeof SOUNDKEEPER_TABS[number]['tab']
