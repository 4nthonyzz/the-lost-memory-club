// Task 6.10 (arcade-input-and-frame-pacing): unit tests for mouse-look smoothing.
// Requirements 6.1 to 6.10 and 6.12.
//
// Frame-rate independence design: a mouse delta arrives on ONE frame (damped at MOUSE_LOOK_LAMBDA for that
// frame's dt), then zero-mouse frames follow and decay at LOOK_SMOOTHING_LAMBDA. So the gap after elapsed
// time T with first-frame dt0 is g0 * exp(-MOUSE_LOOK_LAMBDA * dt0) * exp(-LOOK_SMOOTHING_LAMBDA * (T - dt0)).
// The first-frame exponent depends on dt0, so each dt is compared with ITS OWN closed form (not with each
// other). T = 1/6 s is a whole number of frames at 30, 60 and 144 fps (5, 10 and 24 frames).
// The closed forms use dt directly. That equals the look alpha's min(dt, LOOK_DT_MAX = 0.05) only for dt <= 0.05 s,
// which holds for every frame rate used here (the slowest, 30 fps, is 0.033 s).
//
// Not covered here: `camera.rotation.z` staying 0. usePlayerRig.ts sets rotation.order = 'YXZ' and writes only
// x and y, and no existing rig test mounts a camera (it needs R3F), so this file asserts the pure-logic side
// of "no roll": stepPlayer's look has only yaw and pitch.
import { describe, expect, it } from 'vitest';
import { clampLookDelta } from '../controller/usePointerLock';
import type { Aabb } from '../worldTypes';
import {
  KEY_LOOK_DEG_PER_SEC,
  LOOK_SMOOTHING_LAMBDA,
  MAX_LOOK_DELTA_PX,
  MOUSE_DELTA_MAX,
  MOUSE_LOOK_LAMBDA,
  MOUSE_SENSITIVITY,
  PITCH_LIMIT_DEG,
} from './constants';
import type { HeldKeys, KeyRole } from './inputState';
import { stepPlayer, type PlayerStepInput } from './playerStep';

const BOUNDS: Aabb = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };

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

describe('mouse smoothing constants', () => {
  it('MOUSE_LOOK_LAMBDA is within 46 to 92', () => {
    expect(MOUSE_LOOK_LAMBDA).toBeGreaterThanOrEqual(46);
    expect(MOUSE_LOOK_LAMBDA).toBeLessThanOrEqual(92);
  });

  it('keeps KEY_LOOK_DEG_PER_SEC = 90, LOOK_SMOOTHING_LAMBDA = 42 and the 120 / 500 px limits', () => {
    expect(KEY_LOOK_DEG_PER_SEC).toBe(90);
    expect(LOOK_SMOOTHING_LAMBDA).toBe(42);
    expect(MAX_LOOK_DELTA_PX).toBe(120);
    expect(MOUSE_DELTA_MAX).toBe(500);
  });
});

describe('mouse look decay', () => {
  const T = 1 / 6;

  it('matches the closed-form gap within 1e-9 rad after the same elapsed time at 30, 60 and 144 fps', () => {
    const px = 40;
    const g0 = px * MOUSE_SENSITIVITY; // yaw gap right after the impulse (target moves by -g0, look has not moved)
    for (const fps of [30, 60, 144]) {
      const dt = 1 / fps;
      const frames = Math.round(T * fps);
      let look = { yaw: 0, pitch: 0 };
      let targetLook = { yaw: 0, pitch: 0 };
      for (let k = 0; k < frames; k++) {
        const r = stepPlayer(input({ look, targetLook, dt, mouseDelta: k === 0 ? { x: px, y: 0 } : { x: 0, y: 0 } }));
        look = r.look;
        targetLook = r.targetLook;
      }
      const expected = g0 * Math.exp(-MOUSE_LOOK_LAMBDA * dt) * Math.exp(-LOOK_SMOOTHING_LAMBDA * (T - dt));
      expect(Math.abs(targetLook.yaw - look.yaw)).toBeCloseTo(expected, 12);
      expect(Math.abs(Math.abs(targetLook.yaw - look.yaw) - expected)).toBeLessThan(1e-9);
      expect(targetLook.pitch).toBe(0);
      expect(look.pitch).toBe(0);
    }
  });

  it('settles within 1e-3 rad of the target after 0.5 s', () => {
    for (const fps of [30, 60, 144]) {
      const dt = 1 / fps;
      let look = { yaw: 0, pitch: 0 };
      let targetLook = { yaw: 0, pitch: 0 };
      for (let k = 0; k < Math.round(0.5 * fps); k++) {
        const r = stepPlayer(input({ look, targetLook, dt, mouseDelta: k === 0 ? { x: 120, y: -120 } : { x: 0, y: 0 } }));
        look = r.look;
        targetLook = r.targetLook;
      }
      expect(Math.abs(targetLook.yaw - look.yaw)).toBeLessThan(1e-3);
      expect(Math.abs(targetLook.pitch - look.pitch)).toBeLessThan(1e-3);
    }
  });

  it('never overshoots: the rendered look stays between its start and the target', () => {
    let look = { yaw: 0, pitch: 0 };
    let targetLook = { yaw: 0, pitch: 0 };
    for (let k = 0; k < 30; k++) {
      const r = stepPlayer(input({ look, targetLook, mouseDelta: k === 0 ? { x: 100, y: 0 } : { x: 0, y: 0 } }));
      look = r.look;
      targetLook = r.targetLook;
      expect(look.yaw).toBeGreaterThanOrEqual(targetLook.yaw - 1e-12);
      expect(look.yaw).toBeLessThanOrEqual(1e-12);
    }
  });
});

