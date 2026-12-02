/**
 * Terminal-result bridge between the custom SNAKE.EXE engine and its host (pure, no React, no DOM).
 *
 * The custom controller reports a win BEFORE its finale starts, and the host application leaves the game
 * as soon as it receives the victory. This bridge sits in between and enforces the host contract:
 *
 * - The engine's terminal result is captured exactly once per run (the first one wins; later results are ignored).
 * - A victory is held until the finale has completed or was skipped (`finaleComplete`), then delivered once.
 * - If the player leaves while a victory is pending (`requestExit`), or the game unmounts with one pending
 *   (`dispose`), the victory is delivered right then, once. A genuinely won run is never silently lost and
 *   never reported twice. Delivery during `dispose` is synchronous inside the cleanup, never later.
 * - A defeat keeps the custom "SIGNAL LOST" presentation on screen for a short hold, then reports the loss once.
 *   Leaving or unmounting during the hold drops the loss: nothing was spent, and the run was simply abandoned.
 * - After `dispose` the bridge is inert: no timer is left running and no callback can fire.
 *
 * The bridge never touches progression, tokens, storage or the game state. It only calls the two host
 * callbacks it was given. Timers are injected so tests can drive it deterministically.
 */

/** How long the custom defeat overlay stays up before the host is told about the loss. */
export const SNAKE_DEFEAT_HOLD_MS = 1500;

export type SnakeBridgeState =
  | 'idle'
  | 'won-pending'
  | 'won-delivered'
  | 'lost-pending'
  | 'lost-delivered'
  | 'lost-dropped'
  | 'disposed';

export interface SnakeBridgeTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface SnakeRunBridgeOptions {
  /** Host victory callback. Receives the engine's own score. */
  onWin: (score: number) => void;
  /** Host loss callback. */
  onLose: () => void;
  /** Defeat presentation hold in milliseconds. Default `SNAKE_DEFEAT_HOLD_MS`. */
  defeatHoldMs?: number;
  /** Timer functions. Default: the global `setTimeout` and `clearTimeout`. */
  timers?: SnakeBridgeTimers;
}

export interface SnakeRunBridge {
  /** The engine reported a win with this score. Captured once; delivery waits for `finaleComplete`. */
  engineWon(score: number): void;
  /** The engine reported a loss. Captured once; delivery follows the defeat hold. */
  engineLost(): void;
  /** The win finale completed or was skipped. Delivers a pending victory once. */
  finaleComplete(): void;
  /**
   * Escape or Back. Delivers a pending victory immediately and returns true: the host must then NOT also
   * close the game, because the victory itself moves the application on. Drops a pending loss. Returns
   * false when there was no pending victory.
   */
  requestExit(): boolean;
  /** The game is unmounting. Delivers a pending victory once, drops a pending loss, clears the timer. */
  dispose(): void;
  state(): SnakeBridgeState;
}

function defaultTimers(): SnakeBridgeTimers {
  return {
    set: (callback, ms) => globalThis.setTimeout(callback, ms),
    clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}

/** A score the host can accept: finite and not negative. Anything else is reported as 0, never invented. */
function usableScore(score: number): number {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 ? score : 0;
}

export function createSnakeRunBridge(options: SnakeRunBridgeOptions): SnakeRunBridge {
  const timers = options.timers ?? defaultTimers();
  const holdMs =
    typeof options.defeatHoldMs === 'number' && Number.isFinite(options.defeatHoldMs) && options.defeatHoldMs >= 0
      ? options.defeatHoldMs
      : SNAKE_DEFEAT_HOLD_MS;

  let state: SnakeBridgeState = 'idle';
  let pendingScore = 0;
  let holdHandle: unknown = null;

  function clearHold(): void {
    if (holdHandle !== null) {
      timers.clear(holdHandle);
      holdHandle = null;
    }
  }

  /** Marks the victory delivered BEFORE calling out, so a re-entrant call can never deliver twice. */
  function deliverWin(guarded: boolean = false): void {
    if (state !== 'won-pending') return;
    state = 'won-delivered';
    if (!guarded) {
      options.onWin(pendingScore);
      return;
    }
    // Inside an unmount cleanup a throwing host callback must not break React's teardown.
    try {
      options.onWin(pendingScore);
    } catch (error) {
      console.error('SNAKE.EXE: the host victory callback failed during unmount.', error);
    }
  }

  return {
    engineWon(score) {
      if (state !== 'idle') return;
      pendingScore = usableScore(score);
      state = 'won-pending';
    },
    engineLost() {
      if (state !== 'idle') return;
      state = 'lost-pending';
      holdHandle = timers.set(() => {
        holdHandle = null;
        if (state !== 'lost-pending') return;
        state = 'lost-delivered';
        options.onLose();
      }, holdMs);
    },
    finaleComplete() {
      deliverWin();
    },
    requestExit() {
      if (state === 'won-pending') {
        deliverWin();
        return true;
      }
      if (state === 'lost-pending') {
        clearHold();
        state = 'lost-dropped';
      }
      return false;
    },
    dispose() {
      if (state === 'disposed') return;
      if (state === 'won-pending') deliverWin(true);
      if (state === 'lost-pending') {
        clearHold();
        state = 'lost-dropped';
      }
      clearHold();
      state = 'disposed';
    },
    state: () => state,
  };
}
