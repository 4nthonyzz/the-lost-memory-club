/**
 * Pure model of the Dead Frequency tuning knob. Presentation and input math
 * only; the resulting tuner value is sent to the engine by the view.
 * Angles are in radians in screen coordinates (y down), so a clockwise drag
 * is a positive delta.
 */

import { DF_PRESENTATION_CONFIG, type DfPresentationConfig } from './presentationConfig';

export const TUNER_MIN = 0;
export const TUNER_MAX = 100;

const TWO_PI = 2 * Math.PI;

/** Angle of the pointer around the knob center. */
export function angleOf(cx: number, cy: number, px: number, py: number): number {
  return Math.atan2(py - cy, px - cx);
}

/** Shortest signed rotation from angle `a` to angle `b`, in (-PI, PI]. */
export function wrapDelta(a: number, b: number): number {
  let d = b - a;
  d -= TWO_PI * Math.floor((d + Math.PI) / TWO_PI);
  if (d <= -Math.PI) d = Math.PI;
  return d;
}

/** Tuner delta for a pointer move from `prevAngle` to `nextAngle`. */
export function dragAngleToDelta(prevAngle: number, nextAngle: number, sensitivity: number): number {
  return wrapDelta(prevAngle, nextAngle) * sensitivity;
}

/** Applies a delta and clamps the result to the tuner range. */
export function applyKnobDelta(tuned: number, delta: number, min = TUNER_MIN, max = TUNER_MAX): number {
  const next = tuned + delta;
  if (!Number.isFinite(next)) return Math.min(max, Math.max(min, tuned));
  return Math.min(max, Math.max(min, next));
}

export interface KnobDrag {
  /** Pointer angle at the previous sample. */
  readonly lastAngle: number;
}

/** Pointer down: the first sample only sets the reference, so nothing jumps. */
export function beginKnobDrag(angle: number): KnobDrag {
  return { lastAngle: angle };
}

/** Pointer move: returns the new drag reference and the new tuner value. */
export function moveKnobDrag(
  drag: KnobDrag,
  angle: number,
  tuned: number,
  sensitivity: number = DF_PRESENTATION_CONFIG.knob.sensitivity,
): { drag: KnobDrag; tuned: number } {
  return {
    drag: { lastAngle: angle },
    tuned: applyKnobDelta(tuned, dragAngleToDelta(drag.lastAngle, angle, sensitivity)),
  };
}

/** Keyboard step: `direction` is +1 or -1; `coarse` is the Shift modifier. */
export function keyboardStep(
  tuned: number,
  direction: 1 | -1,
  coarse: boolean,
  cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG,
): number {
  const step = coarse ? cfg.knob.coarseStep : cfg.knob.fineStep;
  return applyKnobDelta(tuned, direction * step);
}

/** The slice of a keyboard event the focused knob reads. */
export interface KnobKeyEventLike {
  readonly code?: string;
  readonly key?: string;
  readonly shiftKey?: boolean;
}

/**
 * Tuner delta for one keydown on the focused knob, or null when the knob does not own the key.
 * Exactly one step per keydown. A/D and Left/Right use the coarse step with Shift; W/S and Up/Down
 * always use the fine step (Shift never enlarges them); PageUp/PageDown are always coarse.
 * The physical `code` wins over `key`, matching keyRouting.ts and the controller.
 */
export function knobKeyDelta(
  tuned: number,
  event: KnobKeyEventLike,
  cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG,
): number | null {
  const id = event.code && KNOB_KEY_IDS.has(event.code) ? event.code : (event.key ?? '');
  const shift = event.shiftKey === true;
  switch (id) {
    case 'ArrowRight':
    case 'KeyD':
      return keyboardStep(tuned, 1, shift, cfg) - tuned;
    case 'ArrowLeft':
    case 'KeyA':
      return keyboardStep(tuned, -1, shift, cfg) - tuned;
    case 'ArrowUp':
    case 'KeyW':
      return keyboardStep(tuned, 1, false, cfg) - tuned;
    case 'ArrowDown':
    case 'KeyS':
      return keyboardStep(tuned, -1, false, cfg) - tuned;
    case 'PageUp':
      return keyboardStep(tuned, 1, true, cfg) - tuned;
    case 'PageDown':
      return keyboardStep(tuned, -1, true, cfg) - tuned;
    default:
      return null;
  }
}

const KNOB_KEY_IDS: ReadonlySet<string> = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'PageUp', 'PageDown',
]);

/** Rendering rotation in radians for a tuner value (monotonic, no wrap). */
export function knobRotationFor(tuned: number, cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): number {
  const t = Math.min(TUNER_MAX, Math.max(TUNER_MIN, Number.isFinite(tuned) ? tuned : 0));
  return cfg.knob.minAngle + ((t - TUNER_MIN) / (TUNER_MAX - TUNER_MIN)) * cfg.knob.sweep;
}
