/**
 * The features that can be switched off entirely. Color grading, the
 * visualizer glaze and the custom cursor are switched in Options >
 * Performance; the keystroke sounds by their Mute preset; spell checking from
 * its own section. The switch is an override
 * and nothing else: its options stay in the panel, but whatever it runs --
 * listeners, an audio graph, an analysis, an overlay, an animation -- is not
 * started, so it costs nothing. Each feature's consumer reads its flag here
 * and is responsible for that teardown; this module only says which are on.
 *
 * These are app-wide, not part of a layout: a layout decides how a feature
 * looks or sounds (a layout may still choose silent keys), the toggle
 * decides whether the feature exists at all. Persisted as one record on `PersistedMenuState.features`, so a new feature is one id
 * here and touches no schema. Kept free of the DOM so the main process's
 * `sanitizeMenu` can use it.
 */

export const FEATURE_IDS = ['spellCheck', 'customCursor', 'keySounds', 'colorGrading', 'visualizerGlaze'] as const

export type FeatureId = typeof FEATURE_IDS[number]

export type FeatureToggles = Record<FeatureId, boolean>

export const DEFAULT_FEATURE_TOGGLES: FeatureToggles = {
  spellCheck: false,
  customCursor: true,
  keySounds: true,
  colorGrading: true,
  visualizerGlaze: true,
}

/**
 * Reads the persisted record, falling back for a save written before it
 * existed to the separate fields that held four of these flags then
 * (`spellCheckEnabled` and `customCursorEnabled`), so an
 * upgrade keeps what the reader had chosen. A record saved before a feature
 * joined it takes that feature's old field too.
 */
export function sanitizeFeatureToggles(menu: unknown): FeatureToggles {
  const source = (menu && typeof menu === 'object' ? menu : {}) as Record<string, unknown>
  const stored = (source.features && typeof source.features === 'object' ? source.features : null) as Record<string, unknown> | null
  const legacy: Partial<Record<FeatureId, unknown>> = {
    spellCheck: source.spellCheckEnabled,
    customCursor: source.customCursorEnabled,
  }
  const result = { ...DEFAULT_FEATURE_TOGGLES }
  for (const id of FEATURE_IDS) {
    const value = stored && id in stored ? stored[id] : legacy[id]
    if (typeof value === 'boolean') result[id] = value
  }
  return result
}

/**
 * The typing trail's old on/off switch, for a save written before the trail's
 * Effect slider replaced it (typingTrailSettings.ts's `effectPercent`): the
 * record's `typingTrail`, or its `flow` before the typing flow became the
 * trail, or before that the flow record's own `enabled`. Undefined when the
 * save says nothing.
 */
export function legacyTypingTrailSwitch(menu: unknown): boolean | undefined {
  const source = (menu && typeof menu === 'object' ? menu : {}) as Record<string, unknown>
  const stored = (source.features && typeof source.features === 'object' ? source.features : null) as Record<string, unknown> | null
  const flow = (source.flow && typeof source.flow === 'object' ? source.flow : {}) as Record<string, unknown>
  const value = stored && 'typingTrail' in stored ? stored.typingTrail : stored && 'flow' in stored ? stored.flow : flow.enabled
  return typeof value === 'boolean' ? value : undefined
}

/**
 * Grid Beat's old on/off switch (`features.visualizer`, or before the
 * feature record `beat.enabled`), for a save written before its three
 * effects became the switch: off reads as all three at zero
 * (`withGridBeatOff`), on keeps them. Undefined when the save says nothing.
 */
export function legacyGridBeatSwitch(menu: unknown): boolean | undefined {
  const source = (menu && typeof menu === 'object' ? menu : {}) as Record<string, unknown>
  const stored = (source.features && typeof source.features === 'object' ? source.features : null) as Record<string, unknown> | null
  const beat = (source.beat && typeof source.beat === 'object' ? source.beat : {}) as Record<string, unknown>
  const value = stored && 'visualizer' in stored ? stored.visualizer : beat.enabled
  return typeof value === 'boolean' ? value : undefined
}
