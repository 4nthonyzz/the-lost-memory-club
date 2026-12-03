// Differential tests: the allocation-free selectInteractionTargetAll / segmentIntersectsAabb must return exactly what
// the original (allocating) implementation returned. The reference below is a frozen copy of that implementation.
// Feature: arcade-input-and-frame-pacing, task 10.2 (Requirement 7.6).
import { describe, expect, it } from 'vitest';
import { INTERACTION_CONE_DEG, INTERACTION_RANGE } from './constants';
import { COLLECTIBLE_CONE_DEG, COLLECTIBLE_RANGE_M, segmentIntersectsAabb, selectInteractionTargetAll } from './targeting';
import { INTERACTABLE_DEFS, STATION_DEFS, TARGETING_OCCLUDERS } from '../layout/roomLayout';
import type { Aabb, FriendTargetDef, InteractableDef, InteractionTarget, StationDef, Vec2 } from '../worldTypes';

// ---- Frozen reference (original implementation, do not "improve") ----
const EPS = 1e-9;
const MAX_WIDENED_CONE_DEG = 70;

function refSameBox(a: Aabb, b: Aabb): boolean {
  return a === b || (a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ);
}

function refSegmentIntersectsAabb(a: Vec2, b: Vec2, box: Aabb): boolean {
  let tMin = 0;
  let tMax = 1;
  const axes: Array<[number, number, number, number]> = [
    [a.x, b.x - a.x, box.minX, box.maxX],
    [a.z, b.z - a.z, box.minZ, box.maxZ],
  ];
  for (const [origin, delta, lo, hi] of axes) {
    if (delta === 0) {
      if (origin < lo || origin > hi) return false;
      continue;
    }
    let t1 = (lo - origin) / delta;
    let t2 = (hi - origin) / delta;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  return true;
}

function refSelect(
  pos: Vec2,
  yaw: number,
  stations: readonly StationDef[],
  props: readonly InteractableDef[],
  colliders: readonly Aabb[],
  coneDeg: number = INTERACTION_CONE_DEG,
  memoryShifted = false,
  friends: readonly FriendTargetDef[] = [],
): InteractionTarget | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const distanceIfEligible = (anchor: Vec2, range: number, own: Aabb | undefined, localConeDeg = coneDeg, halfWidth = 0): number | null => {
    const dx = anchor.x - pos.x;
    const dz = anchor.z - pos.z;
    const dist = Math.hypot(dx, dz);
    if (!(dist - halfWidth <= range + EPS)) return null;
    if (dist > EPS) {
      const widened = halfWidth > 0 ? Math.min(localConeDeg + (Math.atan(halfWidth / dist) * 180) / Math.PI, MAX_WIDENED_CONE_DEG) : localConeDeg;
      const cosAngle = (fx * dx + fz * dz) / dist;
      if (cosAngle < Math.cos((Math.max(widened, localConeDeg) * Math.PI) / 180) - EPS) return null;
    }
    for (const box of colliders) {
      if (own && refSameBox(box, own)) continue;
      if (refSegmentIntersectsAabb(pos, anchor, box)) return null;
    }
    return dist;
  };
  let best: InteractionTarget | null = null;
  let bestDist = Infinity;
  for (const station of stations) {
    const d = distanceIfEligible(station.anchor, INTERACTION_RANGE, station.collider);
    if (d !== null && d < bestDist) {
      bestDist = d;
      best = { type: 'station', station };
    }
  }
  const orderedProps = [...props].sort((a, b) => ((a.kind === 'token' || a.kind === 'tape' || a.kind === 'box' ? -1 : 0) - (b.kind === 'token' || b.kind === 'tape' || b.kind === 'box' ? -1 : 0)));
  let nearestLampDist = Infinity;
  for (const prop of props) {
    if (prop.kind !== 'lamp') continue;
    const dl = distanceIfEligible(prop.anchor, prop.range, prop.collider, prop.coneDeg ?? coneDeg, prop.halfWidth);
    if (dl !== null && dl < nearestLampDist) nearestLampDist = dl;
  }
  for (const prop of orderedProps) {
    if (prop.requiresShift && !memoryShifted) continue;
    const isCollectible = prop.kind === 'token' || prop.kind === 'tape' || prop.kind === 'box';
    const effectiveRange = isCollectible ? Math.min(prop.range, COLLECTIBLE_RANGE_M) : prop.range;
    const effectiveCone = isCollectible ? Math.min(prop.coneDeg ?? coneDeg, COLLECTIBLE_CONE_DEG) : (prop.coneDeg ?? coneDeg);
    const d = distanceIfEligible(prop.anchor, effectiveRange, prop.collider, effectiveCone, prop.halfWidth);
    if (d === null) continue;
    if (isCollectible) {
      if (d > nearestLampDist) continue;
      bestDist = -1;
      best = { type: 'prop', prop };
      break;
    }
    if (d < bestDist) {
      bestDist = d;
      best = { type: 'prop', prop };
    }
  }
  if (best === null) {
    for (const friend of friends) {
      const d = distanceIfEligible(friend.anchor, INTERACTION_RANGE, friend.collider);
      if (d !== null && d < bestDist) {
        bestDist = d;
        best = { type: 'friend', friend };
      }
    }
  }
  return best;
}

