import { describe, expect, it, vi } from 'vitest';
import { SNAKE_DEFEAT_HOLD_MS, createSnakeRunBridge, type SnakeBridgeTimers, type SnakeRunBridge } from './snakeRunBridge';

/** A deterministic timer set: nothing runs until `advance` is called. */
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; run: () => void }>();
  const timers: SnakeBridgeTimers = {
    set(run, ms) {
      const id = nextId;
      nextId += 1;
      pending.set(id, { at: now + ms, run });
      return id;
    },
    clear(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    advance(ms: number): void {
      now += ms;
      for (const [id, timer] of [...pending]) {
        if (timer.at <= now) {
          pending.delete(id);
          timer.run();
        }
      }
    },
    pendingCount: (): number => pending.size,
  };
}

function make(overrides: { onWin?: (score: number) => void; onLose?: () => void; defeatHoldMs?: number } = {}) {
  const fake = fakeTimers();
  const onWin = vi.fn(overrides.onWin);
  const onLose = vi.fn(overrides.onLose);
  const bridge = createSnakeRunBridge({
    onWin,
    onLose,
    timers: fake.timers,
    ...(overrides.defeatHoldMs !== undefined ? { defeatHoldMs: overrides.defeatHoldMs } : {}),
  });
  return { bridge, onWin, onLose, fake };
}

describe('victory: genuine result, reported once, after the finale', () => {
  it('holds the victory until the finale completes, then delivers it once with the engine score', () => {
    const { bridge, onWin, onLose } = make();
    bridge.engineWon(100);
    expect(onWin).not.toHaveBeenCalled();
    expect(bridge.state()).toBe('won-pending');
    bridge.finaleComplete();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    expect(bridge.state()).toBe('won-delivered');
    bridge.finaleComplete();
    bridge.requestExit();
    bridge.dispose();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onLose).not.toHaveBeenCalled();
  });

  it('never reports a victory the engine did not report', () => {
    const { bridge, onWin } = make();
    bridge.finaleComplete();
    bridge.finaleComplete();
    expect(bridge.requestExit()).toBe(false);
    bridge.dispose();
    expect(onWin).not.toHaveBeenCalled();
  });

  it('passes a finite non-negative score through unchanged and never invents one', () => {
    for (const [given, expected] of [[100, 100], [0, 0], [37.5, 37.5], [-1, 0], [Number.NaN, 0], [Number.POSITIVE_INFINITY, 0]] as const) {
      const { bridge, onWin } = make();
      bridge.engineWon(given);
      bridge.finaleComplete();
      expect(onWin).toHaveBeenCalledWith(expected);
    }
  });

  it('keeps the first terminal result: a later loss or a second win is ignored', () => {
    const won = make();
    won.bridge.engineWon(100);
    won.bridge.engineLost();
    won.bridge.engineWon(50);
    won.bridge.finaleComplete();
    won.fake.advance(SNAKE_DEFEAT_HOLD_MS * 2);
    expect(won.onWin).toHaveBeenCalledTimes(1);
    expect(won.onWin).toHaveBeenCalledWith(100);
    expect(won.onLose).not.toHaveBeenCalled();
    expect(won.fake.pendingCount()).toBe(0);

    const lost = make();
    lost.bridge.engineLost();
    lost.bridge.engineWon(100);
    lost.bridge.finaleComplete();
    lost.fake.advance(SNAKE_DEFEAT_HOLD_MS);
    expect(lost.onWin).not.toHaveBeenCalled();
    expect(lost.onLose).toHaveBeenCalledTimes(1);
  });
});

