/** The box around `node`, inside `within`, that scrolls sideways and has more than its own width to show. */
export function sidewaysBoxAround(node: Node | null, within: Element): Element | null {
  let element = node instanceof Element ? node : node?.parentElement ?? null
  for (; element && element !== within; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth) continue
    const { overflowX } = getComputedStyle(element)
    if (overflowX === 'auto' || overflowX === 'scroll') return element
  }
  return null
}
