// Task 2.3 (world-frame-pacing-polish): tests for the camera look frame-time clamp (LOOK_DT_MAX).
// Validates: Requirements 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 4.3
import { describe, expect, it } from 'vitest';
import type { Aabb } from '../worldTypes';
import {
  DT_MAX,
  KEY_LOOK_DEG_PER_SEC,
  LOOK_DT_MAX,
  LOOK_SMOOTHING_LAMBDA,
  MOUSE_LOOK_LAMBDA,
  MOUSE_SENSITIVITY,
  MOVE_ACCEL_LAMBDA,
  WALK_SPEED,
} from './constants';
import type { HeldKeys, KeyRole } from './inputState';
import { clampDt, clampLookDt } from './movement';
import { stepPlayer, type PlayerStepInput } from './playerStep';

const BOUNDS: Aabb = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };

function keys(...roles: KeyRole[]): HeldKeys {
  return { roles: new Set<KeyRole>(roles) };
}

function input(over: Partial<PlayerStepInput> = {}): PlayerStepInput {
  return {
    pos: { x: 0, z: 0 },
    look: { yaw: 0, pitch: 0 },
    keys: keys(),
    mouseDelta: { x: 0, y: 0 },
    dt: 1 / 60,
    mode: 'active',
    colliders: [],
    bounds: BOUNDS,
    ...over,
  };
}