describe('victory: leaving while the finale is still playing never loses it and never doubles it', () => {
  it('Escape or Back delivers the pending victory once and tells the host not to close', () => {
    const { bridge, onWin } = make();
    bridge.engineWon(100);
    expect(bridge.requestExit()).toBe(true);
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    expect(bridge.requestExit()).toBe(false);
    bridge.finaleComplete();
    bridge.dispose();
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('Escape with no pending victory delivers nothing and lets the host close', () => {
    const { bridge, onWin, onLose } = make();
    expect(bridge.requestExit()).toBe(false);
    expect(bridge.state()).toBe('idle');
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
  });

  it('unmounting with a pending victory delivers it once, synchronously, and then the bridge is inert', () => {
    const { bridge, onWin } = make();
    bridge.engineWon(100);
    bridge.dispose();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(bridge.state()).toBe('disposed');
    bridge.dispose();
    bridge.finaleComplete();
    bridge.engineWon(100);
    expect(bridge.requestExit()).toBe(false);
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('unmounting after the victory was delivered does not deliver it again', () => {
    const { bridge, onWin } = make();
    bridge.engineWon(100);
    bridge.finaleComplete();
    bridge.dispose();
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('a host callback that re-enters the bridge cannot cause a second delivery', () => {
    let bridge!: SnakeRunBridge;
    const onWin = vi.fn(() => {
      bridge.finaleComplete();
      bridge.requestExit();
      bridge.dispose();
    });
    bridge = createSnakeRunBridge({ onWin, onLose: vi.fn(), timers: fakeTimers().timers });
    bridge.engineWon(100);
    bridge.finaleComplete();
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('a throwing host callback during unmount is contained and the victory is not retried', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { bridge, onWin } = make({
      onWin: () => {
        throw new Error('host failed');
      },
    });
    bridge.engineWon(100);
    expect(() => bridge.dispose()).not.toThrow();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe('defeat: custom presentation first, then one report', () => {
  it('reports the loss once, only after the defeat hold', () => {
    const { bridge, onWin, onLose, fake } = make();
    bridge.engineLost();
    expect(bridge.state()).toBe('lost-pending');
    expect(onLose).not.toHaveBeenCalled();
    fake.advance(SNAKE_DEFEAT_HOLD_MS - 1);
    expect(onLose).not.toHaveBeenCalled();
    fake.advance(1);
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(bridge.state()).toBe('lost-delivered');
    fake.advance(SNAKE_DEFEAT_HOLD_MS * 3);
    bridge.engineLost();
    bridge.dispose();
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onWin).not.toHaveBeenCalled();
    expect(fake.pendingCount()).toBe(0);
  });

  it('honours a custom hold, including zero', () => {
    const { bridge, onLose, fake } = make({ defeatHoldMs: 0 });
    bridge.engineLost();
    fake.advance(0);
    expect(onLose).toHaveBeenCalledTimes(1);
  });

  it('leaving during the hold drops the loss and leaves no timer behind', () => {
    const { bridge, onLose, fake } = make();
    bridge.engineLost();
    expect(bridge.requestExit()).toBe(false);
    expect(fake.pendingCount()).toBe(0);
    fake.advance(SNAKE_DEFEAT_HOLD_MS * 2);
    expect(onLose).not.toHaveBeenCalled();
    expect(bridge.state()).toBe('lost-dropped');
  });

  it('unmounting during the hold drops the loss, clears the timer and delivers nothing later', () => {
    const { bridge, onWin, onLose, fake } = make();
    bridge.engineLost();
    expect(fake.pendingCount()).toBe(1);
    bridge.dispose();
    expect(fake.pendingCount()).toBe(0);
    fake.advance(SNAKE_DEFEAT_HOLD_MS * 2);
    expect(onLose).not.toHaveBeenCalled();
    expect(onWin).not.toHaveBeenCalled();
  });
});

describe('invariants over random operation sequences', () => {
  it('delivers at most one win and one loss, never both, and leaves no timer after dispose', () => {
    let seed = 12345;
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let run = 0; run < 300; run += 1) {
      const { bridge, onWin, onLose, fake } = make();
      const operations = 4 + Math.floor(random() * 8);
      for (let i = 0; i < operations; i += 1) {
        const pick = Math.floor(random() * 6);
        if (pick === 0) bridge.engineWon(100);
        else if (pick === 1) bridge.engineLost();
        else if (pick === 2) bridge.finaleComplete();
        else if (pick === 3) bridge.requestExit();
        else if (pick === 4) fake.advance(Math.floor(random() * 1200));
        else bridge.dispose();
        expect(onWin.mock.calls.length).toBeLessThanOrEqual(1);
        expect(onLose.mock.calls.length).toBeLessThanOrEqual(1);
        expect(onWin.mock.calls.length + onLose.mock.calls.length).toBeLessThanOrEqual(1);
      }
      bridge.dispose();
      expect(fake.pendingCount()).toBe(0);
      fake.advance(10_000);
      expect(onWin.mock.calls.length + onLose.mock.calls.length).toBeLessThanOrEqual(1);
    }
  });
});
