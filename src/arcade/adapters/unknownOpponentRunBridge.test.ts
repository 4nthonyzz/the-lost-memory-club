import { describe, expect, it, vi } from 'vitest';
import {
  UO_DEFEAT_HOLD_MS,
  createUnknownOpponentRunBridge,
  type UnknownOpponentBridgeTimers,
} from './unknownOpponentRunBridge';

/** Manual timers: `run()` fires every pending callback once. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 1;
  const timers: UnknownOpponentBridgeTimers = {
    set: (callback) => {
      const id = next;
      next += 1;
      pending.set(id, callback);
      return id;
    },
    clear: (handle) => {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    pending: () => pending.size,
    run: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
  };
}

function setup() {
  const onWin = vi.fn();
  const onLose = vi.fn();
  const t = manualTimers();
  const bridge = createUnknownOpponentRunBridge({ onWin, onLose, timers: t.timers });
  return { onWin, onLose, t, bridge };
}

describe('createUnknownOpponentRunBridge: victory', () => {
  it('holds the engine win until the finale completes, then delivers it once with the engine score', () => {
    const { onWin, onLose, bridge } = setup();
    bridge.engineWon(100);
    expect(onWin).not.toHaveBeenCalled();
    expect(bridge.state()).toBe('won-pending');
    bridge.finaleComplete();
    bridge.finaleComplete();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    expect(onLose).not.toHaveBeenCalled();
  });

  it('skipping the finale (Escape or Back) keeps the earned result and tells the host it took over', () => {
    const { onWin, bridge } = setup();
    bridge.engineWon(100);
    expect(bridge.requestExit()).toBe(true);
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(bridge.requestExit()).toBe(false);
    bridge.finaleComplete();
    bridge.dispose();
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('unmounting during the finale delivers the victory once (guarded against a throwing host)', () => {
    const onWin = vi.fn(() => {
      throw new Error('host failed');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bridge = createUnknownOpponentRunBridge({ onWin, onLose: vi.fn(), timers: manualTimers().timers });
    bridge.engineWon(100);
    expect(() => bridge.dispose()).not.toThrow();
    expect(onWin).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it('never invents a score and never reports a win without an engine win', () => {
    const { onWin, bridge } = setup();
    bridge.finaleComplete();
    expect(onWin).not.toHaveBeenCalled();
    bridge.engineWon(Number.NaN);
    bridge.finaleComplete();
    expect(onWin).toHaveBeenCalledWith(0);
  });
});

describe('createUnknownOpponentRunBridge: defeat', () => {
  it('shows the defeat presentation first, then reports the loss once', () => {
    const { onWin, onLose, t, bridge } = setup();
    bridge.engineLost();
    expect(onLose).not.toHaveBeenCalled();
    expect(t.pending()).toBe(1);
    t.run();
    expect(onLose).toHaveBeenCalledTimes(1);
    bridge.engineLost();
    bridge.engineWon(100);
    bridge.finaleComplete();
    t.run();
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
  });

  it('never discards a completed defeat: leaving during the hold delivers it at once and clears the timer', () => {
    const { onLose, t, bridge } = setup();
    bridge.engineLost();
    expect(bridge.requestExit()).toBe(true);
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(t.pending()).toBe(0);
    t.run();
    bridge.dispose();
    expect(onLose).toHaveBeenCalledTimes(1);
  });

  it('unmounting during the hold delivers the defeat once and leaves no timer', () => {
    const { onLose, t, bridge } = setup();
    bridge.engineLost();
    bridge.dispose();
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(t.pending()).toBe(0);
  });

  it('uses the default hold', () => {
    expect(UO_DEFEAT_HOLD_MS).toBeGreaterThan(0);
  });
});

describe('createUnknownOpponentRunBridge: active session and disposal', () => {
  it('leaving an active run fabricates nothing', () => {
    const { onWin, onLose, bridge } = setup();
    expect(bridge.requestExit()).toBe(false);
    bridge.dispose();
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
  });

  it('is inert after dispose', () => {
    const { onWin, onLose, t, bridge } = setup();
    bridge.dispose();
    bridge.engineWon(100);
    bridge.finaleComplete();
    bridge.engineLost();
    t.run();
    expect(bridge.requestExit()).toBe(false);
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
    expect(bridge.state()).toBe('disposed');
  });

  it('captures only the first terminal result of a run', () => {
    const { onWin, onLose, t, bridge } = setup();
    bridge.engineWon(100);
    bridge.engineLost();
    t.run();
    bridge.finaleComplete();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onLose).not.toHaveBeenCalled();
  });
});
