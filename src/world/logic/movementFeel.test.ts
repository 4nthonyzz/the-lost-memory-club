// movement-feel-attract 4.1, Property 5 (Requirements 4.1, 4.2): measured movement feel of `stepPlayer`, simulated at 30, 60 and 144 Hz.
// The numbers in the bounds are the ones documented in the table in `constants.ts`.
import { describe, expect, it } from 'vitest';
import type { Aabb, Vec2 } from '../worldTypes';
import { MOVE_ACCEL_LAMBDA, MOVE_BRAKE_LAMBDA, WALK_SPEED } from './constants';
import type { HeldKeys, KeyRole } from './inputState';
import { stepPlayer } from './playerStep';

const BOUNDS: Aabb = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
const RATES = [30, 60, 144];
const keys = (...r: KeyRole[]): HeldKeys => ({ roles: new Set<KeyRole>(r) });
interface S {
  pos: Vec2;
  velocity: Vec2;
}
const REST: S = { pos: { x: 0, z: 0 }, velocity: { x: 0, z: 0 } };
const speed = (s: S) => Math.hypot(s.velocity.x, s.velocity.z);

function step(s: S, k: HeldKeys, dt: number, colliders: Aabb[] = []): S {
  const look = { yaw: 0, pitch: 0 };
  const r = stepPlayer({ pos: s.pos, look, targetLook: look, velocity: s.velocity, keys: k, mouseDelta: { x: 0, y: 0 }, dt, mode: 'active', colliders, bounds: BOUNDS });
  return { pos: r.pos, velocity: r.velocity };
}

/** Holds `k` for `seconds`; calls `each(state, elapsed)` after every frame. */
function hold(s: S, k: HeldKeys, hz: number, seconds: number, colliders: Aabb[] = [], each?: (s: S, t: number, prev: S) => void): S {
  const dt = 1 / hz;
  const n = Math.round(seconds * hz);
  for (let i = 1; i <= n; i++) {
    const next = step(s, k, dt, colliders);
    each?.(next, i * dt, s);
    s = next;
  }
  return s;
}

/** Time at which `value(state)` first reaches `threshold` (rising), linearly interpolated inside the frame. */
function timeToRise(s: S, k: HeldKeys, hz: number, value: (s: S) => number, threshold: number): number {
  let result = NaN;
  hold(s, k, hz, 1, [], (next, t, prev) => {
    if (Number.isNaN(result) && value(next) >= threshold) {
      const a = value(prev);
      const b = value(next);
      result = t - (1 / hz) * (1 - (threshold - a) / (b - a));
    }
  });
  return result;
}

const FULL = hold(REST, keys('forward'), 144, 1); // full speed, heading -z

