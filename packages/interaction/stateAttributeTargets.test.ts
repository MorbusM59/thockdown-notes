import { describe, expect, it } from 'vitest'
import { stateTargetSelector } from './stateAttributeTargets'

const hovered = (selector: string) => stateTargetSelector(selector, 'data-hovered')

describe('stateTargetSelector', () => {
  it('is the rule\'s subject when the attribute is on it', () => {
    expect(hovered('button.bare-icon[data-hovered]')).toBe('button.bare-icon')
    expect(hovered('.markdown-preview li.task-list-item > .markdown-task-checkbox-icon[data-hovered]'))
      .toBe('.markdown-preview li.task-list-item > .markdown-task-checkbox-icon')
  })

  it('is the element that carries it when the rule reaches past it', () => {
    expect(hovered('[data-hover-host][data-hovered] .hover-swap-rest')).toBe('[data-hover-host]')
    expect(hovered('button.escape-menu-chrome-gauge[data-hovered] .escape-menu-chrome-gauge-count')).toBe('button.escape-menu-chrome-gauge')
  })

  it('counts a negation of it, whose element must be marked for it to flip', () => {
    expect(hovered('[data-hover-host]:not([data-hovered]) .hover-swap-actions.is-alone')).toBe('[data-hover-host]')
  })

  it('drops other pseudo-classes, which only widens what is marked', () => {
    expect(hovered('button:not(:disabled)[data-hovered]::after')).toBe('button')
    expect(hovered('.a:first-child > .b[data-hovered]')).toBe('.a > .b')
  })

  it('is every element where the compound says nothing else', () => {
    expect(hovered('[data-hovered]')).toBe('*')
    expect(hovered('.list > [data-hovered]')).toBe('.list > *')
    expect(hovered('.list [data-hovered] .x')).toBe('.list *')
  })

  it('is nothing for a selector that does not read it', () => {
    expect(hovered('.a .b')).toBeNull()
    expect(stateTargetSelector('button[data-pressed]', 'data-hovered')).toBeNull()
  })

  it('keeps attribute values that look like pseudos', () => {
    expect(hovered('a[href="x:y"][data-hovered]')).toBe('a[href="x:y"]')
  })
})
