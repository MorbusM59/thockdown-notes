import { parseNarration } from './narrationMarkup'

/**
 * One line of narration markup, drawn: its icons as glyphs, its bold and
 * italic runs as such. ONE inline box around ordinary inline runs, because
 * its hosts are flex containers, where a run of its own would be a flex item
 * and lose the spaces at its edges.
 */
export function NarrationSpans({ line, hidden }: { line: string; hidden?: boolean }) {
  return (
    <span className="escape-menu-narration-text" aria-hidden={hidden || undefined}>
      {parseNarration(line).map((span, index) => (span.kind === 'icon' ? (
        <span key={`${index}:${span.icon}`} className={`${span.icon} escape-menu-narration-icon`} aria-hidden="true" />
      ) : (
        <span
          key={`${index}:${span.text}`}
          className={`${span.bold ? 'escape-menu-narration-strong' : ''}${span.italic ? ' escape-menu-narration-em' : ''}`.trim() || undefined}
        >
          {span.text}
        </span>
      )))}
    </span>
  )
}