/** mulberry32 PRNG (seeded, deterministic). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('look clamp constants', () => {
  it('has the documented values', () => {
    expect(DT_MAX).toBe(0.1);
    expect(LOOK_DT_MAX).toBe(0.05);
    expect(MOUSE_LOOK_LAMBDA).toBe(60);
    expect(LOOK_SMOOTHING_LAMBDA).toBe(42);
    expect(KEY_LOOK_DEG_PER_SEC).toBe(90);
    expect(WALK_SPEED).toBe(2.88);
  });
});

describe('clampLookDt', () => {
  it('maps NaN and negative values to 0', () => {
    expect(clampLookDt(Number.NaN)).toBe(0);
    expect(clampLookDt(-1)).toBe(0);
    expect(clampLookDt(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(clampLookDt(0)).toBe(0);
  });

  it('is the identity up to and including 0.05', () => {
    expect(clampLookDt(0.016)).toBe(0.016);
    expect(clampLookDt(0.05)).toBe(0.05);
  });

  it('caps larger values at 0.05, including huge ones', () => {
    expect(clampLookDt(0.0500001)).toBe(0.05);
    expect(clampLookDt(0.1)).toBe(0.05);
    expect(clampLookDt(5)).toBe(0.05);
    expect(clampLookDt(Number.MAX_VALUE)).toBe(0.05);
    expect(clampLookDt(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('Property 1: look alpha is capped at LOOK_DT_MAX', () => {
  it('a mouse frame at dt in (0.05, 0.1] gives the same look as dt 0.05, and does not snap', () => {
    const rnd = prng(1234);
    for (let n = 0; n < 200; n++) {
      const px = (rnd() - 0.5) * 200;
      const py = (rnd() - 0.5) * 100;
      if (px === 0 && py === 0) continue;
      const dt = 0.0501 + rnd() * 0.0499;
      const ref = stepPlayer(input({ dt: LOOK_DT_MAX, mouseDelta: { x: px, y: py } }));
      const r = stepPlayer(input({ dt, mouseDelta: { x: px, y: py } }));
      expect(r.look.yaw).toBeCloseTo(ref.look.yaw, 12);
      expect(r.look.pitch).toBeCloseTo(ref.look.pitch, 12);
      expect(r.targetLook).toEqual(ref.targetLook);
      // Strictly short of the target: no one-frame snap.
      expect(Math.abs(r.look.yaw)).toBeLessThan(Math.abs(r.targetLook.yaw));
    }
  });

  it('a mouse frame at exactly dt 0.1 equals dt 0.05 and the look advance is strictly below 1', () => {
    const px = 60;
    const a = stepPlayer(input({ dt: 0.1, mouseDelta: { x: px, y: 0 } }));
    const b = stepPlayer(input({ dt: 0.05, mouseDelta: { x: px, y: 0 } }));
    expect(a.look).toEqual(b.look);
    const gap = -px * MOUSE_SENSITIVITY;
    const alpha = a.look.yaw / gap;
    expect(alpha).toBeCloseTo(1 - Math.exp(-MOUSE_LOOK_LAMBDA * LOOK_DT_MAX), 12);
    expect(alpha).toBeLessThan(1);
  });

  it('a keyboard-look frame at dt in (0.05, 0.1] damps with the dt 0.05 alpha', () => {
    const rnd = prng(99);
    for (let n = 0; n < 100; n++) {
      const dt = 0.0501 + rnd() * 0.0499;
      const startGap = (rnd() - 0.5) * 1.0;
      const start = { yaw: 0, pitch: 0 };
      const target = { yaw: startGap, pitch: 0 };
      const r = stepPlayer(input({ dt, look: start, targetLook: target }));
      const expected = startGap * (1 - Math.exp(-LOOK_SMOOTHING_LAMBDA * LOOK_DT_MAX));
      expect(r.look.yaw).toBeCloseTo(expected, 12);
    }
  });

  it('invalid dt leaves the look unchanged', () => {
    for (const dt of [Number.NaN, -1, 0, Number.NEGATIVE_INFINITY]) {
      const r = stepPlayer(input({ dt, look: { yaw: 0.1, pitch: 0.05 }, targetLook: { yaw: 0.4, pitch: 0.3 } }));
      expect(r.look.yaw).toBeCloseTo(0.1, 12);
      expect(r.look.pitch).toBeCloseTo(0.05, 12);
    }
  });
});

describe('Property 2: look decay is frame-rate independent up to LOOK_DT_MAX', () => {
  it('matches exp(-LOOK_SMOOTHING_LAMBDA * T) within 1e-9 at 30, 60 and 144 fps (seeded)', () => {
    const T = 1 / 6; // whole number of frames at all three rates
    const rnd = prng(2026);
    for (let n = 0; n < 50; n++) {
      const gap = (rnd() - 0.5) * 2;
      const pitchGap = (rnd() - 0.5) * 1;
      for (const fps of [30, 60, 144]) {
        const dt = 1 / fps;
        expect(dt).toBeLessThanOrEqual(LOOK_DT_MAX);
        let look = { yaw: 0, pitch: 0 };
        const target = { yaw: gap, pitch: pitchGap };
        for (let k = 0; k < Math.round(T * fps); k++) {
          look = stepPlayer(input({ dt, look, targetLook: target })).look;
        }
        const remain = Math.exp(-LOOK_SMOOTHING_LAMBDA * T);
        expect(Math.abs(target.yaw - look.yaw - gap * remain)).toBeLessThan(1e-9);
        expect(Math.abs(target.pitch - look.pitch - pitchGap * remain)).toBeLessThan(1e-9);
      }
    }
  });
});

describe('Property 3: movement is independent of the look clamp', () => {
  // Frozen reference (pre-change): forward from rest at yaw 0 heads along -z; velocity = WALK_SPEED * (1 - exp(-lambda * dt)),
  // displacement = velocity * dt, with dt clamped at DT_MAX only.
  function walkOnce(dt: number) {
    return stepPlayer(input({ dt, keys: keys('forward') }));
  }

  it('walking at dt 0.1 matches the DT_MAX reference, and longer frames match dt 0.1', () => {
    const alpha = 1 - Math.exp(-MOVE_ACCEL_LAMBDA * DT_MAX);
    const refSpeed = WALK_SPEED * alpha;
    const r = walkOnce(0.1);
    expect(r.velocity.z).toBeCloseTo(-refSpeed, 12);
    expect(r.pos.z).toBeCloseTo(-refSpeed * DT_MAX, 12);
    expect(r.pos.x).toBeCloseTo(0, 12);
    // Not the LOOK_DT_MAX displacement.
    expect(Math.abs(r.pos.z)).toBeGreaterThan(Math.abs(walkOnce(0.05).pos.z));
    for (const dt of [0.2, 1, 30, Number.MAX_VALUE]) {
      const w = walkOnce(dt);
      expect(w.pos).toEqual(r.pos);
      expect(w.velocity).toEqual(r.velocity);
    }
    expect(Math.abs(r.pos.z)).toBeLessThanOrEqual(WALK_SPEED * DT_MAX + 1e-12);
  });

  it('reduced motion walks exactly WALK_SPEED * clampDt(dt) and puts the look on the target', () => {
    const r = stepPlayer(input({ dt: 0.1, reducedMotion: true, keys: keys('forward') }));
    expect(r.pos.z).toBeCloseTo(-WALK_SPEED * 0.1, 12);
    const m = stepPlayer(input({ dt: 0.1, reducedMotion: true, mouseDelta: { x: 80, y: -40 } }));
    expect(m.look).toEqual(m.targetLook);
    expect(m.look.yaw).not.toBe(0);
  });
});

describe('Property 4: keyboard look rate is unchanged', () => {
  it('the target look steps by KEY_LOOK_DEG_PER_SEC * clampDt(dt), including dt 0.1', () => {
    const rate = (KEY_LOOK_DEG_PER_SEC * Math.PI) / 180;
    expect(stepPlayer(input({ dt: 0.1, keys: keys('yawLeft') })).targetLook.yaw).toBeCloseTo(rate * 0.1, 12);
    const rnd = prng(7);
    for (let n = 0; n < 100; n++) {
      const dt = rnd() * 0.3;
      const r = stepPlayer(input({ dt, keys: keys('yawLeft', 'pitchUp') }));
      expect(r.targetLook.yaw).toBeCloseTo(rate * clampDt(dt), 12);
      expect(r.targetLook.pitch).toBeCloseTo(rate * clampDt(dt), 12);
    }
  });
});

describe('unchanged special paths', () => {
  it('snap puts the rendered look on the target at any dt', () => {
    const r = stepPlayer(input({ dt: 0.1, snap: true, targetLook: { yaw: 0.6, pitch: 0.2 } }));
    expect(r.look.yaw).toBeCloseTo(0.6, 12);
    expect(r.look.pitch).toBeCloseTo(0.2, 12);
  });

  it('inspecting freezes both looks at dt 0.1', () => {
    const r = stepPlayer(
      input({ dt: 0.1, mode: 'inspecting', look: { yaw: 0.1, pitch: 0.05 }, targetLook: { yaw: 0.4, pitch: 0.3 }, mouseDelta: { x: 90, y: 90 } }),
    );
    expect(r.look).toEqual({ yaw: 0.1, pitch: 0.05 });
    expect(r.targetLook).toEqual({ yaw: 0.1, pitch: 0.05 });
  });
});