// ---- Seeded generators ----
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

/** Same target means the same variant and the same underlying definition (result object identity is not part of the contract). */
function describeTarget(t: InteractionTarget | null): [string, unknown] | null {
  if (t === null) return null;
  return t.type === 'station' ? ['station', t.station] : t.type === 'prop' ? ['prop', t.prop] : ['friend', t.friend];
}

function expectSame(actual: InteractionTarget | null, expected: InteractionTarget | null): void {
  const a = describeTarget(actual);
  const e = describeTarget(expected);
  if (e === null) {
    expect(a).toBeNull();
    return;
  }
  expect(a).not.toBeNull();
  expect(a![0]).toBe(e[0]);
  expect(a![1]).toBe(e[1]);
}

const KINDS: InteractableDef['kind'][] = ['lamp', 'manual', 'note', 'turntable', 'search', 'token', 'tape', 'box'];

/** Coordinates snapped to a 0.5 m grid half the time, so axis-aligned (delta === 0) segments occur. */
function coord(rnd: () => number, lo: number, hi: number): number {
  const v = lo + rnd() * (hi - lo);
  return rnd() < 0.5 ? Math.round(v * 2) / 2 : v;
}

function randomBox(rnd: () => number): Aabb {
  const x = coord(rnd, -6, 6);
  const z = coord(rnd, -6, 6);
  return { minX: x, maxX: x + 0.2 + rnd() * 1.5, minZ: z, maxZ: z + 0.2 + rnd() * 1.5 };
}

function randomScene(rnd: () => number) {
  const colliders: Aabb[] = [];
  for (let i = 0, n = Math.floor(rnd() * 8); i < n; i++) colliders.push(randomBox(rnd));
  const pick = (): Aabb | undefined => (rnd() < 0.4 && colliders.length > 0 ? colliders[Math.floor(rnd() * colliders.length)] : undefined);
  const stations: StationDef[] = [];
  for (let i = 0, n = Math.floor(rnd() * 4); i < n; i++) {
    stations.push({ id: rnd() < 0.5 ? 'vhs' : 'arcade', anchor: { x: coord(rnd, -5, 5), z: coord(rnd, -5, 5) }, collider: pick() ?? randomBox(rnd) });
  }
  const props: InteractableDef[] = [];
  for (let i = 0, n = Math.floor(rnd() * 9); i < n; i++) {
    props.push({
      id: 'desk-lamp-left',
      kind: KINDS[Math.floor(rnd() * KINDS.length)],
      anchor: { x: coord(rnd, -5, 5), z: coord(rnd, -5, 5) },
      collider: pick(),
      range: 0.8 + rnd() * 2.5,
      coneDeg: rnd() < 0.4 ? 20 + rnd() * 60 : undefined,
      halfWidth: rnd() < 0.4 ? rnd() * 1.2 : undefined,
      requiresShift: rnd() < 0.2 ? true : undefined,
    });
  }
  const friends: FriendTargetDef[] = [];
  for (let i = 0, n = Math.floor(rnd() * 4); i < n; i++) {
    friends.push({ id: (['maya', 'leo', 'sam'] as const)[i % 3], anchor: { x: coord(rnd, -5, 5), z: coord(rnd, -5, 5) }, collider: pick() ?? randomBox(rnd) });
  }
  return { colliders, stations, props, friends };
}

