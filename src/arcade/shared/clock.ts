/**
 * Injected clock and fixed-timestep stepper.
 * Pure and deterministic: nothing here touches window, document, or timers at import time.
 */

/** Source of monotonic time in milliseconds. */
export interface Clock {
  now(): number;
}

/** Clock for deterministic tests. Time only changes through advance/set. */
export interface FakeClock extends Clock {
  advance(ms: number): void;
  set(ms: number): void;
}

/** Wraps performance.now. Resolved lazily at call time, never at import time. */
export function createRealClock(): Clock {
  return {
    now: () => performance.now(),
  };
}

/** Creates a deterministic clock. Non-finite start or advance values are ignored. */
export function createFakeClock(startMs = 0): FakeClock {
  let current = Number.isFinite(startMs) ? startMs : 0;
  return {
    now: () => current,
    advance(ms: number) {
      if (Number.isFinite(ms) && ms > 0) {
        current += ms;
      }
    },
    set(ms: number) {
      if (Number.isFinite(ms)) {
        current = ms;
      }
    },
  };
}

export interface FixedStepperOptions {
  /** Duration of one fixed tick in milliseconds. Must be finite and greater than 0. */
  stepMs: number;
  /** Maximum ticks returned for one advance call. Integer of at least 1. */
  maxStepsPerFrame: number;
}

export interface FixedStepper {
  /**
   * Adds elapsed milliseconds and returns how many fixed ticks to run now (0..maxStepsPerFrame).
   * The remainder below one step is carried over. If more than maxStepsPerFrame ticks were
   * owed, the extra whole ticks are discarded (the remainder below one step is still kept).
   * Negative, zero, NaN, and infinite deltas add no time.
   */
  advance(deltaMs: number): number;
  /** Changes the tick duration. Invalid values are ignored. Accumulated time is kept. */
  setStepMs(stepMs: number): void;
  getStepMs(): number;
  /** Time currently carried over. Below one step unless stepMs was lowered since the last advance. */
  getRemainderMs(): number;
  /** Drops carried time (for example on restart or resume). */
  reset(): void;
}

function validStep(stepMs: number): boolean {
  return Number.isFinite(stepMs) && stepMs > 0;
}

export function createFixedStepper(options: FixedStepperOptions): FixedStepper {
  if (!validStep(options.stepMs)) {
    throw new RangeError('stepMs must be a finite number greater than 0');
  }
  if (!Number.isInteger(options.maxStepsPerFrame) || options.maxStepsPerFrame < 1) {
    throw new RangeError('maxStepsPerFrame must be an integer of at least 1');
  }

  let stepMs = options.stepMs;
  const maxSteps = options.maxStepsPerFrame;
  let accumulator = 0;

  return {
    advance(deltaMs: number): number {
      if (Number.isFinite(deltaMs) && deltaMs > 0) {
        accumulator += deltaMs;
      }
      const owed = Math.floor(accumulator / stepMs);
      const steps = Math.min(owed, maxSteps);
      if (owed > maxSteps) {
        // Clamp: discard the excess whole steps, keep only the sub-step remainder.
        accumulator = accumulator - owed * stepMs;
      } else {
        accumulator -= steps * stepMs;
      }
      if (accumulator < 0) {
        accumulator = 0;
      }
      return steps;
    },
    setStepMs(next: number) {
      if (validStep(next)) {
        stepMs = next;
      }
    },
    getStepMs: () => stepMs,
    getRemainderMs() {
      return accumulator;
    },
    reset() {
      accumulator = 0;
    },
  };
}
