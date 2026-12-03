import { describe, expect, it, vi } from 'vitest';
import { createDeadFrequencyRunBridge } from './deadFrequencyRunBridge';

function rig() {
  const onWin = vi.fn();
  const onLose = vi.fn();
  const bridge = createDeadFrequencyRunBridge({ onWin, onLose });
  return { bridge, onWin, onLose };
}

describe('DEAD FREQUENCY run bridge: exactly-once terminal results', () => {
  it('holds a victory through the finale and delivers it once when the completion screen is left', () => {
    const { bridge, onWin, onLose } = rig();
    bridge.engineWon(100);
    expect(onWin).not.toHaveBeenCalled();
    expect(bridge.state()).toBe('won-pending');
    bridge.presentationComplete();
    bridge.presentationComplete();
    expect(bridge.requestExit()).toBe(false);
    bridge.dispose();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(onWin).toHaveBeenCalledWith(100);
    expect(onLose).not.toHaveBeenCalled();
  });

  it('keeps an earned victory when the player skips the finale with Escape or Back', () => {
    const { bridge, onWin } = rig();
    bridge.engineWon(100);
    expect(bridge.requestExit()).toBe(true);
    expect(bridge.requestExit()).toBe(false);
    bridge.presentationComplete();
    expect(onWin).toHaveBeenCalledTimes(1);
  });

  it('delivers a pending victory on unmount (guarded) and never twice', () => {
    const { bridge, onWin } = rig();
    bridge.engineWon(100);
    bridge.dispose();
    bridge.dispose();
    bridge.presentationComplete();
    expect(onWin).toHaveBeenCalledTimes(1);
    expect(bridge.state()).toBe('disposed');
  });

  it('delivers a defeat once after the defeat finale, and registers a completed defeat when the player leaves', () => {
    const first = rig();
    first.bridge.engineLost();
    expect(first.onLose).not.toHaveBeenCalled();
    first.bridge.presentationComplete();
    first.bridge.presentationComplete();
    expect(first.onLose).toHaveBeenCalledTimes(1);

    const second = rig();
    second.bridge.engineLost();
    expect(second.bridge.requestExit()).toBe(true);
    second.bridge.dispose();
    expect(second.onLose).toHaveBeenCalledTimes(1);
    expect(second.onWin).not.toHaveBeenCalled();
  });

  it('only the first terminal result counts', () => {
    const { bridge, onWin, onLose } = rig();
    bridge.engineWon(100);
    bridge.engineLost();
    bridge.engineWon(5);
    bridge.presentationComplete();
    expect(onWin).toHaveBeenCalledWith(100);
    expect(onLose).not.toHaveBeenCalled();
  });

  it('leaving an active session delivers nothing (no result, so no token decision)', () => {
    const { bridge, onWin, onLose } = rig();
    expect(bridge.requestExit()).toBe(false);
    bridge.presentationComplete();
    bridge.dispose();
    expect(onWin).not.toHaveBeenCalled();
    expect(onLose).not.toHaveBeenCalled();
  });

  it('reports an unusable score as 0 instead of inventing one, and survives a throwing host on unmount', () => {
    const onWin = vi.fn(() => {
      throw new Error('host failed');
    });
    const bridge = createDeadFrequencyRunBridge({ onWin, onLose: vi.fn() });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    bridge.engineWon(Number.NaN);
    expect(() => bridge.dispose()).not.toThrow();
    expect(onWin).toHaveBeenCalledWith(0);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
