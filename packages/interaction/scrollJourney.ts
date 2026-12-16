// How a scrollbar-click journey is shaped.
//
// ## The problem with going a long way
//
// A journey across a large document is tens or hundreds of thousands of
// pixels. Travelling all of it means either taking seconds over it, or moving
// so fast that everything between the two ends is an unreadable smear anyway.
// The old answer was a velocity plateau with a duration cap on top, and it had
// a worse failure than either: past 200,000px the plateau swallowed the whole
// curve, so the longest journeys had no easing at all -- they began at full
// speed and stopped dead.
//
// ## What happens instead
//
// The middle is cut, and the cut is covered.
//
//   ramp-up          bridge              ramp-down
//   real scroll      spoof text          real scroll
//   rest -> peak     peak                peak -> rest
//
// The reader sets off, travels through something plausible, and arrives --
// which is what a long journey feels like from the inside. What they never
// see is the part in between, because the scroller does its jump underneath a
// curtain of spoof text moving at the same speed (see the bridge module).
//
// Two things fall out of this that the plateau could not give:
//
//   * the total is ~0.45s whether the jump is 20,000px or 1,200,000px, so
//     nothing needs a duration cap and `maxSpeed` goes back to meaning peak
//     velocity and nothing else;
//   * there is no coasting through geometry nobody has measured. The only
//     scrolling that happens for real is the two ends, and both of those are
//     near a place the reader already is or is about to be.
//
// ## Where the threshold comes from
//
// It is not a tuned number. A journey shorter than ramp-up plus ramp-down has
// no middle to cut, so it is played as an ordinary uninterrupted bell -- which
// is exactly what the existing engine already does well. Longer than that, and
// there is something to cover.

import {
  buildReleaseRampDownPlanFromCurrentParams,
  buildScrollRampUpPlanFromCurrentParams,
  getRenderScrollMaxSpeedPxPerSec,
  sampleCurveRampPlan,
  type CurveRampPlan,
} from './ScrollCurvePlan';
import { clamp } from './clamp'

/**
 * How long the bridge lasts, at its shortest and longest.
 *
 * The floor is what it takes to read as travel rather than as a cut. The
 * ceiling is what it takes before a reader starts waiting rather than
 * arriving. Between them it grows with the logarithm of the distance, so that
 * crossing a whole document feels longer than crossing a fifth of one without
 * ever growing in proportion to it.
 */
export const SCROLL_BRIDGE_MIN_MS = 80;
export const SCROLL_BRIDGE_MAX_MS = 250;

/**
 * The distance, as a multiple of the cut threshold, at which the bridge
 * reaches its longest. Chosen so the growth is spread across the range of
 * journeys that actually occur rather than saturating on the first long one.
 */
export const SCROLL_BRIDGE_FULL_AT_MULTIPLE = 200;

export interface DirectJourney {
  kind: 'direct';
  signedDistancePx: number;
}

export interface BridgedJourney {
  kind: 'bridged';
  signedDistancePx: number;
  /** Played for real, from where the reader is. */
  rampUp: CurveRampPlan;
  /** Played for real, arriving exactly on the target. */
  rampDown: CurveRampPlan;
  /** How long the curtain covers the cut. */
  bridgeDurationSec: number;
  /** How far the curtain travels while it does, at peak speed. */
  bridgeDistancePx: number;
  peakSpeedPxPerSec: number;
}

export type ScrollJourney = DirectJourney | BridgedJourney;

/**
 * What a bridged journey actually did, handed back to whoever asked for it.
 *
 * The bridge's duration is the engine's to report rather than the planner's:
 * a curtain has to sweep at least a few viewports to cover anything, so what
 * it really takes is only known once a pane has been asked. Anything wanting
 * to move in step with the journey -- the scrollbar thumb -- needs the number
 * that happened, not the one that was planned.
 */
export interface ScrollJourneyTiming {
  rampUp: CurveRampPlan;
  rampDown: CurveRampPlan;
  bridgeDurationSec: number;
}


