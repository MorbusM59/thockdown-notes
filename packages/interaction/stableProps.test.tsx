// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memoWithStableCallbacks } from './stableProps'

describe('memoWithStableCallbacks', () => {
  const globals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  beforeEach(() => { globals.IS_REACT_ACT_ENVIRONMENT = true })
  afterEach(() => { globals.IS_REACT_ACT_ENVIRONMENT = undefined })

  it('renders for a changed value, not for a new function, and calls the newest function', () => {
    let renders = 0
    let press = () => {}
    const Child = memoWithStableCallbacks(({ label, onPress }: { label: string; onPress: () => void }) => {
      renders += 1
      press = onPress
      return <span>{label}</span>
    })
    const pressed: string[] = []
    const host = document.createElement('div')
    const root = createRoot(host)
    act(() => root.render(<Child label="a" onPress={() => pressed.push('first')} />))
    act(() => root.render(<Child label="a" onPress={() => pressed.push('second')} />))
    expect(renders).toBe(1)
    press()
    expect(pressed).toEqual(['second'])
    act(() => root.render(<Child label="b" onPress={() => {}} />))
    expect(renders).toBe(2)
    expect(host.textContent).toBe('b')
    act(() => root.unmount())
  })

  it('detaches a callback ref that is no longer passed, and attaches it again', () => {
    const Child = memoWithStableCallbacks(({ boxRef }: { boxRef?: (el: HTMLDivElement | null) => void }) => <div ref={boxRef} />)
    const seen: string[] = []
    const boxRef = (el: HTMLDivElement | null) => { seen.push(el ? 'attached' : 'detached') }
    const root = createRoot(document.createElement('div'))
    act(() => root.render(<Child boxRef={boxRef} />))
    act(() => root.render(<Child boxRef={undefined} />))
    expect(seen).toEqual(['attached', 'detached'])
    act(() => root.render(<Child boxRef={boxRef} />))
    act(() => root.unmount())
    expect(seen).toEqual(['attached', 'detached', 'attached', 'detached'])
  })
})
