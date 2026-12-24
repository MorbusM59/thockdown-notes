import { Component } from 'react'

interface BeforeCommitProps {
  /** `run` is called for a commit in which this value differs from the last one's. */
  on: unknown
  run: () => void
}

/**
 * Runs something in the moment before React changes the DOM, while the
 * document still is what it was: the last chance to read a scroll position or
 * a layout the change is about to replace.
 *
 * A component because React offers this moment to class components alone
 * (`getSnapshotBeforeUpdate`): a layout effect runs after the change, and an
 * event handler that asked for the change runs any number of frames before it.
 * Draws nothing, and does not run on mounting.
 */
export class BeforeCommit extends Component<BeforeCommitProps> {
  getSnapshotBeforeUpdate(previous: BeforeCommitProps): null {
    if (previous.on !== this.props.on) this.props.run()
    return null
  }

  // React asks for this method wherever the one above is declared.
  componentDidUpdate(): void {}

  render(): null {
    return null
  }
}
