// Feature: gameplay-polish. Properties 1 and 2 (seeded sampling; fast-check is not installed).
import { describe, expect, it } from 'vitest';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM, STATION_DEFS } from '../layout/roomLayout';
import type { Aabb, InteractableDef, StationDef, Vec2 } from '../worldTypes';
import { clampToBounds, overlapsAny, relocateToValid, resolveAll, resolveCircleAabb } from './collision';
import { PLAYER_RADIUS } from './constants';
import { initialModeState, reduceMode, type ModeEvent, type ModeResult, type ModeState } from './inputMode';
import type { HeldKeys } from './inputState';
import type { Look } from './look';
import { stepPlayer } from './playerStep';

/** Deterministic PRNG (mulberry32) so every run samples the same poses. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NO_KEYS: HeldKeys = { roles: new Set() };
const ZERO_MOUSE = { x: 0, y: 0 };

type Subject =
  | { label: string; kind: 'station'; anchor: Vec2; def: StationDef }
  | { label: string; kind: 'prop'; anchor: Vec2; def: InteractableDef };

const SUBJECTS: Subject[] = [
  ...STATION_DEFS.map((def, n): Subject => ({ label: `station:${def.id}#${n}`, kind: 'station', anchor: def.anchor, def })),
  ...INTERACTABLE_DEFS.map((def): Subject => ({ label: `prop:${def.kind}:${def.id}`, kind: 'prop', anchor: def.anchor, def })),
];

function keyDown(subject: Subject, key: 'E' | 'F'): ModeEvent {
  const isCollectible = subject.kind === 'prop' && ['token', 'tape', 'box'].includes(subject.def.kind);
  return {
    type: 'KEY_DOWN',
    role: key === 'E' ? 'interact' : 'collect',
    code: key === 'E' ? 'KeyE' : 'KeyF',
    repeat: false,
    accepted: true,
    hasTarget: true,
    targetKind: subject.kind,
    targetPropId: subject.kind === 'prop' ? subject.def.id : null,
    targetIsCollectible: isCollectible,
    targetIsVhsStation: subject.kind === 'station' && subject.def.id === 'vhs',
    cardOpen: false,
  };
}

/** A walkable pose near the subject's anchor, so the pose is arbitrary but realistic. */
function samplePose(rand: () => number, anchor: Vec2): { pos: Vec2; look: Look; targetLook: Look } {
  const bearing = rand() * Math.PI * 2;
  const dist = 0.5 + rand() * 1.5;
  const raw = { x: anchor.x + Math.cos(bearing) * dist, z: anchor.z + Math.sin(bearing) * dist };
  const pos = relocateToValid(raw, PLAYER_RADIUS, COLLIDERS, ROOM.bounds, ROOM.start);
  const look: Look = { yaw: (rand() * 2 - 1) * Math.PI * 0.99, pitch: (rand() * 2 - 1) * 0.8 };
  // An in-flight keyboard-look delta between rendered and target look (the old snap source).
  const targetLook: Look = { yaw: look.yaw + (rand() * 2 - 1) * 0.3, pitch: Math.max(-1, Math.min(1, look.pitch + (rand() * 2 - 1) * 0.2)) };
  return { pos, look, targetLook };
}

function posKey(p: Vec2): string {
  return `${p.x},${p.z}`;
}
function lookKey(l: Look): string {
  return `${l.yaw},${l.pitch}`;
}

describe('Property 1: interaction never moves the player or changes the rendered look', () => {
  /**
   * **Validates: Requirements 1.1, 1.2, 1.3**
   */
  it('keeps (x, z) and the rendered look identical across open, inspecting frames and close, for every interactable and both keys', () => {
    const rand = rng(0x1badf00d);
    const violations: string[] = [];
    let inspectingRuns = 0;
    let inWorldRuns = 0;

    for (const subject of SUBJECTS) {
      for (const key of ['E', 'F'] as const) {
        for (let sample = 0; sample < 25; sample++) {
          const { pos, look, targetLook } = samplePose(rand, subject.anchor);
          const tag = `${subject.label} ${key} #${sample} pos=${posKey(pos)} look=${lookKey(look)}`;
          const frame = (mode: 'active' | 'inspecting' | 'capturePending', p: Vec2, l: Look, t: Look, snap = false) =>
            stepPlayer({ pos: p, look: l, targetLook: t, velocity: { x: 0, z: 0 }, snap, keys: NO_KEYS, mouseDelta: ZERO_MOUSE, dt: 1 / 60, mode, colliders: COLLIDERS, bounds: ROOM.bounds });

          // Start with the world active and pointer locked (inputEnabled supplied, as in the App).
          const start: ModeState = { ...initialModeState(true), mode: 'active', pointerLocked: true };
          const opened: ModeResult = reduceMode(start, keyDown(subject, key));

          const acts = opened.effects.some((e) => e.type === 'CALL_ON_INSPECT');
          if (!acts) {
            // In-world interaction (note, lamp, turntable, pickup) or an inert key: no mode change, no snap.
            inWorldRuns++;
            if (opened.state.mode !== 'active') violations.push(`${tag}: in-world interaction changed the mode to ${opened.state.mode}`);
            if (opened.effects.some((e) => e.type === 'CLEAR_INPUT' || e.type === 'RELEASE_POINTER_LOCK')) violations.push(`${tag}: in-world interaction cleared input or released the lock`);
            const r = frame('active', pos, look, look);
            if (posKey(r.pos) !== posKey(pos)) violations.push(`${tag}: in-world frame moved the player to ${posKey(r.pos)}`);
            if (lookKey(r.look) !== lookKey(look)) violations.push(`${tag}: in-world frame changed the look to ${lookKey(r.look)}`);
            continue;
          }

          // Station panel: App then reports inputEnabled=false, which puts the world into 'inspecting'.
          inspectingRuns++;
          const inspecting = reduceMode(opened.state, { type: 'EXTERNAL_ENABLED', value: false });
          if (inspecting.state.mode !== 'inspecting') violations.push(`${tag}: panel did not enter inspecting`);

          let p = pos;
          let l = look;
          let t = targetLook;
          for (let n = 0; n < 5; n++) {
            const r = frame('inspecting', p, l, t);
            p = r.pos;
            l = r.look;
            t = r.targetLook;
            if (posKey(p) !== posKey(pos)) violations.push(`${tag}: inspecting frame ${n} moved the player to ${posKey(p)}`);
            if (lookKey(l) !== lookKey(look)) violations.push(`${tag}: inspecting frame ${n} changed the rendered look to ${lookKey(l)}`);
          }

          // Close: the App re-enables input; the rig sees the clear epoch (snap) on its first frame.
          const closed = reduceMode(inspecting.state, { type: 'EXTERNAL_ENABLED', value: true });
          if (!closed.effects.some((e) => e.type === 'CLEAR_INPUT')) violations.push(`${tag}: close did not clear input`);
          const first = frame('capturePending', p, l, t, true);
          if (posKey(first.pos) !== posKey(pos)) violations.push(`${tag}: close moved the player to ${posKey(first.pos)}`);
          if (lookKey(first.look) !== lookKey(look)) violations.push(`${tag}: close changed the rendered look to ${lookKey(first.look)}`);
        }
      }
    }

    expect(inspectingRuns).toBeGreaterThan(0);
    expect(inWorldRuns).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  }, 30000);
});

