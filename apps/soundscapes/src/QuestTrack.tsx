import type { LevelTrack } from '@thockdown/adventure/levelTrack'

/**
 * THE GAME'S PROGRESS, in the page scrollbar's slot (PageScrollbar.tsx): the
 * same track and thumb, the track carrying one small icon per stop of the
 * level (adventure/levelTrack.ts), the road at the bottom and the boss at the
 * top, and the thumb lying under the stop the run stands on. A finger scrolls the page anywhere on it, so the bar is free to
 * show the level instead of the page. Before the run sets out no stop is its
 * own, and the thumb is not drawn.
 */
export function QuestTrack({ track }: { track: LevelTrack }) {
  return (
    <div className="mobile-scrollbar-slot">
      <div className="thockdown-scroll-rail mobile-scroll-rail">
        <div className="thockdown-scroll-track quest-track">
          {track.stops.map((stop, index) => (
            <div key={stop.key} className={`quest-track-stop${index === track.current || stop.passed ? '' : ' is-ahead'}`}>
              {index === track.current ? <div className="thockdown-scroll-thumb" /> : null}
              <span className={stop.icon} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
