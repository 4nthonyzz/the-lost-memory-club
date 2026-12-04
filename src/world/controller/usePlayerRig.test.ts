// @vitest-environment jsdom
// arcade-input-and-frame-pacing 9.2 (Requirements 6.12, 7.1, 7.2): usePlayerRig reuses the same pos / look / targetLook /
// velocity objects and the same mouse-delta buffer for every frame, and never rolls the camera.
// @react-three/fiber is mocked so the useFrame callback can be driven by hand. stepPlayerInto is wrapped (real implementation)
// only to record which objects the rig hands to it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import type { HeldKeys, KeyRole } from '../logic/inputState';
import type { InputMode } from '../logic/inputMode';
import type { MouseDelta } from './usePointerLock';

type FrameCb = (state: { camera: unknown }, delta: number) => void;

const h = vi.hoisted(() => ({
  frame: null as null | ((state: { camera: unknown }, delta: number) => void),
  outs: [] as unknown[],
  inputMouse: [] as unknown[],
}));

vi.mock('@react-three/fiber', () => ({
  useFrame: (cb: FrameCb) => {
    h.frame = cb;
  },
  useThree: () => ({}),
}));
vi.mock('../logic/playerStep', async (importActual) => {
  const actual = await importActual<typeof import('../logic/playerStep')>();
  return {
    ...actual,
    stepPlayerInto: (i: Parameters<typeof actual.stepPlayerInto>[0], out: Parameters<typeof actual.stepPlayerInto>[1]) => {
      h.outs.push(out);
      h.inputMouse.push(i.mouseDelta);
      actual.stepPlayerInto(i, out);
    },
  };
});

import { usePlayerRig } from './usePlayerRig';
import { stepPlayerInto } from '../logic/playerStep';
import { DT_MAX, WALK_SPEED } from '../logic/constants';

