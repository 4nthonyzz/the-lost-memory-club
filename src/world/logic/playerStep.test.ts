import { describe, expect, it } from 'vitest';
import type { Aabb } from '../worldTypes';
import {
  DT_MAX,
  LOOK_SMOOTHING_LAMBDA,
  MOUSE_LOOK_LAMBDA,
  MOUSE_SENSITIVITY,
  MOVE_ACCEL_LAMBDA,
  PITCH_LIMIT_DEG,
  PLAYER_RADIUS,
  WALK_SPEED,
} from './constants';
import type { InputMode } from './inputMode';
import type { HeldKeys, KeyRole } from './inputState';
import { stepPlayer, stepPlayerInto, type PlayerStepBuffers, type PlayerStepInput } from './playerStep';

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
    dt: 0.05,
    mode: 'active',
    colliders: [],
    bounds: BOUNDS,
    ...over,
  };
}

describe('stepPlayer keyboard look', () => {
  for (const mode of ['active', 'capturePending'] as InputMode[]) {
    it(`I/J/K/L change look in ${mode}`, () => {
      expect(stepPlayer(input({ mode, keys: keys('yawLeft') })).look.yaw).toBeGreaterThan(0);
      expect(stepPlayer(input({ mode, keys: keys('yawRight') })).look.yaw).toBeLessThan(0);
      expect(stepPlayer(input({ mode, keys: keys('pitchUp') })).look.pitch).toBeGreaterThan(0);
      expect(stepPlayer(input({ mode, keys: keys('pitchDown') })).look.pitch).toBeLessThan(0);
    });
  }

  it('changes nothing in inspecting, even with keys and mouse delta', () => {
    const i = input({
      mode: 'inspecting',
      keys: keys('forward', 'yawLeft', 'pitchUp'),
      mouseDelta: { x: 20, y: 20 },
      look: { yaw: 0.3, pitch: 0.1 },
      pos: { x: 1, z: 2 },
    });
    const r = stepPlayer(i);
    expect(r.pos).toEqual({ x: 1, z: 2 });
    expect(r.look).toEqual({ yaw: 0.3, pitch: 0.1 });
  });

  it('opposing keys cancel', () => {
    const r = stepPlayer(input({ keys: keys('yawLeft', 'yawRight', 'pitchUp', 'pitchDown') }));
    expect(r.look).toEqual({ yaw: 0, pitch: 0 });
  });

  it('dt 0 or NaN gives no rotation or movement', () => {
    for (const dt of [0, NaN]) {
      const r = stepPlayer(input({ dt, keys: keys('yawLeft', 'pitchUp', 'forward') }));
      expect(r.look).toEqual({ yaw: 0, pitch: 0 });
      expect(r.pos).toEqual({ x: 0, z: 0 });
    }
  });

  it('clamps pitch', () => {
    const limit = (PITCH_LIMIT_DEG * Math.PI) / 180;
    const r = stepPlayer(input({ look: { yaw: 0, pitch: limit - 0.001 }, keys: keys('pitchUp'), reducedMotion: true }));
    expect(r.look.pitch).toBeCloseTo(limit, 10);
  });

  it('applies mouse look together with keyboard look', () => {
    const r = stepPlayer(input({ mouseDelta: { x: 10, y: 0 }, keys: keys('yawLeft') }));
    const mouseOnly = stepPlayer(input({ mouseDelta: { x: 10, y: 0 } }));
    expect(r.look.yaw).toBeGreaterThan(mouseOnly.look.yaw);
  });
});

describe('stepPlayer movement', () => {
  it('moves forward (-z at yaw 0)', () => {
    const r = stepPlayer(input({ keys: keys('forward') }));
    expect(r.pos.z).toBeLessThan(0);
  });

  it('still resolves collisions', () => {
    const wall: Aabb = { minX: -5, maxX: 5, minZ: -1.0, maxZ: -0.5 };
    let pos = { x: 0, z: 0 };
    for (let n = 0; n < 60; n++) {
      pos = stepPlayer(input({ pos, keys: keys('forward'), colliders: [wall] })).pos;
    }
    expect(pos.z).toBeGreaterThanOrEqual(-0.5 + PLAYER_RADIUS - 1e-9);
  });
});

