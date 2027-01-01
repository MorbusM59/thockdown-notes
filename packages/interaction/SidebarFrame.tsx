/**
 * THE SIDEBAR FRAME, which both apps draw their sidebar in: the panel the
 * content scrolls in (with its texture layer, which scrolls with it), the
 * scrollbar slot beside it, and the dock below both, across the whole width. The view
 * selector and anything else above the frame are the app's, drawn before it.
 *
 * The scrollbar is a slot rather than a component because the platforms draw
 * it differently (the desktop's canonical scroll rail, the phone's page
 * scrollbar).
 * Styles: sidebarFrame.css.
 */
import type { ReactNode, Ref } from 'react'

export interface SidebarFrameProps {
  /** The panel scrolls itself (a scrollbar beside it); otherwise its content does (a tree or a list with its own scroller). */
  panelMode: boolean
  contentRef?: Ref<HTMLDivElement>
  textureRef?: Ref<HTMLDivElement>
  /** Below the panel and its scrollbar: the docks. */
  dock?: ReactNode
  /** In the scrollbar slot. Null where the panel is not scrolled: there is then no slot, and the panel has its room. */
  scrollbar?: ReactNode
  /** Right above and below the panel, as wide as it is (the paged reader's bars). */
  head?: ReactNode
  foot?: ReactNode
  children: ReactNode
}

export function SidebarFrame({ panelMode, contentRef, textureRef, dock, scrollbar, head, foot, children }: SidebarFrameProps) {
  return (
    <div className="sidebar-frame-stack">
      <div className={`sidebar-scroll-frame${panelMode ? '' : ' is-tree-mode'}`}>
        <div className="sidebar-content-column">
          {head}
          <div className="sidebar-wrapper">
            <div className={`sidebar-content${panelMode ? ' is-scrollbar-mode' : ' is-tree-mode'}`} ref={contentRef}>
              <div ref={textureRef} className="sidebar-content-texture" />
              {children}
            </div>
          </div>
          {foot}
        </div>
        {scrollbar === null ? null : (
          <aside className="sidebar-scrollbar-slot" aria-hidden="true">
            <div className="sidebar-scrollbar-slot-inner">{scrollbar}</div>
          </aside>
        )}
      </div>
      {dock}
    </div>
  )
}