describe('Property 2: push-out on close only resolves an actual overlap, and is minimal', () => {
  /**
   * **Validates: Requirements 1.4, 1.5**
   */
  it('is a bit-exact no-op away from every collider and a minimal push-out when overlapping', () => {
    const rand = rng(0xc0ffee);
    const violations: string[] = [];
    let clear = 0;
    let overlapping = 0;
    const b = ROOM.bounds;

    for (let n = 0; n < 4000; n++) {
      const p: Vec2 = {
        x: b.minX + PLAYER_RADIUS + rand() * (b.maxX - b.minX - 2 * PLAYER_RADIUS),
        z: b.minZ + PLAYER_RADIUS + rand() * (b.maxZ - b.minZ - 2 * PLAYER_RADIUS),
      };
      const tag = `p=${posKey(p)}`;
      if (!overlapsAny(p, PLAYER_RADIUS, COLLIDERS)) {
        clear++;
        if (resolveAll(p, PLAYER_RADIUS, COLLIDERS) !== p) violations.push(`${tag}: resolveAll moved a clear pose`);
        if (clampToBounds(p, PLAYER_RADIUS, b) !== p) violations.push(`${tag}: clampToBounds moved an in-bounds pose`);
        if (posKey(relocateToValid(p, PLAYER_RADIUS, COLLIDERS, b, ROOM.start)) !== posKey(p)) violations.push(`${tag}: relocateToValid moved a clear pose`);
        for (const box of COLLIDERS) {
          if (resolveCircleAabb(p, PLAYER_RADIUS, box) !== p) violations.push(`${tag}: a box moved a clear pose`);
        }
      } else {
        overlapping++;
        const out = relocateToValid(p, PLAYER_RADIUS, COLLIDERS, b, ROOM.start);
        if (overlapsAny(out, PLAYER_RADIUS, COLLIDERS)) violations.push(`${tag}: relocated pose still overlaps`);
      }
    }

    // Minimality against a single box: push to the nearest boundary point, never further.
    const boxes: Aabb[] = [...COLLIDERS];
    for (const box of boxes) {
      for (let n = 0; n < 60; n++) {
        const p: Vec2 = {
          x: box.minX - PLAYER_RADIUS + rand() * (box.maxX - box.minX + 2 * PLAYER_RADIUS),
          z: box.minZ - PLAYER_RADIUS + rand() * (box.maxZ - box.minZ + 2 * PLAYER_RADIUS),
        };
        const out = resolveCircleAabb(p, PLAYER_RADIUS, box);
        if (out === p) continue;
        const cx = Math.min(Math.max(p.x, box.minX), box.maxX);
        const cz = Math.min(Math.max(p.z, box.minZ), box.maxZ);
        const d = Math.hypot(p.x - cx, p.z - cz);
        const moved = Math.hypot(out.x - p.x, out.z - p.z);
        const bound =
          d === 0
            ? Math.min(p.x - box.minX, box.maxX - p.x, p.z - box.minZ, box.maxZ - p.z) + PLAYER_RADIUS
            : PLAYER_RADIUS - d;
        if (moved > bound + 1e-9) violations.push(`box ${JSON.stringify(box)} p=${posKey(p)}: moved ${moved} > minimal ${bound}`);
        if (resolveCircleAabb(out, PLAYER_RADIUS, box) !== out && Math.hypot(out.x - p.x, out.z - p.z) > 1e-6 + bound) {
          violations.push(`box ${JSON.stringify(box)} p=${posKey(p)}: result still overlaps`);
        }
      }
    }

    expect(clear).toBeGreaterThan(0);
    expect(overlapping).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  }, 30000);
});
