/** A tap of the phone's vibration motor, and how it is to feel (HapticsPlugin.java). A browser has none. */
import { Capacitor, registerPlugin } from '@capacitor/core'

export const HAPTIC_FEELS = ['soft', 'tick', 'click'] as const
export type HapticFeel = (typeof HAPTIC_FEELS)[number]

export interface HapticSettings {
  feel: HapticFeel
  /** 0..1; at 0 it is off. */
  strength: number
}

export const DEFAULT_HAPTICS: Readonly<HapticSettings> = { feel: 'click', strength: 0.5 }

/** Stored settings, whatever was stored. */
export function sanitizeHaptics(stored: unknown): HapticSettings {
  const { feel, strength } = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof HapticSettings, unknown>>
  return {
    feel: HAPTIC_FEELS.find((known) => known === feel) ?? DEFAULT_HAPTICS.feel,
    strength: typeof strength === 'number' && Number.isFinite(strength) ? Math.max(0, Math.min(1, strength)) : DEFAULT_HAPTICS.strength,
  }
}

interface HapticsPlugin {
  tap(options: HapticSettings): void
}

const plugin = Capacitor.isNativePlatform() ? registerPlugin<HapticsPlugin>('Haptics') : null

export function hapticTap(settings: HapticSettings): void {
  if (settings.strength > 0) plugin?.tap(settings)
}
