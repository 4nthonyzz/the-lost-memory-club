import { describe, expect, it } from 'vitest';
import { createFakeClock, createFixedStepper } from './clock';

describe('createFakeClock', () => {
  it('starts at the given time and moves only by advance/set', () => {
    const clock = createFakeClock(100);
    expect(clock.now()).toBe(100);
    clock.advance(16);
    expect(clock.now()).toBe(116);
    clock.set(5);
    expect(clock.now()).toBe(5);
  });

  it('ignores negative, NaN, and infinite input', () => {
    const clock = createFakeClock();
    clock.advance(-5);
    clock.advance(Number.NaN);
    clock.advance(Number.POSITIVE_INFINITY);
    clock.set(Number.NaN);
    expect(clock.now()).toBe(0);
  });
});

describe('createFixedStepper', () => {
  it('returns exact multiples of the step', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 10 });
    expect(s.advance(100)).toBe(1);
    expect(s.advance(300)).toBe(3);
    expect(s.getRemainderMs()).toBe(0);
  });

  it('returns 0 below one step and carries the remainder', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 10 });
    expect(s.advance(60)).toBe(0);
    expect(s.getRemainderMs()).toBe(60);
    expect(s.advance(60)).toBe(1);
    expect(s.getRemainderMs()).toBe(20);
    expect(s.advance(250)).toBe(2);
    expect(s.getRemainderMs()).toBe(70);
  });

  it('supports a different stepMs per instance and changing it between frames', () => {
    const slow = createFixedStepper({ stepMs: 200, maxStepsPerFrame: 10 });
    const fast = createFixedStepper({ stepMs: 50, maxStepsPerFrame: 10 });
    expect(slow.advance(400)).toBe(2);
    expect(fast.advance(400)).toBe(8);

    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 10 });
    expect(s.advance(150)).toBe(1);
    s.setStepMs(25);
    expect(s.getStepMs()).toBe(25);
    // 50 carried + 50 new = 100 -> 4 steps of 25.
    expect(s.advance(50)).toBe(4);
  });

  it('ignores invalid stepMs changes', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 5 });
    s.setStepMs(0);
    s.setStepMs(-1);
    s.setStepMs(Number.NaN);
    expect(s.getStepMs()).toBe(100);
  });

  it('clamps to maxStepsPerFrame and discards the excess whole steps', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 5 });
    // 10_000 ms owes 100 steps; only 5 run, nothing else is owed afterwards.
    expect(s.advance(10_050)).toBe(5);
    expect(s.getRemainderMs()).toBeCloseTo(50, 9);
    expect(s.advance(0)).toBe(0);
    expect(s.advance(50)).toBe(1);
  });

  it('does not clamp when owed steps equal the maximum', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 5 });
    expect(s.advance(550)).toBe(5);
    expect(s.getRemainderMs()).toBe(50);
  });

  it('adds no time for zero, negative, NaN, or infinite deltas', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 5 });
    s.advance(40);
    expect(s.advance(0)).toBe(0);
    expect(s.advance(-500)).toBe(0);
    expect(s.advance(Number.NaN)).toBe(0);
    expect(s.advance(Number.POSITIVE_INFINITY)).toBe(0);
    expect(s.getRemainderMs()).toBe(40);
    expect(s.advance(60)).toBe(1);
  });

  it('reset drops carried time', () => {
    const s = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 5 });
    s.advance(90);
    s.reset();
    expect(s.getRemainderMs()).toBe(0);
    expect(s.advance(10)).toBe(0);
  });

  it('rejects invalid options', () => {
    expect(() => createFixedStepper({ stepMs: 0, maxStepsPerFrame: 1 })).toThrow(RangeError);
    expect(() => createFixedStepper({ stepMs: Number.NaN, maxStepsPerFrame: 1 })).toThrow(RangeError);
    expect(() => createFixedStepper({ stepMs: 10, maxStepsPerFrame: 0 })).toThrow(RangeError);
    expect(() => createFixedStepper({ stepMs: 10, maxStepsPerFrame: 1.5 })).toThrow(RangeError);
  });

  it('is deterministic: total steps for split deltas match one big delta (no clamp)', () => {
    const a = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 1000 });
    const b = createFixedStepper({ stepMs: 100, maxStepsPerFrame: 1000 });
    let total = 0;
    for (let i = 0; i < 100; i++) {
      total += a.advance(16);
    }
    expect(total).toBe(b.advance(1600));
  });
});
