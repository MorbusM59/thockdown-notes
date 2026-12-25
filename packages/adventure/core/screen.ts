// What the player is looking at: one question, its options, and what just
// happened.
//
// This is the ONLY thing the game hands to the ring. The ring is an input
// device -- it says how a choice is expressed (an icon and a few words) and
// how many will fit, and it says nothing whatsoever about the bookkeeping
// underneath. So a Screen carries no game concepts at all: no stats, no
// enemies, no levels. Those reach the bars as readouts the director
// assembles, not as anything a screen knows about.
//
// Where each part lands is fixed (see the design document):
//   - `narration` -> the chapter bar, below the editor, newest entry first.
//   - the stats readout -> the tab bar, above it.
//   - a choice's label -> the ring's centre, while that choice is focused.
//   - a choice's `detail` -> the tab bar, replacing the stats readout while
//     that choice is focused. This is how an item or trait shows what it
//     actually does, with numbers computed live rather than written down in
//     advance (see model/modifiers.ts).

interface ChoiceOption {
  name: string
  icon: string
  lines: string[]
}

/** Details for the currently selected choice. */
export interface ChoiceDetail {
  title: string
  /** One line per effect. Already rendered into words, already accurate. */
  lines: string[]
  /** What the choice brings more of and less of, as glyphs in narration markup, either side of its own icon. */
  balance?: { icon: string; up: string[]; down: string[] }
  /** Expanded details for hosts with room below the ring and a separate comparison panel. */
  split?: {
    lines: string[]
    more?: string[]
    comparison?: readonly [ChoiceOption, ChoiceOption]
    readouts: { key: string; icon: string; label: string; value: string }[]
  }
  /**
   * Lines for the TOOLTIP only: what explains a choice rather than what
   * decides it. The pill sits on a strip that holds about sixty characters at
   * the tightest layout a reader plays at (chapterBarWidth.ts), so a choice
   * with more to say than that puts the comparison on the pill and the rest
   * here, where hovering the pill reads all of it, pill lines first.
   */
  more?: string[]
}

export interface Choice {
  /**
   * Stable for as long as this choice means the same thing: it is the
   * ring's React key, so a choice that keeps its id keeps its DOM node, and
   * therefore its focus, when the set around it is rebuilt.
   */
  id: string
  /** A few words. Shown in the ring's centre while focused. */
  label: string
  /** A Font Awesome class string, e.g. `fa-solid fa-fire`. */
  icon: string
  detail?: ChoiceDetail
  /**
   * Whether this choice is a WAY BACK out of the screen it is on, rather
   * than a step through the game. The ring sounds it as a backspace instead
   * of an Enter (escapeMenu/menuSounds.ts).
   *
   * DECLARED by the stage, and the icon is exactly why it cannot be
   * inferred: every way back in this game happens to carry
   * `fa-solid fa-rotate-left`, and so does combat's "Withdraw" -- which is
   * fleeing a fight, an action with consequences and one of the decisions
   * the fight is FOR. A rule read off the glyph would call that a way back.
   */
  isBack?: boolean
}

export interface Screen {
  stageId: string
  /** Changes when this is a new question, so the ring resets its dial. */
  screenKey: string
  /**
   * What the bar is showing, NEWEST FIRST -- one pill per entry.
   *
   * Usually one: the result of the last choice and the frame for this one.
   * A stage with a sequence to show (a combat round, action by action) hands
   * back the whole of it, and the entries older than the newest are the ones
   * that scroll rightward under the bar's fade. See core/stage.ts on why the
   * accumulation is the STAGE's and not the director's.
   */
  narration: readonly string[]
  choices: Choice[]
}

/**
 * The ring stays readable only up to a point, and a stage that offers more
 * than this is a content problem rather than a layout one.
 *
 * It was NINE, leaving room for the three the director added to every
 * screen. The director adds none now, so the whole budget is the stage's --
 * the same twelve, spent entirely on the question being asked instead of
 * three cells' worth of standing furniture.
 *
 * PROVISIONAL, and now known to be TOO HIGH: the ring holds ten cells, not
 * twelve. Twelve sit 37.3px apart at their tightest, against a 44px button,
 * once the reader's rounding and spacing sliders are at maximum -- see
 * `escapeHoldRingCapacity.test.ts`, which computes it from the real layout,
 * and open question 8 in docs/adventure-platform.md. Which way to close the
 * gap is a design decision and has not been taken, so this number is left
 * standing rather than quietly reduced.
 */
export const MAX_STAGE_CHOICES = 12
