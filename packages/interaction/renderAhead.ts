/**
 * Renders a long list's rows BEFORE they scroll into view.
 *
 * A row marked `content-visibility: auto` is skipped until it nears the
 * viewport, then styled, laid out and painted on the main thread in the frame
 * it arrives. Scrolling into a run of unrendered rows therefore pays for a
 * whole screenful at once, at the moment it shows, and a fast swipe outruns
 * it: the rows arrive empty. The browser's own margin for "near" is not
 * settable.
 *
 * So each row matching `selector` is watched by one IntersectionObserver whose
 * margin reaches `aheadViewports` screens beyond the scroller on either side,
 * and a row inside it carries `data-render-ahead`, which the stylesheet turns
 * into `content-visibility: visible`. A row is then rendered as it crosses
 * that margin, a few at a time over the frames of the approach, and is ready
 * when it arrives. Rows far away again lose the mark, so a list of thousands
 * keeps only a few screens rendered.
 *
 * Rows added later (a fold opening, a new set) are picked up by a
 * MutationObserver on the list.
 */
export const RENDER_AHEAD_ATTRIBUTE = 'data-render-ahead'

export function installRenderAhead(scroller: HTMLElement, list: HTMLElement, selector: string, aheadViewports = 2): () => void {
  const intersections = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.setAttribute(RENDER_AHEAD_ATTRIBUTE, '')
      else entry.target.removeAttribute(RENDER_AHEAD_ATTRIBUTE)
    }
  }, { root: scroller, rootMargin: `${aheadViewports * 100}% 0px` })

  const observeWithin = (node: Node) => {
    if (!(node instanceof Element)) return
    if (node.matches(selector)) intersections.observe(node)
    for (const row of node.querySelectorAll(selector)) intersections.observe(row)
  }
  observeWithin(list)
  // Removed rows need no unobserve: the observer holds its targets weakly
  // once they leave the document.
  const mutations = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) observeWithin(node)
  })
  mutations.observe(list, { childList: true, subtree: true })
  return () => {
    mutations.disconnect()
    intersections.disconnect()
  }
}