/** mulberry32 PRNG, same as interactionStability.test.ts. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROLES: readonly KeyRole[] = ['forward', 'backward', 'left', 'right', 'yawLeft', 'yawRight', 'pitchUp', 'pitchDown', 'jump'];
const MODES: readonly InputMode[] = ['active', 'active', 'active', 'capturePending', 'inspecting'];

function makeCamera() {
  const camera = {
    position: { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } },
    rotation: { order: 'XYZ', x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } },
  };
  return camera;
}

afterEach(() => {
  cleanup();
  h.frame = null;
  h.outs = [];
  h.inputMouse = [];
});

describe('usePlayerRig resume after a station pause (task 11.2, Requirements 8.5, 8.6)', () => {
  function mountRig() {
    const heldKeysRef: { current: HeldKeys } = { current: { roles: new Set<KeyRole>() } };
    const clearEpochRef = { current: 0 };
    let mode: InputMode = 'active';
    let nextDelta = { x: 0, y: 0 };
    renderHook(() =>
      usePlayerRig({
        heldKeysRef,
        clearEpochRef,
        getMode: () => mode,
        readMouseDeltaInto: (out) => {
          out.x = nextDelta.x;
          out.y = nextDelta.y;
          return out;
        },
      }),
    );
    return {
      heldKeysRef,
      clearEpochRef,
      setMode: (m: InputMode) => {
        mode = m;
      },
      setDelta: (x: number, y: number) => {
        nextDelta = { x, y };
      },
    };
  }

  it('the first frame after a long pause moves at most DT_MAX worth and snaps the look with zero velocity', () => {
    const rig = mountRig();
    const camera = makeCamera();

    // Build up a lagging rendered look and a nonzero velocity while the world is active.
    rig.heldKeysRef.current = { roles: new Set<KeyRole>(['forward']) };
    rig.setDelta(60, -40);
    for (let n = 0; n < 3; n++) h.frame!({ camera }, 0.016);
    rig.setDelta(0, 0);
    const buffers = h.outs[0] as { pos: { x: number; z: number }; look: { yaw: number; pitch: number }; targetLook: { yaw: number; pitch: number }; velocity: { x: number; z: number } };
    rig.setDelta(60, -40);
    h.frame!({ camera }, 0.016);
    rig.setDelta(0, 0);
    expect(buffers.velocity.x !== 0 || buffers.velocity.z !== 0).toBe(true);
    expect(buffers.look.yaw !== buffers.targetLook.yaw || buffers.look.pitch !== buffers.targetLook.pitch).toBe(true);

    // Station panel opens: the world freezes (frameloop demand, no frames), then resumes after a long wall-clock gap.
    rig.setMode('inspecting');
    h.frame!({ camera }, 0.016);
    const before = { x: buffers.pos.x, z: buffers.pos.z };
    rig.setMode('active');
    rig.clearEpochRef.current += 1; // CLEAR_INPUT on resume
    rig.heldKeysRef.current = { roles: new Set<KeyRole>(['forward']) }; // even a held key cannot make a big jump
    const PAUSE_DT = 30;
    h.frame!({ camera }, PAUSE_DT);

    expect(buffers.look.yaw).toBe(buffers.targetLook.yaw);
    expect(buffers.look.pitch).toBe(buffers.targetLook.pitch);
    const moved = Math.hypot(buffers.pos.x - before.x, buffers.pos.z - before.z);
    expect(moved).toBeLessThanOrEqual(WALK_SPEED * DT_MAX + 1e-9);
    // Velocity starts from zero (snap) and one frame accelerates by at most WALK_SPEED.
    expect(Math.hypot(buffers.velocity.x, buffers.velocity.z)).toBeLessThanOrEqual(WALK_SPEED + 1e-9);
    expect(camera.rotation.z).toBe(0);
  });

  it('a resume frame with no held keys leaves velocity exactly zero and the position unchanged', () => {
    const rig = mountRig();
    const camera = makeCamera();
    rig.heldKeysRef.current = { roles: new Set<KeyRole>(['forward']) };
    rig.setDelta(50, 30);
    for (let n = 0; n < 4; n++) h.frame!({ camera }, 0.016);
    rig.setDelta(0, 0);
    const buffers = h.outs[0] as { pos: { x: number; z: number }; look: { yaw: number; pitch: number }; targetLook: { yaw: number; pitch: number }; velocity: { x: number; z: number } };
    rig.setMode('inspecting');
    h.frame!({ camera }, 5);
    const before = { x: buffers.pos.x, z: buffers.pos.z };
    expect(buffers.velocity).toEqual({ x: 0, z: 0 });
    rig.setMode('active');
    rig.clearEpochRef.current += 1;
    rig.heldKeysRef.current = { roles: new Set<KeyRole>() };
    h.frame!({ camera }, 5);
    expect(buffers.velocity).toEqual({ x: 0, z: 0 });
    expect(buffers.pos).toEqual(before);
    expect(buffers.look).toEqual(buffers.targetLook);
  });
});

describe('stepPlayerInto first frame after a pause uses dt <= DT_MAX (task 11.2, Requirement 8.4)', () => {
  it('any pause-length dt gives the same result as DT_MAX', () => {
    const base = () => ({
      pos: { x: 0, z: 0 },
      look: { yaw: 0.3, pitch: 0.1 },
      targetLook: { yaw: 0.3, pitch: 0.1 },
      velocity: { x: 0, z: 0 },
      snap: true,
      keys: { roles: new Set<KeyRole>(['forward']) } as HeldKeys,
      mouseDelta: { x: 0, y: 0 },
      mode: 'active' as InputMode,
      colliders: [],
      bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
    });
    const run = (dt: number) => {
      const i = { ...base(), dt };
      const out = { pos: { x: 0, z: 0 }, look: { yaw: 0, pitch: 0 }, targetLook: { yaw: 0, pitch: 0 }, velocity: { x: 0, z: 0 } };
      stepPlayerInto(i, out);
      return out;
    };
    const capped = run(DT_MAX);
    for (const dt of [DT_MAX * 2, 1, 30, 3600, Number.MAX_VALUE]) expect(run(dt)).toEqual(capped);
  });
});

describe('usePlayerRig identity stability (Requirements 6.12, 7.1, 7.2)', () => {
  it('reuses the same buffers and never rolls the camera over 600+ seeded frames', () => {
    const seed = 0x9e2;
    const rnd = mulberry32(seed);
    const heldKeysRef: { current: HeldKeys } = { current: { roles: new Set<KeyRole>() } };
    const clearEpochRef = { current: 0 };
    let mode: InputMode = 'active';
    const readCalls: MouseDelta[] = [];
    let nextDelta = { x: 0, y: 0 };

    renderHook(() =>
      usePlayerRig({
        heldKeysRef,
        clearEpochRef,
        getMode: () => mode,
        readMouseDeltaInto: (out) => {
          out.x = nextDelta.x;
          out.y = nextDelta.y;
          readCalls.push(out);
          return out;
        },
      }),
    );
    expect(h.frame, `seed ${seed}`).not.toBeNull();

    const camera = makeCamera();
    const FRAMES = 720;
    for (let n = 0; n < FRAMES; n++) {
      const roles = new Set<KeyRole>();
      for (const r of ROLES) if (rnd() < 0.25) roles.add(r);
      heldKeysRef.current = { roles };
      mode = MODES[Math.floor(rnd() * MODES.length)];
      nextDelta = rnd() < 0.5 ? { x: (rnd() - 0.5) * 80, y: (rnd() - 0.5) * 80 } : { x: 0, y: 0 };
      if (n % 97 === 0) clearEpochRef.current += 1; // occasional snap
      const dt = 0.001 + rnd() * 0.12; // includes values above LOOK_DT_MAX (0.05) and DT_MAX (0.1); this sweep checks identity and no roll, not look values
      h.frame!({ camera }, dt);
      expect(camera.rotation.z, `seed ${seed} frame ${n}`).toBe(0);
      expect(camera.rotation.order).toBe('YXZ');
      expect(Number.isFinite(camera.rotation.x) && Number.isFinite(camera.rotation.y)).toBe(true);
    }

    expect(h.outs.length).toBe(FRAMES);
    const first = h.outs[0] as Record<string, unknown>;
    for (const out of h.outs as Array<Record<string, unknown>>) {
      expect(out).toBe(first);
      expect(out.pos).toBe(first.pos);
      expect(out.look).toBe(first.look);
      expect(out.targetLook).toBe(first.targetLook);
      expect(out.velocity).toBe(first.velocity);
    }

    // The mouse reader always receives one persistent buffer, and the step sees that buffer or one persistent zero buffer.
    expect(readCalls.length).toBeGreaterThan(0);
    for (const c of readCalls) expect(c).toBe(readCalls[0]);
    const stepMice = new Set(h.inputMouse);
    expect(stepMice.size).toBeLessThanOrEqual(2);
    expect(stepMice.has(readCalls[0])).toBe(true);
  });
});