describe('movement feel (Property 5)', () => {
  it('keeps the walking speed and uses an accel rate that is slower than the brake rate', () => {
    expect(WALK_SPEED).toBe(2.88);
    expect(speed(FULL)).toBeCloseTo(WALK_SPEED, 6);
    expect(MOVE_ACCEL_LAMBDA).toBeLessThan(MOVE_BRAKE_LAMBDA);
  });

  for (const hz of RATES) {
    describe(`${hz} Hz`, () => {
      it('reaches 90% of full speed in about 0.10 s (0.095 to 0.15 s) and 99% within 0.21 s', () => {
        const t90 = timeToRise(REST, keys('forward'), hz, speed, 0.9 * WALK_SPEED);
        const t99 = timeToRise(REST, keys('forward'), hz, speed, 0.99 * WALK_SPEED);
        // Documented: 0.100 s to 90% and 0.200 s to 99% (MOVE_ACCEL_LAMBDA 23).
        expect(t90).toBeGreaterThanOrEqual(0.095);
        expect(t90).toBeLessThanOrEqual(0.15);
        expect(t99).toBeLessThanOrEqual(0.21);
      });

      it('stops within 0.15 m, below 5% speed within 0.15 s, and is exactly at rest by 0.25 s', () => {
        let below5 = NaN;
        const end = hold(FULL, keys(), hz, 0.25, [], (s, t) => {
          if (Number.isNaN(below5) && speed(s) <= 0.05 * WALK_SPEED) below5 = t;
        });
        const dist = Math.hypot(end.pos.x - FULL.pos.x, end.pos.z - FULL.pos.z);
        expect(dist).toBeLessThanOrEqual(0.15);
        expect(dist).toBeGreaterThanOrEqual(0.08);
        // One frame of quantisation on top of the 0.10 s analytic value.
        expect(below5).toBeLessThanOrEqual(0.15);
        expect(end.velocity).toEqual({ x: 0, z: 0 });
      });

      it('caps the diagonal at full speed', () => {
        const d = hold(REST, keys('forward', 'right'), hz, 1);
        expect(speed(d)).toBeCloseTo(WALK_SPEED, 6);
        let max = 0;
        hold(REST, keys('forward', 'right'), hz, 1, [], (s) => (max = Math.max(max, speed(s))));
        expect(max).toBeLessThanOrEqual(WALK_SPEED + 1e-9);
      });

      it('slides along a wall at 45 degrees at the tangential speed (cos 45 of full speed) with no friction loss', () => {
        const wall: Aabb = { minX: 1, maxX: 2, minZ: -50, maxZ: 50 };
        const start: S = { pos: { x: 0.5, z: 0 }, velocity: { x: 0, z: 0 } };
        const s = hold(start, keys('forward', 'right'), hz, 1.5, [wall]);
        const tangential = WALK_SPEED * Math.SQRT1_2;
        expect(Math.abs(s.velocity.z)).toBeCloseTo(tangential, 3);
        expect(s.velocity.x).toBeLessThanOrEqual(1e-9);
        // Steady-state distance per second along the wall equals the tangential speed.
        const a = hold(s, keys('forward', 'right'), hz, 0.5, [wall]);
        expect(Math.abs(a.pos.z - s.pos.z) / 0.5).toBeCloseTo(tangential, 3);
      });

      it('reverses direction: crosses zero within 0.05 s and reaches 90% the other way within 0.15 s', () => {
        let zero = NaN;
        let reversed = NaN;
        hold(FULL, keys('backward'), hz, 0.5, [], (s, t) => {
          if (Number.isNaN(zero) && s.velocity.z >= 0) zero = t;
          if (Number.isNaN(reversed) && s.velocity.z >= 0.9 * WALK_SPEED) reversed = t;
        });
        expect(zero).toBeLessThanOrEqual(0.05);
        expect(reversed).toBeLessThanOrEqual(0.15);
      });
    });
  }

  it('is frame-rate independent: speed after 1/6 s, stop distance and slide speed agree within 5% across 30, 60 and 144 Hz', () => {
    const wall: Aabb = { minX: 1, maxX: 2, minZ: -50, maxZ: 50 };
    const measure = (hz: number) => {
      const v = speed(hold(REST, keys('forward'), hz, 1 / 6));
      const stopEnd = hold(FULL, keys(), hz, 0.5);
      const stop = Math.hypot(stopEnd.pos.x - FULL.pos.x, stopEnd.pos.z - FULL.pos.z);
      const dist = Math.abs(hold(REST, keys('forward'), hz, 0.5).pos.z);
      const slide = Math.abs(hold({ pos: { x: 0.5, z: 0 }, velocity: { x: 0, z: 0 } }, keys('forward', 'right'), hz, 1.5, [wall]).velocity.z);
      return { v, stop, dist, slide };
    };
    const ref = measure(60);
    for (const hz of [30, 144]) {
      const m = measure(hz);
      for (const key of ['v', 'stop', 'dist', 'slide'] as const) {
        expect(Math.abs(m[key] - ref[key]) / ref[key], `${key} at ${hz} Hz`).toBeLessThan(0.05);
      }
    }
  });

  it('matches the analytic first-order model: stop distance WALK_SPEED / MOVE_BRAKE_LAMBDA at every rate (seeded random release speeds)', () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let i = 0; i < 100; i++) {
      const hz = RATES[Math.floor(rnd() * RATES.length)];
      const v0 = 0.3 + rnd() * (WALK_SPEED - 0.3);
      const end = hold({ pos: { x: 0, z: 0 }, velocity: { x: 0, z: -v0 } }, keys(), hz, 0.6);
      expect(Math.abs(end.pos.z)).toBeCloseTo(v0 / MOVE_BRAKE_LAMBDA, 2);
      expect(Math.abs(end.pos.z)).toBeLessThanOrEqual(0.15);
    }
  });
});
