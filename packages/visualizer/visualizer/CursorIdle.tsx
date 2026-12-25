/**
 * The visualizer hides the mouse cursor once it has been still for
 * `IDLE_MS`: `is-cursor-idle` goes on the root, and visualizer.css fades the
 * custom cursor out and then hides it and the native one. Any pointer
 * movement brings it back.
 */

import { useEffect } from 'react'

const IDLE_MS = 5000

export function CursorIdle() {
  useEffect(() => {
    const root = document.documentElement
    let timer = 0
    let idle = false
    let lastInputAt = performance.now()
    // One timeout per stretch of stillness, not one per pointer event: a move
    // only notes its time, and the timeout, when it runs out, waits on for
    // what is left of the last one.
    const wait = (ms: number) => {
      timer = window.setTimeout(() => {
        const left = lastInputAt + IDLE_MS - performance.now()
        if (left > 0) { wait(left); return }
        idle = true
        root.classList.add('is-cursor-idle')
      }, ms)
    }
    const arm = () => {
      lastInputAt = performance.now()
      if (!idle) return
      idle = false
      root.classList.remove('is-cursor-idle')
      wait(IDLE_MS)
    }
    wait(IDLE_MS)
    window.addEventListener('pointermove', arm, true)
    window.addEventListener('pointerdown', arm, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', arm, true)
      window.removeEventListener('pointerdown', arm, true)
      root.classList.remove('is-cursor-idle')
    }
  }, [])
  return null
}
