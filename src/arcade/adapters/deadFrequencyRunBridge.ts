/**
 * Terminal-result bridge between the DEAD FREQUENCY V3 controller and its host (pure, no React, no DOM).
 *
 * The controller reports a win the moment the fifth round is recovered, before the original victory finale
 * (silence, the full final line, disconnection, whisper, final tone, completion screen). It reports a loss on the
 * third combined error, before the original defeat finale. The host leaves the game when it receives a result, so
 * this bridge holds results until their presentation ends:
 *
 * - The first terminal result of a run is captured; later ones are ignored (exactly once per run).
 * - A victory is delivered once when the player leaves the completion screen ("Return to the arcade"), which the
 *   adapter reports as `presentationComplete()`.
 * - A defeat is delivered once when the defeat finale reaches its final screen (`presentationComplete()`), so the
 *   host's own failure screen and RETRY menu take over without a duplicated defeat screen.
 * - Escape or Back (`requestExit`) and unmount (`dispose`) deliver a pending result at once: an earned victory or
 *   a completed defeat is never lost, and never reported twice.
 * - Leaving an active run (no terminal result yet) delivers nothing, so no token is spent on a result and no
 *   result is fabricated.
 * - After `dispose` the bridge is inert.
 *
 * The bridge never touches progression, tokens, storage or game state. It only calls the two host callbacks.
 */

export type DeadFrequencyBridgeState =
  | 'idle'
  | 'won-pending'
  | 'won-delivered'
  | 'lost-pending'
  | 'lost-delivered'
  | 'disposed';

export interface DeadFrequencyRunBridgeOptions {
  /** Host victory callback. Receives the engine's own score (100 for a full run). */
  onWin: (score: number) => void;
  /** Host loss callback. */
  onLose: () => void;
}

export interface DeadFrequencyRunBridge {
  /** The controller reported a win with this score. Captured once. */
  engineWon(score: number): void;
  /** The controller reported a loss. Captured once. */
  engineLost(): void;
  /** The pending result's presentation ended (completion screen left, or defeat finale finished). Delivers once. */
  presentationComplete(): void;
  /**
   * Escape or Back. Delivers a pending result immediately and returns true: the host must then NOT also close the
   * game, because the result itself moves the application on. Returns false when there was nothing to deliver.
   */
  requestExit(): boolean;
  /** The game is unmounting. Delivers a pending result once (guarded). */
  dispose(): void;
  state(): DeadFrequencyBridgeState;
}

/** A score the host can accept: finite and not negative. Anything else is reported as 0, never invented. */
function usableScore(score: number): number {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 ? score : 0;
}

export function createDeadFrequencyRunBridge(options: DeadFrequencyRunBridgeOptions): DeadFrequencyRunBridge {
  let state: DeadFrequencyBridgeState = 'idle';
  let pendingScore = 0;

  /** Marks the result delivered BEFORE calling out, so a re-entrant call can never deliver twice. */
  function deliver(guarded: boolean): boolean {
    if (state === 'won-pending') {
      state = 'won-delivered';
      call(() => options.onWin(pendingScore), guarded, 'victory');
      return true;
    }
    if (state === 'lost-pending') {
      state = 'lost-delivered';
      call(() => options.onLose(), guarded, 'defeat');
      return true;
    }
    return false;
  }

  function call(fn: () => void, guarded: boolean, label: string): void {
    if (!guarded) {
      fn();
      return;
    }
    // Inside an unmount cleanup a throwing host callback must not break React's teardown.
    try {
      fn();
    } catch (error) {
      console.error(`DEAD FREQUENCY: the host ${label} callback failed during unmount.`, error);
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
    },
    presentationComplete() {
      deliver(false);
    },
    requestExit() {
      return deliver(false);
    },
    dispose() {
      if (state === 'disposed') return;
      deliver(true);
      state = 'disposed';
    },
    state: () => state,
  };
}
