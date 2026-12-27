/**
 * The still glare on a dark layout: light ADDED to the finished picture.
 *
 * On a light layout the glare is a `luminosity` blend inside the color filter
 * (look.css's `.glaze-overlay-layer-linear`). A blend like that mixes with
 * what is under it and is rounded to whole levels, and the filter rounds it
 * again, so on a near-black surface, where a slider's step is worth a small
 * part of one level, rays stood still and then jumped or vanished. No grain
 * in the layer gets past that rounding.
 *
 * Adding whole levels to whole levels rounds nothing. So the stacks are summed
 * in floats here, brought to whole levels with a fixed grain (3.4 is 3 on 60%
 * of the pixels and 4 on 40%), and added by `plus-lighter` AFTER the filter,
 * where nothing mixes them again; a layout's tint (`ThemeColorizeOverlay`)
 * still lies over it, so the light takes the layout's hue. That is why this is a sibling
 * of `.app-saturate-wrapper`, not one of `ThemeGlazeLayers`.
 *
 * Where WebGL2 is unavailable the CSS stacks stay (`drawsGlareAsLight`). The
 * visualizer draws its own swaying glare (`VisualizerGlaze.tsx`).
 * `scripts/perf/verifyGlareSteps.mjs` holds that a slider's step never jumps.
 */
import { useMemo, useRef } from 'react'
import { glazeRayFan, glazeRayScale, GLAZE_LINEAR_STACK_MAX, type GlazeSettings } from '@thockdown/look/glaze'
import { buildLinearGlazeStacks } from '@thockdown/look/loadoutTheme'
import { linkProgram, useWebGL2Canvas } from '@thockdown/visualizer/visualizer/useWebGL2Canvas'
import { buildGlareRows } from './glareLightRows'

/** What the glare adds at full coverage, in levels of 255: its strength on every dark layout. */
const GLARE_LIGHT_LEVELS = 25

const VERTEX = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D rows;         // buildGlareRows
uniform int count;
uniform float period[${GLAZE_LINEAR_STACK_MAX}];
uniform vec2 dir, normal;       // glazeRayFan's across and normal
uniform vec2 sizeCss;
uniform float k, density, turnScale, dpr;
out vec4 color;
vec4 rowAt(int i, float u) {
  float t = u - period[i] * floor(u / period[i]);
  float x0 = floor(t - 0.5), f = t - 0.5 - x0;
  int w = int(ceil(period[i])), a = int(x0); if (a < 0) a += w;
  int b = a + 1; if (b >= w) b -= w;
  return mix(texelFetch(rows, ivec2(a, i), 0), texelFetch(rows, ivec2(b, i), 0), f);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, sizeCss.y * dpr - gl_FragCoord.y) / dpr - sizeCss * 0.5;
  float w = dot(p, dir);
  float u = k > 0.0 ? atan(w * k, 1.0 - dot(p, normal) * k) * turnScale : w * density;
  vec4 acc = vec4(0.0);
  for (int i = ${GLAZE_LINEAR_STACK_MAX - 1}; i >= 0; i--) { if (i >= count) continue; vec4 c = rowAt(i, u); acc = c + acc * (1.0 - c.a); }
  // Interleaved gradient noise: evenly spread thresholds, the same for every
  // channel so the grain has no hue, and fixed to the pixel so it never moves.
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  color = vec4(floor(acc.rgb * ${GLARE_LIGHT_LEVELS}.0 + grain) / 255.0, 1.0);
}`

// Under the tint overlay (9999).
const LOOK = { style: { position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'plus-lighter', zIndex: 9998 } } as const

export function GlareLight({ glaze }: { glaze: GlazeSettings }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  // By the fields the stacks are made of: a gloom or sheen step replaces the settings too.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stacks = useMemo(() => buildLinearGlazeStacks(glaze, 45), [glaze.linearSeed, glaze.linearStackCount, glaze.linearOpacity, glaze.linearSpread])
  const host = useWebGL2Canvas(ref, LOOK, (gl, canvas) => {
    const program = linkProgram(gl, VERTEX, FRAGMENT)
    gl.useProgram(program)
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'a')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

    const { data, width, height } = buildGlareRows(stacks)
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

    const u = (name: string) => gl.getUniformLocation(program, name)
    gl.uniform1i(u('count'), stacks.length)
    gl.uniform1fv(u('period'), Array.from({ length: GLAZE_LINEAR_STACK_MAX }, (_, i) => stacks[i]?.periodPx ?? 1))

    // Drawn once per change of the glaze or the window, and not on any frame between.
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const cssW = canvas.clientWidth
      const cssH = canvas.clientHeight
      // One canvas pixel per device pixel, so the grain is not scaled into blotches.
      canvas.width = Math.max(1, Math.round(cssW * dpr))
      canvas.height = Math.max(1, Math.round(cssH * dpr))
      gl.viewport(0, 0, canvas.width, canvas.height)
      const fan = glazeRayFan(glaze, cssW, cssH)
      gl.uniform2f(u('sizeCss'), cssW, cssH)
      gl.uniform1f(u('dpr'), dpr)
      gl.uniform2f(u('dir'), fan.across.x, fan.across.y)
      gl.uniform2f(u('normal'), fan.normal.x, fan.normal.y)
      gl.uniform1f(u('k'), fan.k)
      gl.uniform1f(u('density'), fan.density)
      if (fan.k > 0) gl.uniform1f(u('turnScale'), glazeRayScale(fan))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    draw()
    return () => {
      observer.disconnect()
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }, [stacks, glaze.rayCurvature, glaze.rayPosition, glaze.rayDensity])
  return <span ref={host} style={{ display: 'contents' }} />
}
