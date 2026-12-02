import { describe, expect, it } from 'vitest';
import { createFakeClock } from './clock';
import { createLoopDriver, type LoopFrame } from './loop';

/** Fake rAF/cAF pair backed by a pending-callback map. No real timers. */
function createFakeRaf() {
  let nextId = 1;
  const pending = new Map<number, (t: number) => void>();
  const cancelled: number[] = [];
  return {
    request(cb: (t: number) => void): number {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    },
    cancel(id: number): void {
      cancelled.push(id);
      pending.delete(id);
    },
    pendingCount: () => pending.size,
    pendingIds: () => [...pending.keys()],
    cancelled,
    /** Runs every currently pending callback once. */
    flush(): void {
      const batch = [...pending.entries()];
      pending.clear();
      for (const [, cb] of batch) {
        cb(0);
      }
    },
    /** Runs a callback even if it was cancelled, to prove stale callbacks do nothing. */
    fireStale(cb: (t: number) => void): void {
      cb(0);
    },
  };
}

function setup() {
  const clock = createFakeClock(1000);
  const raf = createFakeRaf();
  const frames: LoopFrame[] = [];
  const driver = createLoopDriver({
    onFrame: (f) => frames.push(f),
    clock,
    requestFrame: raf.request,
    cancelFrame: raf.cancel,
  });
  return { clock, raf, frames, driver };
}

describe('createLoopDriver', () => {
  it('does not run or request frames before start', () => {
    const { raf, frames, driver } = setup();
    expect(driver.isRunning()).toBe(false);
    expect(raf.pendingCount()).toBe(0);
    expect(frames).toEqual([]);
  });

  it('delivers clock deltas per frame and keeps exactly one pending frame', () => {
    const { clock, raf, frames, driver } = setup();
    driver.start();
    expect(raf.pendingCount()).toBe(1);
    clock.advance(16);
    raf.flush();
    clock.advance(20);
    raf.flush();
    expect(frames).toEqual([
      { nowMs: 1016, deltaMs: 16 },
      { nowMs: 1036, deltaMs: 20 },
    ]);
    expect(raf.pendingCount()).toBe(1);
  });

  it('start is idempotent and does not queue duplicate frames', () => {
    const { raf, driver } = setup();
    driver.start();
    driver.start();
    driver.start();
    expect(raf.pendingCount()).toBe(1);
  });

  it('reports a delta of 0 when the clock moves backwards', () => {
    const { clock, raf, frames, driver } = setup();
    driver.start();
    clock.set(500);
    raf.flush();
    expect(frames).toEqual([{ nowMs: 500, deltaMs: 0 }]);
  });

  it('stop cancels the pending frame id and leaves zero pending requests', () => {
    const { raf, driver } = setup();
    driver.start();
    const [id] = raf.pendingIds();
    driver.stop();
    expect(raf.cancelled).toEqual([id]);
    expect(raf.pendingCount()).toBe(0);
    expect(driver.isRunning()).toBe(false);
  });

  it('stop twice cancels only once', () => {
    const { raf, driver } = setup();
    driver.start();
    driver.stop();
    driver.stop();
    expect(raf.cancelled).toHaveLength(1);
  });

  it('runs no callbacks after stop, even if a stale callback fires', () => {
    const { clock, raf, frames, driver } = setup();
    let captured: ((t: number) => void) | undefined;
    const driver2 = createLoopDriver({
      onFrame: (f) => frames.push(f),
      clock,
      requestFrame: (cb) => {
        captured = cb;
        return raf.request(cb);
      },
      cancelFrame: raf.cancel,
    });
    driver2.start();
    driver2.stop();
    clock.advance(16);
    raf.fireStale(captured!);
    raf.flush();
    expect(frames).toEqual([]);
    expect(raf.pendingCount()).toBe(0);
    void driver;
  });

  it('can restart after stop with a fresh delta base', () => {
    const { clock, raf, frames, driver } = setup();
    driver.start();
    clock.advance(16);
    raf.flush();
    driver.stop();
    clock.advance(5000);
    driver.start();
    expect(raf.pendingCount()).toBe(1);
    // Clock: 1000 start + 16 before stop + 5000 stopped + 16 after restart = 6032.
    const restartBase = clock.now();
    const framesBeforeRestartFlush = frames.length;
    expect(framesBeforeRestartFlush).toBe(1);
    clock.advance(16);
    raf.flush();
    expect(restartBase).toBe(6016);
    expect(clock.now()).toBe(6032);
    expect(frames.length).toBe(framesBeforeRestartFlush + 1);
    expect(frames[frames.length - 1]).toEqual({ nowMs: restartBase + 16, deltaMs: 16 });
    expect(frames[frames.length - 1].deltaMs).toBeLessThan(5000);
    driver.stop();
    expect(raf.pendingCount()).toBe(0);
  });

  it('stopping from inside onFrame schedules no further frame', () => {
    const clock = createFakeClock();
    const raf = createFakeRaf();
    let calls = 0;
    const driver = createLoopDriver({
      onFrame: () => {
        calls++;
        driver.stop();
      },
      clock,
      requestFrame: raf.request,
      cancelFrame: raf.cancel,
    });
    driver.start();
    raf.flush();
    expect(calls).toBe(1);
    expect(raf.pendingCount()).toBe(0);
    expect(driver.isRunning()).toBe(false);
  });

  it('stop then start inside onFrame leaves exactly one pending frame', () => {
    const clock = createFakeClock();
    const raf = createFakeRaf();
    let first = true;
    const driver = createLoopDriver({
      onFrame: () => {
        if (first) {
          first = false;
          driver.stop();
          driver.start();
        }
      },
      clock,
      requestFrame: raf.request,
      cancelFrame: raf.cancel,
    });
    driver.start();
    raf.flush();
    expect(raf.pendingCount()).toBe(1);
  });

  it('throws when no rAF/cAF is injected and the globals are missing', () => {
    const g = globalThis as { requestAnimationFrame?: unknown };
    if (typeof g.requestAnimationFrame === 'function') {
      return; // Environment provides rAF; nothing to assert.
    }
    expect(() => createLoopDriver({ onFrame: () => undefined })).toThrow();
  });
});
