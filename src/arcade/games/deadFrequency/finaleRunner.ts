/**
 * DF Lost Signal finale runner (task 3.19, pure).
 *
 * Walks a `FinaleTimeline` (victory or defeat) with controller time. It never reads a clock and
 * creates no timer: time enters only through `advance(dtMs)`. Each step is entered exactly once, in
 * order, and a step can never be skipped by a long frame.
 *
 * A voice step may be held (`hold(true)`) while its recording plays, so the line is always played
 * in full even when the recording is longer than the planned step length. `finishStep()` ends the
 * current step early (the recording ended before the planned length). The last step (the screen)
 * has no duration and stays until the player acts.
 */
import type { FinaleStep, FinaleTimeline } from './finaleTimeline';

export interface FinaleRunner {
  /** Enters the first step. Call once. */
  start(): void;
  /** Index of the current step. */
  readonly index: number;
  readonly step: FinaleStep;
  /** Timeline time in ms (never beyond the end of a held step). */
  readonly elapsedMs: number;
  /** True once the last step (the screen) is current. */
  readonly done: boolean;
  advance(dtMs: number): void;
  /** While true, time cannot leave the current step. Reset when a step is entered. */
  hold(value: boolean): void;
  /** Ends the current step now and enters the next one. No-op on the last step. */
  finishStep(): void;
  /** Re-enters the current step from its start (after a pause that cut its audio). */
  restartStep(): void;
}

function endOf(step: FinaleStep): number {
  return step.durationMs === null ? Number.POSITIVE_INFINITY : step.startMs + step.durationMs;
}

export function createFinaleRunner(
  timeline: FinaleTimeline,
  onEnter: (step: FinaleStep, index: number) => void,
): FinaleRunner {
  if (timeline.length === 0) throw new RangeError('A finale timeline needs at least one step.');
  const last = timeline.length - 1;
  let index = 0;
  let elapsed = 0;
  let held = false;
  let started = false;

  const enter = (next: number): void => {
    index = next;
    held = false;
    onEnter(timeline[index], index);
  };

  const runner: FinaleRunner = {
    start() {
      if (started) return;
      started = true;
      enter(0);
    },
    get index() {
      return index;
    },
    get step() {
      return timeline[index];
    },
    get elapsedMs() {
      return elapsed;
    },
    get done() {
      return index === last;
    },
    advance(dtMs) {
      if (!started || !(dtMs > 0) || !Number.isFinite(dtMs) || index === last) return;
      let t = elapsed + dtMs;
      while (index < last && t >= endOf(timeline[index])) {
        if (held) {
          t = endOf(timeline[index]);
          break;
        }
        elapsed = endOf(timeline[index]);
        enter(index + 1);
      }
      elapsed = t;
    },
    hold(value) {
      held = value;
    },
    finishStep() {
      if (!started || index === last) return;
      elapsed = endOf(timeline[index]);
      enter(index + 1);
    },
    restartStep() {
      if (!started) return;
      elapsed = timeline[index].startMs;
      enter(index);
    },
  };
  return runner;
}
