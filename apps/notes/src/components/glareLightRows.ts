import type { GlazeSettings } from '@thockdown/look/glaze'
import type { GlazeStripe } from '@thockdown/look/loadoutTheme'
import { canUseShaderGlaze } from '@thockdown/visualizer/visualizer/glazeShaderSupport'

/** Whether the still glare is drawn by `GlareLight` rather than by the CSS stacks. */
export function drawsGlareAsLight(glaze: GlazeSettings, inverted: boolean): boolean {
  return inverted && glaze.linearStackCount > 0 && glaze.linearOpacity > 0 && canUseShaderGlaze()
}

/**
 * One row per stack, a texel per pattern px, premultiplied RGBA in floats
 * (whole levels here would bring back the rounding `GlareLight` exists to
 * avoid). A stripe's end texel carries the share of it the stripe covers.
 */
export function buildGlareRows(stacks: ReadonlyArray<{ stripes: GlazeStripe[]; periodPx: number }>): { data: Float32Array; width: number; height: number } {
  const width = Math.max(1, ...stacks.map((stack) => Math.ceil(stack.periodPx)))
  const height = Math.max(1, stacks.length)
  const data = new Float32Array(width * height * 4)
  stacks.forEach((stack, row) => {
    const period = Math.ceil(stack.periodPx)
    for (const { startPx, endPx, rgba: [r, g, b, alpha] } of stack.stripes) {
      for (let x = Math.floor(startPx); x < Math.ceil(endPx); x += 1) {
        const covered = alpha * Math.max(0, Math.min(x + 1, endPx) - Math.max(x, startPx))
        const i = (row * width + (x % period)) * 4
        data[i] += (r / 255) * covered
        data[i + 1] += (g / 255) * covered
        data[i + 2] += (b / 255) * covered
        data[i + 3] += covered
      }
    }
  })
  return { data, width, height }
}
