// A control that holds a stepped value lets something other than its own
// input move it: the phone's info dock steps the control the reader last
// touched with its own minus and plus buttons. The control registers a
// STEPPER on its root element, so a host that has found the element (by the
// press that landed in it) can step it without knowing which component drew
// it, and the control's own rules (clamping, snapping, its commit path) stay
// the only way its value changes.

export interface ControlStepper {
  /** The value as the control currently shows it, and its range and step. */
  read: () => { value: number; min: number; max: number; step: number }
  /** Asks the control to show `value`, through the control's own commit. */
  commit: (value: number) => void
}

const steppers = new WeakMap<Element, ControlStepper>()

/** Registers `stepper` for `element`; the returned function removes it. */
export function registerControlStepper(element: Element, stepper: ControlStepper): () => void {
  steppers.set(element, stepper)
  return () => {
    if (steppers.get(element) === stepper) steppers.delete(element)
  }
}

/** The stepper registered for `element`, if it is a stepped control that is not disabled. */
export function controlStepperOf(element: Element | null): ControlStepper | undefined {
  return element ? steppers.get(element) : undefined
}