describe('stepPlayer smoothing', () => {
  const L = (r: ReturnType<typeof stepPlayer>) => r.look.yaw;
  function run(fps: number, seconds: number, over: Partial<PlayerStepInput> = {}) {
    const dt = 1 / fps;
    let pos = { x: 0, z: 0 };
    let look = { yaw: 0, pitch: 0 };
    let targetLook = { yaw: 0, pitch: 0 };
    let velocity = { x: 0, z: 0 };
    const n = Math.round(seconds * fps);
    for (let k = 0; k < n; k++) {
      const r = stepPlayer(input({ pos, look, targetLook, velocity, dt, ...over }));
      ({ pos, look, targetLook, velocity } = { pos: r.pos, look: r.look, targetLook: r.targetLook, velocity: r.velocity });
    }
    return { pos, look, velocity };
  }

  it('keyboard look is more than 99% converged within 0.11 s at LOOK_SMOOTHING_LAMBDA and never overshoots', () => {
    expect(Math.exp(-LOOK_SMOOTHING_LAMBDA * 0.11)).toBeLessThan(0.01);
    const target = { yaw: 1, pitch: 0.5 };
    let look = { yaw: 0, pitch: 0 };
    for (let k = 0; k < 7; k++) {
      look = stepPlayer(input({ look, targetLook: target, dt: 0.11 / 7 })).look;
      expect(look.yaw).toBeLessThanOrEqual(1 + 1e-12);
      expect(look.pitch).toBeLessThanOrEqual(0.5 + 1e-12);
    }
    expect(look.yaw).toBeGreaterThan(0.99);
    expect(look.pitch).toBeGreaterThan(0.495);
  });

  it('velocity is more than 99% converged within 0.21 s at MOVE_ACCEL_LAMBDA and never overshoots', () => {
    // movement-feel-attract 4.1: the single rate 28 (99% in 0.165 s) became accel 23 (90% in 0.100 s, 99% in 0.200 s) and brake 30.
    expect(Math.exp(-MOVE_ACCEL_LAMBDA * 0.21)).toBeLessThan(0.01);
    let velocity = { x: 0, z: 0 };
    let pos = { x: 0, z: 8 };
    for (let k = 0; k < 11; k++) {
      const r = stepPlayer(input({ pos, velocity, keys: keys('forward'), dt: 0.21 / 11 }));
      velocity = r.velocity;
      pos = { x: 0, z: 8 };
      expect(Math.abs(velocity.z)).toBeLessThanOrEqual(WALK_SPEED + 1e-9);
    }
    expect(Math.abs(velocity.z)).toBeGreaterThan(WALK_SPEED * 0.99);
  });

  it('steady walking speed equals WALK_SPEED', () => {
    const r = run(60, 1, { keys: keys('forward') });
    expect(Math.hypot(r.velocity.x, r.velocity.z)).toBeCloseTo(WALK_SPEED, 3);
  });

  it('applies a mouse delta to the target look only and damps the rendered look at MOUSE_LOOK_LAMBDA for frame times up to LOOK_DT_MAX', () => {
    // The closed form below uses dt directly, which equals min(dt, LOOK_DT_MAX) only while dt <= 0.05 s (30 fps is 0.033 s).
    // Frame times above LOOK_DT_MAX are covered by the look clamp tests, not here.
    for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
      expect(dt).toBeLessThanOrEqual(0.05);
      const start = { yaw: 0.4, pitch: 0.1 };
      const r = stepPlayer(input({ look: start, targetLook: start, mouseDelta: { x: 50, y: -30 }, dt }));
      const dyaw = -50 * MOUSE_SENSITIVITY;
      const dpitch = 30 * MOUSE_SENSITIVITY;
      const alpha = 1 - Math.exp(-MOUSE_LOOK_LAMBDA * dt);
      // The target takes the full delta (replaces the old 1:1 target assertion).
      expect(r.targetLook.yaw - start.yaw).toBeCloseTo(dyaw, 12);
      expect(r.targetLook.pitch - start.pitch).toBeCloseTo(dpitch, 12);
      // The rendered look moves only the damped fraction of it (replaces the old 1:1 rendered assertion).
      expect(r.look.yaw - start.yaw).toBeCloseTo(alpha * dyaw, 12);
      expect(r.look.pitch - start.pitch).toBeCloseTo(alpha * dpitch, 12);
      // The rendered look lags the target, without overshooting (replaces `look toEqual targetLook`).
      expect(Math.abs(r.targetLook.yaw - r.look.yaw)).toBeCloseTo((1 - alpha) * Math.abs(dyaw), 12);
      expect(r.look).not.toEqual(r.targetLook);
    }
  });

  it('keeps a keyboard-look difference in flight and damps both contributions when a mouse delta arrives', () => {
    const look = { yaw: 0, pitch: 0 };
    const targetLook = { yaw: 0.5, pitch: 0.2 };
    const dt = 1 / 60;
    const alpha = 1 - Math.exp(-MOUSE_LOOK_LAMBDA * dt);
    const r = stepPlayer(input({ look, targetLook, mouseDelta: { x: 20, y: 10 }, dt }));
    const dyaw = -20 * MOUSE_SENSITIVITY;
    const dpitch = -10 * MOUSE_SENSITIVITY;
    // The target holds the in-flight keyboard target plus the mouse delta.
    expect(r.targetLook.yaw).toBeCloseTo(0.5 + dyaw, 12);
    expect(r.targetLook.pitch).toBeCloseTo(0.2 + dpitch, 12);
    // The rendered look moves alpha of the way to the combined target, so the in-flight difference is not discarded.
    expect(r.look.yaw).toBeCloseTo(alpha * (0.5 + dyaw), 12);
    expect(r.look.pitch).toBeCloseTo(alpha * (0.2 + dpitch), 12);
    expect(r.targetLook.yaw - r.look.yaw).toBeCloseTo((1 - alpha) * (0.5 + dyaw), 12);
    expect(r.targetLook.pitch - r.look.pitch).toBeCloseTo((1 - alpha) * (0.2 + dpitch), 12);
  });

  it('walls are never penetrated at the walking speed with dt = DT_MAX', () => {
    const thin: Aabb = { minX: 0, maxX: 0.15, minZ: -5, maxZ: 5 };
    let pos = { x: -0.36, z: 0 };
    let velocity = { x: 0, z: 0 };
    for (let k = 0; k < 40; k++) {
      const r = stepPlayer(
        input({ pos, velocity, look: { yaw: -Math.PI / 2, pitch: 0 }, keys: keys('forward'), colliders: [thin], dt: DT_MAX }),
      );
      pos = r.pos;
      velocity = r.velocity;
      expect(pos.x).toBeLessThanOrEqual(-PLAYER_RADIUS + 1e-9);
    }
  });

  it('never overshoots the look target or the target velocity', () => {
    const target = { yaw: 0.8, pitch: 0.3 };
    let look = { yaw: 0, pitch: 0 };
    let velocity = { x: 0, z: 0 };
    let pos = { x: 0, z: 5 };
    for (let k = 0; k < 120; k++) {
      const r = stepPlayer(input({ pos, look: { yaw: 0, pitch: 0 }, targetLook: target, dt: 1 / 30 }));
      look = stepPlayer(input({ look, targetLook: target, dt: 1 / 30 })).look;
      expect(look.yaw).toBeLessThanOrEqual(0.8 + 1e-12);
      expect(look.pitch).toBeLessThanOrEqual(0.3 + 1e-12);
      const m = stepPlayer(input({ pos, velocity, keys: keys('forward'), dt: 1 / 30 }));
      velocity = m.velocity;
      pos = { x: 0, z: 5 };
      expect(Math.abs(velocity.z)).toBeLessThanOrEqual(WALK_SPEED + 1e-9);
      void r;
    }
  });

  it('accelerates toward walk speed and decelerates to a stop', () => {
    const a = run(60, 0.05, { keys: keys('forward') });
    const b = run(60, 1, { keys: keys('forward') });
    const speedA = Math.hypot(a.velocity.x, a.velocity.z);
    const speedB = Math.hypot(b.velocity.x, b.velocity.z);
    expect(speedA).toBeGreaterThan(0);
    expect(speedA).toBeLessThan(speedB);
    // Release: velocity decays but is still non-zero on the next frame.
    const r1 = stepPlayer(input({ velocity: b.velocity, dt: 1 / 60 }));
    expect(Math.hypot(r1.velocity.x, r1.velocity.z)).toBeGreaterThan(0);
    expect(Math.hypot(r1.velocity.x, r1.velocity.z)).toBeLessThan(speedB);
    let v = b.velocity;
    let pos = b.pos;
    for (let k = 0; k < 120; k++) {
      const r = stepPlayer(input({ pos, velocity: v, dt: 1 / 60 }));
      v = r.velocity;
      pos = r.pos;
    }
    expect(v).toEqual({ x: 0, z: 0 });
  });

  it('gives nearly the same result at 30, 60 and 144 fps', () => {
    const over = { keys: keys('forward', 'yawLeft') };
    const r30 = run(30, 1, over);
    const r60 = run(60, 1, over);
    const r144 = run(144, 1, over);
    for (const r of [r30, r144]) {
      expect(Math.abs(r.look.yaw - r60.look.yaw)).toBeLessThan(0.02);
      expect(Math.abs(r.pos.z - r60.pos.z)).toBeLessThan(0.1);
    }
  });

  it('never penetrates a wall and zeroes the into-wall velocity', () => {
    const wall: Aabb = { minX: -5, maxX: 5, minZ: -1.0, maxZ: -0.5 };
    let pos = { x: 0, z: 0 };
    let velocity = { x: 0, z: 0 };
    for (let k = 0; k < 120; k++) {
      const r = stepPlayer(input({ pos, velocity, keys: keys('forward'), colliders: [wall], dt: 1 / 60 }));
      pos = r.pos;
      velocity = r.velocity;
      expect(pos.z).toBeGreaterThanOrEqual(-0.5 + PLAYER_RADIUS - 1e-9);
    }
    expect(velocity.z).toBeGreaterThanOrEqual(-1e-9);
  });

  it('keeps the player inside the bounds', () => {
    const r = run(60, 10, { keys: keys('forward') });
    expect(r.pos.z).toBeGreaterThanOrEqual(BOUNDS.minZ);
    expect(r.velocity.z).toBeCloseTo(0, 9);
  });

  it('reducedMotion reproduces the instantaneous result', () => {
    const r = stepPlayer(input({ reducedMotion: true, targetLook: { yaw: 0, pitch: 0 }, keys: keys('forward', 'yawLeft'), mouseDelta: { x: 10, y: 5 } }));
    expect(r.look).toEqual(r.targetLook);
    expect(r.look.yaw).toBeGreaterThan(0);
    const stopped = stepPlayer(input({ reducedMotion: true, velocity: { x: 0, z: -WALK_SPEED } }));
    expect(stopped.velocity).toEqual({ x: 0, z: 0 });
    expect(stopped.pos).toEqual({ x: 0, z: 0 });
    const moved = stepPlayer(input({ reducedMotion: true, keys: keys('forward') }));
    expect(moved.pos.z).toBeCloseTo(-WALK_SPEED * 0.05, 9);
  });

  it('inspecting freezes immediately with zero velocity and keeps the rendered look (no snap to the target)', () => {
    const r = stepPlayer(
      input({
        mode: 'inspecting',
        look: { yaw: 0.1, pitch: 0 },
        targetLook: { yaw: 0.5, pitch: 0.2 },
        velocity: { x: 1, z: 1 },
        keys: keys('forward'),
      }),
    );
    expect(r.velocity).toEqual({ x: 0, z: 0 });
    expect(r.look).toEqual({ yaw: 0.1, pitch: 0 });
    expect(r.targetLook).toEqual({ yaw: 0.1, pitch: 0 });
    expect(r.pos).toEqual({ x: 0, z: 0 });
  });

  it('snap (cleared input) zeroes velocity and starts the look on the target', () => {
    const r = stepPlayer(input({ snap: true, look: { yaw: 0, pitch: 0 }, targetLook: { yaw: 0.5, pitch: 0 }, velocity: { x: 1, z: 1 } }));
    expect(r.velocity).toEqual({ x: 0, z: 0 });
    expect(r.look.yaw).toBeCloseTo(0.5, 12);
    expect(r.pos).toEqual({ x: 0, z: 0 });
  });

  it('keeps pitch clamped and yaw wrapped while smoothing', () => {
    const limit = (PITCH_LIMIT_DEG * Math.PI) / 180;
    let look = { yaw: 3, pitch: 0 };
    let targetLook = { yaw: 3, pitch: 0 };
    for (let k = 0; k < 200; k++) {
      const r = stepPlayer(input({ look, targetLook, keys: keys('yawLeft', 'pitchUp'), dt: 1 / 60 }));
      look = r.look;
      targetLook = r.targetLook;
      expect(Math.abs(look.pitch)).toBeLessThanOrEqual(limit + 1e-9);
      expect(Math.abs(look.yaw)).toBeLessThanOrEqual(Math.PI + 1e-9);
      expect(Number.isFinite(look.yaw)).toBe(true);
    }
    void L;
  });
});

