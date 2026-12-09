import { reportFailure } from '@thockdown/audio/healthLog'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DependencyList, type MutableRefObject, type RefCallback } from 'react'

/** How a pooled canvas is shown: the attributes its component would have written on a `<canvas>` of its own. */
export interface WebGL2CanvasLook {
  className?: string
  style?: CSSProperties
}

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = { premultipliedAlpha: true, alpha: true, antialias: false }

/**
 * Canvases whose WebGL2 context outlived the component that used it, shrunk to
 * one pixel (which frees the drawing buffer) and waiting to be used again.
 * Creating a context and releasing it cost the phone about 36 ms per opening
 * of the visualizer (DevTools on the device: getContext 86 ms and loseContext
 * 60 ms over two openings and two closings), held under the frozen screen of
 * the display change. A context kept here costs its GPU process entry and
 * its compiled state, not a buffer.
 */
const pool: { canvas: HTMLCanvasElement, gl: WebGL2RenderingContext }[] = []
/** The most contexts kept: the visualizer's three, plus one. Beyond it a context is released as before. */
const POOL_MAX = 4

function takeCanvas(): { canvas: HTMLCanvasElement, gl: WebGL2RenderingContext } | null {
  while (pool.length > 0) {
    const kept = pool.pop()!
    if (!kept.gl.isContextLost()) {
      resetState(kept.gl)
      return kept
    }
  }
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES)
  return gl ? { canvas, gl } : null
}

/** A reused context starts from the state a new one has, since every user was written against a new one. */
function resetState(gl: WebGL2RenderingContext): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.bindVertexArray(null)
  gl.bindBuffer(gl.ARRAY_BUFFER, null)
  gl.useProgram(null)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, null)
  for (const cap of [gl.BLEND, gl.DEPTH_TEST, gl.SCISSOR_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(cap)
  gl.blendFunc(gl.ONE, gl.ZERO)
  gl.clearColor(0, 0, 0, 0)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
}

function returnCanvas(kept: { canvas: HTMLCanvasElement, gl: WebGL2RenderingContext }): void {
  kept.canvas.remove()
  if (kept.gl.isContextLost()) return
  if (pool.length < POOL_MAX) {
    kept.canvas.width = 1
    kept.canvas.height = 1
    kept.canvas.removeAttribute('class')
    kept.canvas.removeAttribute('style')
    pool.push(kept)
    return
  }
  // A WebGL context and its drawing buffer belong to the GPU process and are
  // freed only when the canvas is garbage collected, which can be long after
  // it left the page: released explicitly, or switching layouts repeatedly
  // ran the GPU out of memory (GL_OUT_OF_MEMORY, then a lost, black scene).
  kept.gl.getExtension('WEBGL_lose_context')?.loseContext()
}

/**
 * Runs `setup` against a WebGL2 canvas that this hook places in the returned
 * host (an element with `display: contents`, so the canvas lays out as its
 * parent's child), and sets `canvasRef` to it. The canvas and its context
 * come from a POOL and go back to it on unmount, so a remount (the
 * visualizer opened again) reuses a context rather than creating one.
 *
 * A context lost while in use (the GPU process reset, the driver took it
 * back) is a failure, reported; `webglcontextlost` is cancelled so the
 * browser may restore it, and `webglcontextrestored` runs `setup` again.
 */
export function useWebGL2Canvas(
  canvasRef: MutableRefObject<HTMLCanvasElement | null>,
  look: WebGL2CanvasLook,
  setup: (gl: WebGL2RenderingContext, canvas: HTMLCanvasElement) => (() => void) | void,
  deps: DependencyList,
): RefCallback<HTMLElement> {
  const [generation, setGeneration] = useState(0)
  const [kept, setKept] = useState<{ canvas: HTMLCanvasElement, gl: WebGL2RenderingContext } | null>(null)
  const hostRef = useRef<HTMLElement | null>(null)
  const lookRef = useRef(look)
  lookRef.current = look

  // A layout effect, so the canvas is in place (and `canvasRef` set) before any passive effect reads it.
  useLayoutEffect(() => {
    const host = hostRef.current
    const taken = host ? takeCanvas() : null
    if (!host || !taken) return
    host.appendChild(taken.canvas)
    canvasRef.current = taken.canvas
    const onLost = (event: Event) => {
      event.preventDefault()
      reportFailure('visualizer', `WebGL context lost on a ${taken.canvas.width}x${taken.canvas.height} canvas`)
    }
    const onRestored = () => setGeneration((g) => g + 1)
    taken.canvas.addEventListener('webglcontextlost', onLost)
    taken.canvas.addEventListener('webglcontextrestored', onRestored)
    setKept(taken)
    return () => {
      taken.canvas.removeEventListener('webglcontextlost', onLost)
      taken.canvas.removeEventListener('webglcontextrestored', onRestored)
      if (canvasRef.current === taken.canvas) canvasRef.current = null
      setKept(null)
      returnCanvas(taken)
    }
  }, [canvasRef])

  useLayoutEffect(() => {
    if (!kept) return
    kept.canvas.className = look.className ?? ''
    kept.canvas.setAttribute('aria-hidden', 'true')
    Object.assign(kept.canvas.style, look.style ?? {})
  }, [kept, look.className, look.style])

  useEffect(() => {
    if (!kept || kept.gl.isContextLost()) return
    return setup(kept.gl, kept.canvas) ?? undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, kept, generation])

  return useCallback((element: HTMLElement | null) => { hostRef.current = element }, [])
}

/** Compiles and links a program; the shaders are deleted once linked, since the program keeps what it needs. */
export function linkProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()!
  const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, src]) => {
    const shader = gl.createShader(type as number)!
    gl.shaderSource(shader, src as string)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    return shader
  })
  gl.linkProgram(program)
  for (const shader of shaders) { gl.detachShader(program, shader); gl.deleteShader(shader) }
  return program
}
