import { roundUiFontScale, UI_FONT_SCALE_MAX, UI_FONT_SCALE_MIN } from '@thockdown/look/uiFontScale'
import { DEFAULT_UI_FONT_KEY, UI_FONT_OPTIONS, type UiFontKey } from '@thockdown/look/uiTypography'
/**
 * The phone's soundscape preferences, kept in the WebView's localStorage.
 * Everything read back goes through the same sanitizer the desktop app uses
 * on its own saved state, so a value from an older build cannot reach the
 * engine out of range.
 */
import {
  DEFAULT_SOUNDSCAPE_PREFERENCES,
  sanitizeSoundscapePreferences,
  type SoundscapePreferences,
  type SoundscapePreset,
} from '@thockdown/soundscape/soundscape'
import { sanitizeSchedule, type Schedule } from './schedule'
import { DEFAULT_TIMER, sanitizeTimer, type TimerSettings } from './timer'

const STORAGE_KEY = 'thockdown:soundscape-preferences'

const DASHBOARD_TOGGLES_VISIBLE_KEY = 'thockdown:dashboard-toggles-visible'

/** Whether the Dashboard's quick-access row is shown; visible on first launch. */
export function loadDashboardTogglesVisible(): boolean {
  try {
    const stored = localStorage.getItem(DASHBOARD_TOGGLES_VISIBLE_KEY)
    return stored !== 'false'
  } catch {
    return true
  }
}

export function saveDashboardTogglesVisible(visible: boolean): void {
  try {
    localStorage.setItem(DASHBOARD_TOGGLES_VISIBLE_KEY, String(visible))
  } catch {
    // Storage refused: the row's visibility lasts until the app closes.
  }
}

export function loadPreferences(): SoundscapePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return DEFAULT_SOUNDSCAPE_PREFERENCES
    return sanitizeSoundscapePreferences(JSON.parse(raw))
  } catch {
    return DEFAULT_SOUNDSCAPE_PREFERENCES
  }
}

export function savePreferences(preferences: SoundscapePreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch (error) {
    console.error('Failed to save soundscape preferences', error)
  }
}

const SCHEDULE_STORAGE_KEY = 'thockdown:soundscape-schedule'

/** The daily schedule (schedule.ts), checked against the soundscapes that exist. */
export function loadSchedule(presets: readonly SoundscapePreset[]): Schedule {
  try {
    const raw = localStorage.getItem(SCHEDULE_STORAGE_KEY)
    return sanitizeSchedule(raw === null ? null : JSON.parse(raw), presets)
  } catch {
    return sanitizeSchedule(null, presets)
  }
}

export function saveSchedule(schedule: Schedule): void {
  try {
    localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(schedule))
  } catch (error) {
    console.error('Failed to save the schedule', error)
  }
}

/**
 * Which of the desktop's factory visual presets the phone shows: light or
 * dark, and the chosen preset in each, so switching modes returns to the
 * preset last used in that mode, as the desktop does.
 */
export interface MobileLook {
  mode: 'light' | 'dark'
  /** Index into LIGHT_FACTORY_PRESETS / DARK_FACTORY_PRESETS. */
  preset: { light: number; dark: number }
}

const LOOK_STORAGE_KEY = 'thockdown:look'
const PRESET_COUNT = 5
/** Paper in light mode, Dark (Default) in dark mode, starting dark. */
export const DEFAULT_LOOK: MobileLook = { mode: 'dark', preset: { light: 3, dark: 0 } }

function presetIndex(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < PRESET_COUNT ? value : fallback
}

export function loadLook(): MobileLook {
  try {
    const raw = localStorage.getItem(LOOK_STORAGE_KEY)
    if (raw === null) return DEFAULT_LOOK
    const parsed = JSON.parse(raw) as Partial<MobileLook> | null
    return {
      mode: parsed?.mode === 'dark' ? 'dark' : 'light',
      preset: {
        light: presetIndex(parsed?.preset?.light, DEFAULT_LOOK.preset.light),
        dark: presetIndex(parsed?.preset?.dark, DEFAULT_LOOK.preset.dark),
      },
    }
  } catch {
    return DEFAULT_LOOK
  }
}

export function saveLook(look: MobileLook): void {
  try {
    localStorage.setItem(LOOK_STORAGE_KEY, JSON.stringify(look))
  } catch (error) {
    console.error('Failed to save the look', error)
  }
}

const TIMER_STORAGE_KEY = 'thockdown:soundscape-timer'

/** The timer's duration and whether it is on (timer.ts). */
export function loadTimer(): TimerSettings {
  try {
    const stored = localStorage.getItem(TIMER_STORAGE_KEY)
    return stored ? sanitizeTimer(JSON.parse(stored)) : DEFAULT_TIMER
  } catch {
    return DEFAULT_TIMER
  }
}

export function saveTimer(timer: TimerSettings): void {
  try {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timer))
  } catch (error) {
    console.error('Failed to save the timer', error)
  }
}

/** The lengths a clip may be, in minutes, in the order the clip button's drag steps through them. */
export const CLIP_MINUTES = [2, 5, 15, 30, 60] as const
const CLIP_STORAGE_KEY = 'thockdown:clip-minutes'
const DEFAULT_CLIP_MINUTES = 5

export function loadClipMinutes(): number {
  try {
    const value = Number(localStorage.getItem(CLIP_STORAGE_KEY))
    return (CLIP_MINUTES as readonly number[]).includes(value) ? value : DEFAULT_CLIP_MINUTES
  } catch {
    return DEFAULT_CLIP_MINUTES
  }
}

export function saveClipMinutes(minutes: number): void {
  try {
    localStorage.setItem(CLIP_STORAGE_KEY, String(minutes))
  } catch (error) {
    console.error('Failed to save the clip length', error)
  }
}

/**
 * The phone's text size, on the desktop's UI Font scale (`@thockdown/look/uiFontScale`).
 * 0.9 draws the stylesheets' sizes at 0.99, the size the phone had before it was a setting.
 */
export const DEFAULT_PHONE_UI_FONT_SCALE = 0.9
const UI_FONT_SCALE_STORAGE_KEY = 'thockdown:ui-font-scale'

export function loadUiFontScale(): number {
  try {
    const value = Number(localStorage.getItem(UI_FONT_SCALE_STORAGE_KEY))
    return value >= UI_FONT_SCALE_MIN && value <= UI_FONT_SCALE_MAX ? roundUiFontScale(value) : DEFAULT_PHONE_UI_FONT_SCALE
  } catch {
    return DEFAULT_PHONE_UI_FONT_SCALE
  }
}

export function saveUiFontScale(scale: number): void {
  try {
    localStorage.setItem(UI_FONT_SCALE_STORAGE_KEY, String(scale))
  } catch {
    // Storage unavailable: the size holds for this run.
  }
}

const UI_FONT_STYLE_STORAGE_KEY = 'thockdown:ui-font-style'

/** The interface font (Options > UI Font), from the desktop's list (uiTypography.ts). */
export function loadUiFontStyle(): UiFontKey {
  try {
    const value = localStorage.getItem(UI_FONT_STYLE_STORAGE_KEY)
    return UI_FONT_OPTIONS.find((option) => option.key === value)?.key ?? DEFAULT_UI_FONT_KEY
  } catch {
    return DEFAULT_UI_FONT_KEY
  }
}

export function saveUiFontStyle(key: UiFontKey): void {
  try {
    localStorage.setItem(UI_FONT_STYLE_STORAGE_KEY, key)
  } catch {
    // Storage unavailable: the font holds for this run.
  }
}
