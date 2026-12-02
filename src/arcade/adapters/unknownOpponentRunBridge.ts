/**
 * Terminal-result bridge between the UNKNOWN OPPONENT engine and its host (pure, no React, no DOM).
 *
 * The engine reports a win as soon as the opponent's health reaches zero, before the victory finale. The host
 * leaves the game when it receives a victory, so this bridge sits in between and enforces the host contract:
 *
 * - The first terminal result of a run is captured; later ones are ignored (exactly once per run).
 * - A victory is held until the finale has completed or was skipped (`finaleComplete`), then delivered once.
 * - If the player leaves while a victory is pending (`requestExit`), or the game unmounts with one pending
 *   (`dispose`), the victory is delivered right then. An earned victory is never lost and never reported twice.
 * - A defeat keeps the original defeat presentation on screen for a short hold, then reports the loss once.
 *   A defeat that already happened is NOT discarded: leaving or unmounting during the hold delivers it right then.
 * - Leaving an active run (no terminal result yet) delivers nothing. No result is ever fabricated.
 * - After `dispose` the bridge is inert: no timer is left running and no callback can fire.
 *
 * The bridge never touches progression, tokens, storage or game state. It only calls the two host callbacks.
 * Timers are injected so tests can drive it deterministically.
 */

/** How long the defeat presentation stays up before the host is told about the loss. */
export const UO_DEFEAT_HOLD_MS = 2200;

export type UnknownOpponentBridgeState =
  | 'idle'
  | 'won-pending'
  | 'won-delivered'
  | 'lost-pending'
  | 'lost-delivered'
  | 'disposed';

export interface UnknownOpponentBridgeTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface UnknownOpponentRunBridgeOptions {
  /** Host victory callback. Receives the engine's own score. */
  onWin: (score: number) => void;
  /** Host loss callback. */
  onLose: () => void;
  /** Defeat presentation hold in milliseconds. Default `UO_DEFEAT_HOLD_MS`. */
  defeatHoldMs?: number;
  /** Timer functions. Default: the global `setTimeout` and `clearTimeout`. */
  timers?: UnknownOpponentBridgeTimers;
}

export interface UnknownOpponentRunBridge {
  /** The engine reported a win with this score. Captured once; delivery waits for `finaleComplete`. */
  engineWon(score: number): void;
  /** The engine reported a loss. Captured once; delivery follows the defeat hold. */
  engineLost(): void;
  /** The win finale completed or was skipped. Delivers a pending victory once. */
  finaleComplete(): void;
  /**
   * Escape or Back. Delivers a pending victory or a pending (already completed) defeat immediately and returns
   * true: the host must then NOT also close the game, because the result itself moves the application on.
   * Returns false when there was nothing to deliver.
   */
  requestExit(): boolean;
  /** The game is unmounting. Delivers a pending result once (guarded), clears the timer. */
  dispose(): void;
  state(): UnknownOpponentBridgeState;
}

function defaultTimers(): UnknownOpponentBridgeTimers {
  return {
    set: (callback, ms) => globalThis.setTimeout(callback, ms),
    clear: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}

/** A score the host can accept: finite and not negative. Anything else is reported as 0, never invented. */
function usableScore(score: number): number {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 ? score : 0;
}

export function createUnknownOpponentRunBridge(options: UnknownOpponentRunBridgeOptions): UnknownOpponentRunBridge {
  const timers = options.timers ?? defaultTimers();
  const holdMs =
    typeof options.defeatHoldMs === 'number' && Number.isFinite(options.defeatHoldMs) && options.defeatHoldMs >= 0
      ? options.defeatHoldMs
      : UO_DEFEAT_HOLD_MS;

  let state: UnknownOpponentBridgeState = 'idle';
  let pendingScore = 0;
  let holdHandle: unknown = null;

  function clearHold(): void {
    if (holdHandle !== null) {
      timers.clear(holdHandle);
      holdHandle = null;
    }
  }

  /** Marks the result delivered BEFORE calling out, so a re-entrant call can never deliver twice. */
  function deliverWin(guarded: boolean): void {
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
      console.error('UNKNOWN OPPONENT: the host victory callback failed during unmount.', error);
    }
  }

  function deliverLoss(guarded: boolean): void {
    if (state !== 'lost-pending') return;
    clearHold();
    state = 'lost-delivered';
    if (!guarded) {
      options.onLose();
      return;
    }
    try {
      options.onLose();
    } catch (error) {
      console.error('UNKNOWN OPPONENT: the host defeat callback failed during unmount.', error);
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
        deliverLoss(false);
      }, holdMs);
    },
    finaleComplete() {
      deliverWin(false);
    },
    requestExit() {
      if (state === 'won-pending') {
        deliverWin(false);
        return true;
      }
      if (state === 'lost-pending') {
        deliverLoss(false);
        return true;
      }
      return false;
    },
    dispose() {
      if (state === 'disposed') return;
      if (state === 'won-pending') deliverWin(true);
      if (state === 'lost-pending') deliverLoss(true);
      clearHold();
      state = 'disposed';
    },
    state: () => state,
  };
}