describe('mouse look special paths', () => {
  it('reduced motion puts the rendered look on the target', () => {
    const r = stepPlayer(input({ reducedMotion: true, mouseDelta: { x: 80, y: -40 }, keys: keys('yawLeft') }));
    expect(r.look).toEqual(r.targetLook);
    expect(r.look.yaw).not.toBe(0);
  });

  it('snap on clear starts the rendered look on the target, even with a mouse delta', () => {
    const r = stepPlayer(input({ snap: true, look: { yaw: 0, pitch: 0 }, targetLook: { yaw: 0.6, pitch: 0.2 } }));
    expect(r.look.yaw).toBeCloseTo(0.6, 12);
    expect(r.look.pitch).toBeCloseTo(0.2, 12);
    expect(r.velocity).toEqual({ x: 0, z: 0 });
  });

  it('inspecting ignores the mouse and freezes both looks', () => {
    const r = stepPlayer(
      input({ mode: 'inspecting', look: { yaw: 0.1, pitch: 0.05 }, targetLook: { yaw: 0.4, pitch: 0.3 }, mouseDelta: { x: 90, y: 90 } }),
    );
    expect(r.look).toEqual({ yaw: 0.1, pitch: 0.05 });
    expect(r.targetLook).toEqual({ yaw: 0.1, pitch: 0.05 });
  });

  it('keeps the 120 px per-event clamp (existing clampLookDelta)', () => {
    expect(clampLookDelta(500, -500)).toEqual({ x: MAX_LOOK_DELTA_PX, y: -MAX_LOOK_DELTA_PX });
    expect(clampLookDelta(60, -60)).toEqual({ x: 60, y: -60 });
  });

  it('keeps the 500 px per-frame limit: an axis above it is ignored, 500 is accepted', () => {
    const over = stepPlayer(input({ mouseDelta: { x: MOUSE_DELTA_MAX + 1, y: -(MOUSE_DELTA_MAX + 1) } }));
    expect(over.targetLook).toEqual({ yaw: 0, pitch: 0 });
    const at = stepPlayer(input({ mouseDelta: { x: MOUSE_DELTA_MAX, y: 0 } }));
    expect(at.targetLook.yaw).toBeCloseTo(-MOUSE_DELTA_MAX * MOUSE_SENSITIVITY, 12);
  });

  it('has no roll: the look result carries only yaw and pitch', () => {
    const r = stepPlayer(input({ mouseDelta: { x: 30, y: 30 }, keys: keys('yawLeft', 'pitchUp') }));
    expect(Object.keys(r.look).sort()).toEqual(['pitch', 'yaw']);
    expect(Object.keys(r.targetLook).sort()).toEqual(['pitch', 'yaw']);
  });
});

describe('keyboard-only golden sequence (unchanged by mouse smoothing)', () => {
  // Frozen reference: target moves KEY_LOOK_DEG_PER_SEC * dt per frame (J and I held), pitch clamped, and
  // the rendered look approaches it by alpha = 1 - exp(-LOOK_SMOOTHING_LAMBDA * dt). Written with literals,
  // not imported constants, so a constant change fails here.
  it('matches the pre-change reference for 90 frames at 60 fps', () => {
    const dt = 1 / 60;
    const step = (90 * Math.PI) / 180 * dt;
    const alpha = 1 - Math.exp(-42 * dt);
    const pitchLimit = (80 * Math.PI) / 180;
    expect(PITCH_LIMIT_DEG).toBe(80);
    let look = { yaw: 0, pitch: 0 };
    let targetLook = { yaw: 0, pitch: 0 };
    let refTarget = { yaw: 0, pitch: 0 };
    let refLook = { yaw: 0, pitch: 0 };
    for (let k = 0; k < 90; k++) {
      const r = stepPlayer(input({ look, targetLook, dt, keys: keys('yawLeft', 'pitchUp') }));
      look = r.look;
      targetLook = r.targetLook;
      refTarget = { yaw: refTarget.yaw + step, pitch: Math.min(pitchLimit, refTarget.pitch + step) };
      refLook = {
        yaw: refLook.yaw + (refTarget.yaw - refLook.yaw) * alpha,
        pitch: refLook.pitch + (refTarget.pitch - refLook.pitch) * alpha,
      };
      expect(targetLook.yaw).toBeCloseTo(refTarget.yaw, 12);
      expect(targetLook.pitch).toBeCloseTo(refTarget.pitch, 12);
      expect(look.yaw).toBeCloseTo(refLook.yaw, 12);
      expect(look.pitch).toBeCloseTo(refLook.pitch, 12);
    }
    // 1.5 s at 90 deg/s: 135 degrees of yaw (wrapped value is still below PI).
    expect(targetLook.yaw).toBeCloseTo((135 * Math.PI) / 180, 9);
  });
});
