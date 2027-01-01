import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { subscribeToBackgroundWork } from '@thockdown/interaction/backgroundWork'
import { WORK_INDICATOR_AT_REST, advanceWorkIndicator, resolveWorkIndicatorTiming } from './workIndicatorSpin'

/**
 * Turns the work indicator's wheel while the app is working and `isShown`.
 *
 * The angle is written on the element by the loop itself. As React state it
 * rendered the wheel's component for every frame of a turn, about forty times
 * after each pause in typing.
 *
 * The loop RUNS ONLY WHILE THE WHEEL IS MOVING: the subscription wakes it
 * when work begins, and it stops itself once the wheel has come back to rest,
 * so an idle app schedules no frames.
 */
export function useWorkIndicatorSpin(wheelRef: RefObject<SVGSVGElement | null>, isShown: boolean, speedX: number, ramp: number, skew: number): void {
  // Solving the phase durations integrates two curves: once per change of a slider.
  const timing = useMemo(() => resolveWorkIndicatorTiming(speedX, ramp, skew), [speedX, ramp, skew])
  const timingRef = useRef(timing)
  timingRef.current = timing

  useEffect(() => {
    const wheel = wheelRef.current
    if (!wheel || !isShown) return
    let state = WORK_INDICATOR_AT_REST
    let isWorking = false
    let frame: number | null = null
    let lastFrameMs: number | null = null

    const draw = () => { wheel.style.transform = `rotate(${state.angleDeg % 360}deg)` }
    const step = (nowMs: number) => {
      const deltaSec = lastFrameMs === null ? 0 : Math.max(0, (nowMs - lastFrameMs) / 1000)
      lastFrameMs = nowMs
      state = advanceWorkIndicator(state, deltaSec, isWorking, timingRef.current)
      draw()
      frame = state.phase === 'idle' && !isWorking ? null : requestAnimationFrame(step)
    }

    // Drawn at rest too (rotate(0deg)): an element with no transform is
    // rasterised on a different path from one with any, and the wheel coming
    // to rest would then shift by a fraction of a pixel.
    draw()
    const unsubscribe = subscribeToBackgroundWork((work) => {
      isWorking = work.pending > 0
      if (!isWorking || frame !== null) return
      lastFrameMs = null
      frame = requestAnimationFrame(step)
    })
    return () => {
      unsubscribe()
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [wheelRef, isShown])
}
