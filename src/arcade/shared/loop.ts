/**
 * Frame loop driver. requestAnimationFrame, cancelAnimationFrame, and the clock are injected.
 * Globals are only looked up inside createLoopDriver, never at import time.
 */
import { createRealClock, type Clock } from './clock';

export interface LoopFrame {
  /** Clock time of this frame in milliseconds. */
  nowMs: number;
  /** Elapsed milliseconds since the previous frame (or since start). Never negative. */
  deltaMs: number;
}

export interface LoopDriverOptions {
  /** Called once per animation frame while running. */
  onFrame: (frame: LoopFrame) => void;
  clock?: Clock;
  requestFrame?: (callback: (timestamp: number) => void) => number;
  cancelFrame?: (handle: number) => void;
}

export interface LoopDriver {
  /** Starts the loop. Calling it while running does nothing (no duplicate pending frame). */
  start(): void;
  /** Cancels the pending frame request. Later frame callbacks do nothing. Safe to call twice. */
  stop(): void;
  isRunning(): boolean;
}

export function createLoopDriver(options: LoopDriverOptions): LoopDriver {
  const clock = options.clock ?? createRealClock();
  const g = globalThis as {
    requestAnimationFrame?: (cb: (t: number) => void) => number;
    cancelAnimationFrame?: (h: number) => void;
  };
  const request = options.requestFrame ?? g.requestAnimationFrame?.bind(globalThis);
  const cancel = options.cancelFrame ?? g.cancelAnimationFrame?.bind(globalThis);
  if (!request || !cancel) {
    throw new Error('requestFrame and cancelFrame are required when the globals are unavailable');
  }

  let running = false;
  let pending: number | null = null;
  let lastMs = 0;
  // Incremented on every start/stop so a stale callback can never act.
  let generation = 0;

  function schedule(): void {
    const gen = generation;
    pending = request!(() => {
      if (!running || gen !== generation) {
        return;
      }
      pending = null;
      const nowMs = clock.now();
      const deltaMs = Number.isFinite(nowMs - lastMs) ? Math.max(0, nowMs - lastMs) : 0;
      lastMs = nowMs;
      options.onFrame({ nowMs, deltaMs });
      // onFrame may have called stop (or stop then start); only continue this chain if still current.
      if (running && gen === generation && pending === null) {
        schedule();
      }
    });
  }

  return {
    start() {
      if (running) {
        return;
      }
      running = true;
      generation += 1;
      lastMs = clock.now();
      schedule();
    },
    stop() {
      if (!running) {
        return;
      }
      running = false;
      generation += 1;
      if (pending !== null) {
        cancel!(pending);
        pending = null;
      }
    },
    isRunning: () => running,
  };
}