/**
 * The bridge's duration for a journey `distancePx` long, where `thresholdPx`
 * is the shortest journey that gets one.
 */
export function resolveBridgeDurationMs(distancePx: number, thresholdPx: number): number {
  if (!(thresholdPx > 0) || !(distancePx > thresholdPx)) return SCROLL_BRIDGE_MIN_MS;
  const growth = (SCROLL_BRIDGE_MAX_MS - SCROLL_BRIDGE_MIN_MS) / Math.log2(SCROLL_BRIDGE_FULL_AT_MULTIPLE);
  return clamp(
    SCROLL_BRIDGE_MIN_MS + (growth * Math.log2(distancePx / thresholdPx)),
    SCROLL_BRIDGE_MIN_MS,
    SCROLL_BRIDGE_MAX_MS,
  );
}

/**
 * Shapes a journey of `signedDistancePx`, using the current curve settings.
 *
 * Returns a direct journey when there is no middle worth cutting, in which
 * case the caller should use the ordinary point-to-point engine. Returns null
 * only when the curve settings cannot produce a ramp at all, which the caller
 * should also treat as "travel it directly".
 */
/**
 * The shortest journey that is bridged when no bridge is required: the two
 * ramps' distance at the current curve. A pane whose whole scroll range is
 * shorter can never raise a curtain unless it is windowed, so it need not
 * draw one ahead (scrollCurtain.ts's prewarm). Null when the curve cannot
 * produce a ramp.
 */
export function scrollBridgeThresholdPx(): number | null {
  const peakSpeedPxPerSec = Math.max(1, getRenderScrollMaxSpeedPxPerSec());
  const rampUp = buildScrollRampUpPlanFromCurrentParams(1, peakSpeedPxPerSec);
  const rampDownPlan = buildReleaseRampDownPlanFromCurrentParams(1, peakSpeedPxPerSec);
  if (!rampUp || !rampDownPlan) return null;
  return Math.abs(rampUp.signedDistancePx)
    + Math.abs(rampDownPlan.signedDistanceForFullCurve * (1 - rampDownPlan.apexProgress));
}

export function planScrollJourney(
  signedDistancePx: number,
  options?: {
    /**
     * Bridge however short the journey is.
     *
     * The threshold below asks "is there a middle worth cutting", which is
     * the right question for a pane holding its whole document: a hop shorter
     * than the two ramps has no middle, and the ordinary curve does it well.
     *
     * On a WINDOWED pane it is the wrong question entirely. What decides
     * there is whether a plain scroll can reach the target at all, and for a
     * destination outside the mounted window it cannot -- at any distance.
     * Measured, the threshold is 11,369px at the default curve, which on a
     * 371px pane is about thirty screenfuls: every scrollbar click landing
     * nearer than that was planned as direct, aimed at a pixel the scroller
     * did not have, clamped, and arrived short with no curtain. In a document
     * past the windowing threshold that is nearly every click.
     */
    requireBridge?: boolean
  },
): ScrollJourney | null {
  const distancePx = Math.abs(signedDistancePx);
  if (!(distancePx > 0)) return { kind: 'direct', signedDistancePx };

  const direction: -1 | 1 = signedDistancePx >= 0 ? 1 : -1;
  const peakSpeedPxPerSec = Math.max(1, getRenderScrollMaxSpeedPxPerSec());

  const rampUp = buildScrollRampUpPlanFromCurrentParams(direction, peakSpeedPxPerSec);
  const rampDownPlan = buildReleaseRampDownPlanFromCurrentParams(direction, peakSpeedPxPerSec);
  if (!rampUp || !rampDownPlan) return null;

  const rampDown: CurveRampPlan = {
    cdf: rampDownPlan.cdf,
    tSec: rampDownPlan.tSec,
    fromX: rampDownPlan.apexX,
    fromProgress: rampDownPlan.apexProgress,
    durationSec: rampDownPlan.tailDurationSec,
    signedDistanceForFullCurve: rampDownPlan.signedDistanceForFullCurve,
    signedDistancePx: rampDownPlan.signedDistanceForFullCurve * (1 - rampDownPlan.apexProgress),
  };

  const thresholdPx = Math.abs(rampUp.signedDistancePx) + Math.abs(rampDown.signedDistancePx);
  if (!options?.requireBridge && !(distancePx > thresholdPx)) {
    return { kind: 'direct', signedDistancePx };
  }

  const bridgeDurationSec = resolveBridgeDurationMs(distancePx, thresholdPx) / 1000;

  return {
    kind: 'bridged',
    signedDistancePx,
    rampUp,
    rampDown,
    bridgeDurationSec,
    bridgeDistancePx: direction * peakSpeedPxPerSec * bridgeDurationSec,
    peakSpeedPxPerSec,
  };
}

