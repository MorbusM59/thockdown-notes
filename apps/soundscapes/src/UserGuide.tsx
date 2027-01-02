/**
 * THE USER GUIDE (guideText.ts has what it says), in place of the tab's page
 * and its dock while the info button is on: one section at a time, under it a
 * bar with the sections beside it and its name, which shows the contents.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { ContentsList } from './ContentsList'
import { DividerEntry } from './DividerEntry'
import { CHIP, DockButton } from './noteDock'
import { iconClassOf } from './iconClass'
import { PageScrollbar } from './PageScrollbar'
import { GUIDE_SECTIONS, type GuideSectionId } from './guideText'

const CONTENTS = GUIDE_SECTIONS.map(({ id, title, entries }) => ({
  key: id as string,
  label: title,
  sections: entries.filter((entry) => entry.title !== title).map((entry) => ({ key: entry.title, label: entry.title })),
}))

/** `openAt`: the section it opens at. */
export function UserGuide({ openAt }: { openAt: GuideSectionId }) {
  /** The section shown, and its entry to go to, or null for its start. A new object goes there again. */
  const [place, setPlace] = useState(() => ({ at: GUIDE_SECTIONS.findIndex(({ id }) => id === openAt), entry: null as string | null }))
  const [contentsOpen, setContentsOpen] = useState(false)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const section = GUIDE_SECTIONS[place.at]!

  useEffect(() => (scrollerRef.current ? installTouchScroll(scrollerRef.current) : undefined), [])
  useLayoutEffect(() => {
    // The contents go to the section shown by themselves.
    const scroller = scrollerRef.current
    if (!scroller || contentsOpen) return
    const entry = place.entry === null ? undefined : [...scroller.querySelectorAll<HTMLElement>('[data-guide-entry]')].find((element) => element.dataset.guideEntry === place.entry)
    scroller.scrollTop = 0
    if (entry) scroller.scrollTop = entry.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  }, [place, contentsOpen])

  const go = (at: number, entry: string | null) => {
    setContentsOpen(false)
    setPlace({ at, entry })
  }
  const step = (direction: 1 | -1) => {
    const to = place.at + direction
    const target = GUIDE_SECTIONS[to]
    const name = direction === 1 ? 'Next section' : 'Previous section'
    return (
      <DockButton
        className=""
        label={target ? `${name}: ${target.title}` : name}
        icon={direction === 1 ? 'fa-chevron-right' : 'fa-chevron-left'}
        dimmed={!target}
        onTap={() => { if (target) go(to, null) }}
      />
    )
  }
  const dock = (
    <div className="sidebar-plain-dock">
      <div className="mobile-guide-dock">
        <div className="mobile-guide-dock-row">
          {step(-1)}
          <button type="button" className={`${CHIP} mobile-reader-name${contentsOpen ? ' is-active' : ''}`} aria-label="Contents of the guide" aria-pressed={contentsOpen} onClick={() => setContentsOpen(!contentsOpen)}>
            <span className="fa-solid fa-bars-staggered" aria-hidden="true" />
            <span className="options-dock-entry-title">{section.title}</span>
          </button>
          {step(1)}
        </div>
      </div>
    </div>
  )
  return (
    <SidebarFrame panelMode contentRef={scrollerRef} dock={dock} scrollbar={<PageScrollbar scrollerRef={scrollerRef} />}>
      <div className="options-content sidebar-options-content mobile-tab-content" role="document" aria-label="User guide">
        {contentsOpen
          ? <ContentsList entries={CONTENTS} current={place.at} onPick={(at, key) => go(at, key === CONTENTS[at]!.key ? null : key)} />
          : (
            <OptionsFixedSection heading={section.title} iconClass={section.icon}>
              {section.entries.map(({ icon, title, body }) => (
                <div key={title} data-guide-entry={title}>
                  {title === section.title
                    // What a section says of itself stands right under its name.
                    ? <div className="divider-entry"><p>{body.split('\n').map(guideLine)}</p></div>
                    : <DividerEntry icon={iconClassOf(icon)} title={title}><p>{body.split('\n').map(guideLine)}</p></DividerEntry>}
                </div>
              ))}
            </OptionsFixedSection>
          )}
      </div>
    </SidebarFrame>
  )
}

/** A line of an entry, the gesture it starts with (guideText.ts) in bold italics. */
function guideLine(line: string, index: number) {
  const gesture = /^\*\*\*([^*]+):\*\*\* (.*)$/.exec(line)
  return (
    <span key={index}>
      {index > 0 ? <br /> : null}
      {gesture ? <><strong><em>{gesture[1]}:</em></strong> {gesture[2]}</> : line}
    </span>
  )
}
