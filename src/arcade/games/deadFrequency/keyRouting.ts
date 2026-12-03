/**
 * DF Lost Signal key routing between the focused tuning knob and the view container (task 3.19).
 *
 * The knob (`TuningKnob`) handles its own arrow and page keys through `onKeyDown`. The controller
 * listens on the view container, and a keydown bubbles from the knob to the container, so without a
 * rule every arrow press would tune twice. The rule: when the event target is the knob, the
 * container ignores these keys (the knob owns them); every other key, and these keys from any other
 * target, reach the controller. Pure, so it is unit tested without a DOM.
 */

/** Keys the knob handles when it has focus (see `TuningKnob.handleKeyDown`). */
export const KNOB_OWNED_KEYS: ReadonlySet<string> = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
  'PageUp',
  'PageDown',
]);

/** True when the container key target should pass the event to the controller. */
export function containerHandlesKey(targetIsKnob: boolean, code: string): boolean {
  return !(targetIsKnob && KNOB_OWNED_KEYS.has(code));
}
