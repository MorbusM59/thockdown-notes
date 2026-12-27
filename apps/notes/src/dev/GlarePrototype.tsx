/**
 * PROTOTYPE, not for main: the glare as light added to the finished picture.
 *
 * The glare's `luminosity` blend is a mix with what is under it, rounded to
 * whole levels, so on a near-black surface a ray changes only by jumping a
 * whole level, and no grain in the layer can get past that rounding. Adding
 * whole numbers to whole numbers rounds nothing: the stacks are summed in
 * floats here, brought to levels with a fixed grain (a value of 3.4 is 3 on
 * 60% of the pixels and 4 on 40%), and added by `plus-lighter` AFTER the
 * color filter, so nothing rounds them again.
 *
 * On with localStorage `thockdown:proto-glare` = levels at full strength (25).
 */
import { useMemo, useRef } from 'react'
import { glazeRayFan, glazeRayScale, type GlazeSettings } from '@thockdown/look/glaze'
import { buildLinearGlazeStacks } from '@thockdown/look/loadoutTheme'
import { linkProgram } from '@thockdown/visualizer/visualizer/useWebGL2Canvas'
import { useWebGL2Canvas } from '@thockdown/visualizer/visualizer/useWebGL2Canvas'

const VERTEX = `#version 300 es
in vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D rows;
uniform int count;
uniform float period[8];
uniform vec2 dir, normal, sizeCss;
uniform float k, density, turnScale, dpr, levels;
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
  for (int i = 7; i >= 0; i--) { if (i >= count) continue; vec4 c = rowAt(i, u); acc = c + acc * (1.0 - c.a); }
  float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  color = vec4(floor(acc.rgb * levels + grain) / 255.0, 1.0);
}`

const LOOK = { style: { position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'plus-lighter', zIndex: 9998 } } as const

export function protoGlareLevels(): number {
  return Number(localStorage.getItem('thockdown:proto-glare')) || 0
}

export function GlarePrototype({ glaze, levels }: { glaze: GlazeSettings; levels: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const stacks = useMemo(() => buildLinearGlazeStacks(glaze, 45), [glaze])
  const host = useWebGL2Canvas(ref, LOOK, (gl, canvas) => {
    const program = linkProgram(gl, VERTEX, FRAGMENT)
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(program, 'a')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const width = Math.max(1, ...stacks.map((s) => Math.ceil(s.periodPx)))
    const data = new Float32Array(width * Math.max(1, stacks.length) * 4)
    stacks.forEach((stack, row) => {
      for (const { startPx, endPx, rgba: [r, g, b, alpha] } of stack.stripes) {
        for (let x = Math.floor(startPx); x < Math.ceil(endPx); x += 1) {
          const add = alpha * Math.max(0, Math.min(x + 1, endPx) - Math.max(x, startPx))
          const i = (row * width + (x % Math.ceil(stack.periodPx))) * 4
          data[i] += (r / 255) * add; data[i + 1] += (g / 255) * add; data[i + 2] += (b / 255) * add; data[i + 3] += add
        }
      }
    })
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, Math.max(1, stacks.length), 0, gl.RGBA, gl.FLOAT, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    const u = (name: string) => gl.getUniformLocation(program, name)
    gl.uniform1i(u('count'), stacks.length)
    gl.uniform1fv(u('period'), Array.from({ length: 8 }, (_, i) => stacks[i]?.periodPx ?? 1))
    gl.uniform1f(u('levels'), levels)
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const w = canvas.clientWidth, h = canvas.clientHeight
      canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr))
      gl.viewport(0, 0, canvas.width, canvas.height)
      const fan = glazeRayFan(glaze, w, h)
      gl.uniform2f(u('sizeCss'), w, h); gl.uniform1f(u('dpr'), dpr)
      gl.uniform2f(u('dir'), fan.across.x, fan.across.y); gl.uniform2f(u('normal'), fan.normal.x, fan.normal.y)
      gl.uniform1f(u('k'), fan.k); gl.uniform1f(u('density'), fan.density)
      if (fan.k > 0) gl.uniform1f(u('turnScale'), glazeRayScale(fan))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    draw()
    return () => { observer.disconnect(); gl.deleteProgram(program) }
  }, [stacks, glaze, levels])
  return <span ref={host} style={{ display: 'contents' }} aria-hidden="true" />
}
