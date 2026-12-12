/**
 * The typing trail: the reader's settings (Options > Typing Trail). The trail
 * itself is `typingTrail/typingTrail.ts`; this file is only the persisted
 * shape, its defaults and its sanitizer, kept free of the DOM so the main
 * process's `sanitizeMenu` can use the same sanitizer the renderer does.
 * Whether the trail exists at all is its Effect: at 0 nothing is drawn or
 * computed.
 */

export interface TypingTrailSettings {
  /** Seconds a trail box takes to fade from its creation alpha to nothing. */
  fadeMaxTime: number
  /** The fade's shape `s`: alpha at time t is `((fadeMaxTime - t) / fadeMaxTime) ^ (2 ^ s)`, so 0 is linear, positive drops early and negative holds late. */
  fadeShape: number
  /**
   * Percent of the trail colour's full alpha each typed letter adds: a new
   * box starts this much above what the previous box has faded to by then
   * (`nextTrailLevel`). Whole percents. Saves from the short time this was
   * a step count (`gain`) are not read: the field name changed, so they take
   * the default.
   */
  gainPercent: number
  /**
   * The EFFECT: percent the trail colour's alpha is scaled by, on every mark
   * and on the source frame. 0 is the trail switched off: nothing is drawn
   * or computed per keystroke (`typingTrail.configure`). It replaced the
   * trail's feature toggle, which a save from before carries over as 100 (on)
   * or 0 (off).
   */
  effectPercent: number
}

export const TRAIL_FADE_MAX_TIME_MIN = 0.5
export const TRAIL_FADE_MAX_TIME_MAX = 10
export const TRAIL_FADE_SHAPE_MIN = -5
export const TRAIL_FADE_SHAPE_MAX = 5
export const TRAIL_GAIN_PERCENT_MIN = 5
export const TRAIL_GAIN_PERCENT_MAX = 20
export const TRAIL_EFFECT_PERCENT_MIN = 0
export const TRAIL_EFFECT_PERCENT_MAX = 100

export const DEFAULT_TYPING_TRAIL_SETTINGS: TypingTrailSettings = {
  fadeMaxTime: 3,
  fadeShape: 0,
  gainPercent: 8,
  effectPercent: 0,
}

function bounded(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
}

/**
 * Reads the persisted record. A save from before the typing trail was split
 * out of the typing flow has no `typingTrail` but a `flow` record whose fade
 * and shape are this trail's, so `sanitizeMenu` passes that record's fade and
 * shape in its place (`legacyTrailFade`); every other field it carried is
 * dropped. `legacySwitch` is the old on/off switch (`legacyTypingTrailSwitch`),
 * read only when the record has no Effect yet.
 */
export function sanitizeTypingTrailSettings(input: unknown, legacySwitch?: boolean): TypingTrailSettings {
  const source = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof TypingTrailSettings, unknown>>
  const d = DEFAULT_TYPING_TRAIL_SETTINGS
  return {
    fadeMaxTime: bounded(source.fadeMaxTime, TRAIL_FADE_MAX_TIME_MIN, TRAIL_FADE_MAX_TIME_MAX, d.fadeMaxTime),
    fadeShape: bounded(source.fadeShape, TRAIL_FADE_SHAPE_MIN, TRAIL_FADE_SHAPE_MAX, d.fadeShape),
    gainPercent: Math.round(bounded(source.gainPercent, TRAIL_GAIN_PERCENT_MIN, TRAIL_GAIN_PERCENT_MAX, d.gainPercent)),
    effectPercent: Math.round(bounded(
      source.effectPercent,
      TRAIL_EFFECT_PERCENT_MIN,
      TRAIL_EFFECT_PERCENT_MAX,
      legacySwitch === undefined ? d.effectPercent : legacySwitch ? TRAIL_EFFECT_PERCENT_MAX : TRAIL_EFFECT_PERCENT_MIN,
    )),
  }
}