describe('stepPlayerInto', () => {
  const WALL: Aabb = { minX: 0.5, maxX: 1, minZ: -5, maxZ: 5 };

  function scenarios(): Array<[string, PlayerStepInput]> {
    const moving = { velocity: { x: 0.4, z: -0.9 }, look: { yaw: 0.7, pitch: -0.2 }, targetLook: { yaw: 1.1, pitch: 0.3 } };
    return [
      ['idle', input({ pos: { x: 1, z: 2 }, look: { yaw: 0.3, pitch: 0.1 } })],
      ['idle with residual velocity', input({ velocity: { x: 0.8, z: 0.2 } })],
      ['walk', input({ keys: keys('forward', 'right'), ...moving })],
      ['walk into a wall', input({ keys: keys('right'), pos: { x: 0.2, z: 0 }, colliders: [WALL], velocity: { x: 2, z: 0 } })],
      ['keyboard look', input({ keys: keys('yawLeft', 'pitchUp'), ...moving })],
      ['mouse look', input({ mouseDelta: { x: 14, y: -9 }, ...moving })],
      ['snap', input({ snap: true, keys: keys('forward'), ...moving })],
      ['inspecting', input({ mode: 'inspecting', keys: keys('forward', 'yawLeft'), mouseDelta: { x: 5, y: 5 }, ...moving })],
      ['reduced motion walk', input({ reducedMotion: true, keys: keys('forward', 'left'), ...moving })],
      ['reduced motion look', input({ reducedMotion: true, keys: keys('yawRight'), mouseDelta: { x: 3, y: 2 }, ...moving })],
    ];
  }

  function dirty(): PlayerStepBuffers {
    return { pos: { x: 99, z: -99 }, look: { yaw: 9, pitch: 9 }, targetLook: { yaw: -9, pitch: -9 }, velocity: { x: 7, z: 7 } };
  }

  for (const [name] of scenarios()) {
    it(`deep-equals stepPlayer: ${name}`, () => {
      const pick = () => scenarios().find(([n]) => n === name)![1];
      const expected = stepPlayer(pick());
      const out = dirty();
      stepPlayerInto(pick(), out);
      expect(out).toEqual(expected);
    });

    it(`is safe when out aliases the input objects: ${name}`, () => {
      const pick = () => scenarios().find(([n]) => n === name)![1];
      const expected = stepPlayer(pick());
      const i = pick();
      // Give every optional aliased field an object so each can be shared with `out`.
      const targetLook = i.targetLook ?? { yaw: i.look.yaw, pitch: i.look.pitch };
      const velocity = i.velocity ?? { x: 0, z: 0 };
      const aliasedInput: PlayerStepInput = { ...i, targetLook, velocity };
      const expectedAliased = stepPlayer({ ...pick(), targetLook: { ...targetLook }, velocity: { ...velocity } });
      const out: PlayerStepBuffers = { pos: i.pos, look: i.look, targetLook, velocity };
      stepPlayerInto(aliasedInput, out);
      expect(out).toEqual(expectedAliased);
      // When the scenario already supplied every optional field, it must also match the plain expected result.
      if (i.targetLook !== undefined && i.velocity !== undefined) expect(out).toEqual(expected);
    });
  }

  it('never replaces the buffer objects', () => {
    const out = dirty();
    const { pos, look, targetLook, velocity } = out;
    for (const [, i] of scenarios()) stepPlayerInto(i, out);
    expect(out.pos).toBe(pos);
    expect(out.look).toBe(look);
    expect(out.targetLook).toBe(targetLook);
    expect(out.velocity).toBe(velocity);
  });

  it('reuses the same buffers across frames like repeated stepPlayer calls', () => {
    const out = dirty();
    let ref = stepPlayer(input({ keys: keys('forward') }));
    stepPlayerInto(input({ keys: keys('forward') }), out);
    for (let n = 0; n < 30; n++) {
      const next = { keys: keys('forward', 'yawLeft'), mouseDelta: { x: 2, y: 1 } };
      ref = stepPlayer(input({ ...next, pos: ref.pos, look: ref.look, targetLook: ref.targetLook, velocity: ref.velocity }));
      stepPlayerInto(input({ ...next, pos: out.pos, look: out.look, targetLook: out.targetLook, velocity: out.velocity }), out);
    }
    expect(out).toEqual(ref);
  });
});
