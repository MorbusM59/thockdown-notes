// Edge padding around the preview scales with line-height looseness.
// Anchored at the old "cozy" default (1.6 multiplier -> 18px) since that's
// the value most existing notes were tuned against; --preview-edge-padding
// used to jump between four hand-picked values (9/12/18/24px for
// tight/compact/cozy/wide) that didn't fit a clean formula, so this is a
// smooth approximation rather than a reproduction of those exact steps.
export function resolvePreviewEdgePaddingPx(lineHeightMultiplier: number): number {
  return 11.25 * lineHeightMultiplier
}