/**
 * The scroll position the cut lands on: the target, backed off by exactly the
 * ramp-down's own distance, so the ramp-down arrives on the target rather than
 * near it.
 */
export function resolveBridgeLandingPx(journey: BridgedJourney, targetScrollTopPx: number): number {
  return targetScrollTopPx - journey.rampDown.signedDistancePx;
}

// ---------------------------------------------------------------------------
// The journey as one continuous displacement.
//
// A bridged journey used to be three phases with three different notions of
// motion: the scroller moved for the ramps, the curtain moved for the middle,
// and the middle's motion was a constant speed because that was the only phase
// with one. That is why the curtain could only ever cover the middle -- and on
// a windowed pane, where the mounted runway is a couple of thousand pixels
// against ramps of tens of thousands, the middle is a small fraction of the
// time the real text is unavailable. The rest of it was the reader staring at
// a pinned scroller: measured at 94 consecutive frames, about 1.6 seconds.
//
// These three functions replace that with one quantity: where the document
// WOULD be, relative to where it set off, if every block of it were mounted.
// The engine then has only one decision to make each frame -- whether that
// position can be shown with real text or has to be shown with spoof -- and
// the curtain covers exactly the interval where it cannot. See
// NonQuantizedSmoothScroll.ts.
//
// It also makes both seams continuous by construction. The curtain is driven
// by this same displacement, so it enters at exactly the speed the real text
// was moving when the runway ran out, and leaves at exactly the speed the real
// text picks up again -- rather than at a constant peak speed that matches
// neither end.
// ---------------------------------------------------------------------------

/** Signed displacement from the start of a bridged journey, at `elapsedSec`. */
export function sampleJourneyDisplacement(journey: BridgedJourney, elapsedSec: number): number {
  if (!(elapsedSec > 0)) return 0;
  const rampUpSec = journey.rampUp.durationSec;
  const plateauEndSec = rampUpSec + journey.bridgeDurationSec;

  if (elapsedSec < rampUpSec) return sampleCurveRampPlan(journey.rampUp, elapsedSec);

  const afterRampUpPx = journey.rampUp.signedDistancePx;
  if (elapsedSec < plateauEndSec) {
    const direction = journey.signedDistancePx >= 0 ? 1 : -1;
    return afterRampUpPx + (direction * journey.peakSpeedPxPerSec * (elapsedSec - rampUpSec));
  }

  return afterRampUpPx
    + journey.bridgeDistancePx
    + sampleCurveRampPlan(journey.rampDown, elapsedSec - plateauEndSec);
}

/** Everything the journey covers, start to finish. Signed. */
export function journeyTotalDisplacementPx(journey: BridgedJourney): number {
  return journey.rampUp.signedDistancePx
    + journey.bridgeDistancePx
    + journey.rampDown.signedDistancePx;
}

/** How long it all takes. */
export function journeyDurationSec(journey: BridgedJourney): number {
  return journey.rampUp.durationSec
    + journey.bridgeDurationSec
    + journey.rampDown.durationSec;
}