describe('targeting differential vs frozen original implementation', () => {
  it('segmentIntersectsAabb matches the original over seeded segments (incl. axis-aligned)', () => {
    const seed = 0x7a11;
    console.info(`targeting differential segment seed=${seed}`);
    const rnd = mulberry32(seed);
    for (let i = 0; i < 3000; i++) {
      const box = randomBox(rnd);
      const a = { x: coord(rnd, -7, 7), z: coord(rnd, -7, 7) };
      const b = rnd() < 0.15 ? { x: a.x, z: coord(rnd, -7, 7) } : rnd() < 0.15 ? { x: coord(rnd, -7, 7), z: a.z } : { x: coord(rnd, -7, 7), z: coord(rnd, -7, 7) };
      expect(segmentIntersectsAabb(a, b, box)).toBe(refSegmentIntersectsAabb(a, b, box));
    }
  });

  it('selectInteractionTargetAll matches the original on random scenes', () => {
    const seed = 0x51ce;
    console.info(`targeting differential random-scene seed=${seed}`);
    const rnd = mulberry32(seed);
    let nonNull = 0;
    for (let s = 0; s < 400; s++) {
      const scene = randomScene(rnd);
      for (let k = 0; k < 8; k++) {
        const pos = { x: coord(rnd, -5, 5), z: coord(rnd, -5, 5) };
        const yaw = (rnd() - 0.5) * 2 * Math.PI * 1.5;
        const shifted = rnd() < 0.5;
        const cone = rnd() < 0.3 ? undefined : 20 + rnd() * 60;
        const withFriends = rnd() < 0.6;
        const expected = refSelect(pos, yaw, scene.stations, scene.props, scene.colliders, cone, shifted, withFriends ? scene.friends : undefined);
        const actual = selectInteractionTargetAll(pos, yaw, scene.stations, scene.props, scene.colliders, cone, shifted, withFriends ? scene.friends : undefined);
        expectSame(actual, expected);
        if (expected) nonNull++;
      }
    }
    // Guard against a vacuous test: a decent share of cases must select something.
    expect(nonNull).toBeGreaterThan(300);
  });

  it('matches the original on the real room layout, with and without Memory_Shift and friends', () => {
    const seed = 0xa5c1;
    console.info(`targeting differential layout seed=${seed}`);
    const rnd = mulberry32(seed);
    const friends: FriendTargetDef[] = [
      { id: 'maya', anchor: { x: 1, z: 1 }, collider: { minX: 0.6, maxX: 1.4, minZ: 0.6, maxZ: 1.4 } },
      { id: 'leo', anchor: { x: -1.5, z: 0.5 }, collider: { minX: -1.9, maxX: -1.1, minZ: 0.1, maxZ: 0.9 } },
    ];
    let nonNull = 0;
    for (let i = 0; i < 3000; i++) {
      const pos = { x: coord(rnd, -4, 4), z: coord(rnd, -4, 4) };
      const yaw = rnd() * 2 * Math.PI;
      const shifted = rnd() < 0.5;
      const f = rnd() < 0.5 ? friends : undefined;
      const expected = refSelect(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, shifted, f);
      const actual = selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, shifted, f);
      expectSame(actual, expected);
      if (expected) nonNull++;
    }
    expect(nonNull).toBeGreaterThan(50);
  });

  it('returns the same cached result object for the same winner across calls (no per-call result allocation)', () => {
    const rnd = mulberry32(0x1234);
    let compared = 0;
    for (let i = 0; i < 500 && compared < 20; i++) {
      const pos = { x: coord(rnd, -4, 4), z: coord(rnd, -4, 4) };
      const yaw = rnd() * 2 * Math.PI;
      const a = selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true, undefined);
      const b = selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true, undefined);
      if (a) {
        expect(b).toBe(a);
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(0);
  });
});
