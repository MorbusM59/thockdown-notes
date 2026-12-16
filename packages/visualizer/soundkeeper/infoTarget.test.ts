// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { infoTargetOf } from './infoTarget'

describe('infoTargetOf', () => {
  it('names the nearest control with a tooltip inside the pane, and nothing outside it', () => {
    document.body.innerHTML = '<div id="pane"><button data-tooltip="Next"><span id="icon"></span></button><div id="plain"></div></div><button id="dock" data-tooltip="Info"></button>'
    const pane = document.getElementById('pane')!
    expect(infoTargetOf(document.getElementById('icon'), pane)?.getAttribute('data-tooltip')).toBe('Next')
    expect(infoTargetOf(document.getElementById('plain'), pane)).toBeNull()
    expect(infoTargetOf(document.getElementById('dock'), pane)).toBeNull()
  })
})
