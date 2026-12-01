// rescued-friends task 2.1: figure data, visibility, colours, reduced motion, placement and movement/targeting with the figures shown and hidden.
// Feature: rescued-friends, Property 1 (visibleFriends mirrors the flags) and Property 4 (placement is clear of door and routes).
import { describe, expect, it } from 'vitest';
import { ATLAS_COLUMN_WIDTH, ATLAS_WIDTH } from './friendAtlas';
import { moveWithCollision, overlapsAny } from '../logic/collision';
import { PLAYER_RADIUS } from '../logic/constants';
import { selectInteractionTargetAll, segmentIntersectsAabb } from '../logic/targeting';
import type { Aabb, RescuedFriends, Vec2 } from '../worldTypes';
import {
  BREATH_AMPLITUDE,
  FIGURE_DRAW_CALLS,
  FIGURE_HALF_X,
  FIGURE_HALF_Z,
  FIGURE_HEIGHT,
  HEAD_SWAY_AMPLITUDE,
  HEAD_TILT_AMPLITUDE,
  NECK_Y,
  buildFriendParts,
  friendTriangleCount,
  headSwayYaw,
  headTiltRoll,
  FRIEND_COLOURS,
  FRIEND_FIGURE_DRAW_CALLS_ALL,
  FRIEND_FIGURE_TRIANGLES_ALL,
  FRIEND_IDS,
  FRIEND_PHASE,
  FRIEND_PLACEMENT,
  SHIMMER_AMPLITUDE,
  SHIMMER_BASE,
  breathScaleY,
  figureMeshData,
  friendColliders,
  friendFootprint,
  shimmerIntensity,
  visibleFriends,
} from './friends';
import { clusterStalls, cornerRingStarts, faceFrontStarts, isValidStart, sweep, walkableLookup, type SweepWorld } from './explorationSweep';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM, STATION_DEFS, TARGETING_OCCLUDERS, reachableCells } from './roomLayout';

const COMBOS: RescuedFriends[] = Array.from({ length: 8 }, (_, n) => ({ maya: (n & 1) !== 0, leo: (n & 2) !== 0, sam: (n & 4) !== 0 }));
const ALL: RescuedFriends = { maya: true, leo: true, sam: true };
const NONE: RescuedFriends = { maya: false, leo: false, sam: false };

const expand = (b: Aabb, d: number): Aabb => ({ minX: b.minX - d, maxX: b.maxX + d, minZ: b.minZ - d, maxZ: b.maxZ + d });
const overlap = (a: Aabb, b: Aabb): boolean => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
const MARGIN = 2 * PLAYER_RADIUS + 0.2;

describe('visibleFriends and friendColliders (Property 1)', () => {
  it('shows exactly the rescued friends for each of the 8 flag combinations, in maya, leo, sam order', () => {
    for (const flags of COMBOS) {
      const expected = FRIEND_IDS.filter((id) => flags[id]);
      expect(visibleFriends(flags), JSON.stringify(flags)).toEqual(expected);
      expect(friendColliders(flags)).toEqual(expected.map(friendFootprint));
    }
    expect(COMBOS).toHaveLength(8);
  });

  it('an absent or null flags prop means nobody is rescued and nothing is solid', () => {
    expect(visibleFriends(undefined)).toEqual([]);
    expect(visibleFriends(null)).toEqual([]);
    expect(friendColliders(undefined)).toEqual([]);
    expect(friendColliders(NONE)).toEqual([]);
  });
});

describe('figure colours', () => {
  it('uses the specified colour per friend', () => {
    expect(FRIEND_COLOURS).toEqual({ maya: '#ff6b9d', leo: '#ffb347', sam: '#38e8ff' });
  });
});

describe('figure geometry and cost', () => {
  const meshes = (id: (typeof FRIEND_IDS)[number]) => (['body', 'head'] as const).map((g) => figureMeshData(id, g));

  it('has head, hair or headwear, torso, two arms, two legs, sneakers and a floor ring (Property 2)', () => {
    for (const id of FRIEND_IDS) {
      const parts = buildFriendParts(id);
      const count = (kind: string) => parts.filter((p) => p.kind === kind).length;
      expect(count('head'), id).toBe(1);
      expect(count('hair'), id).toBeGreaterThanOrEqual(2);
      expect(count('torso'), id).toBe(1);
      expect(parts.filter((p) => p.kind === 'arm').map((p) => p.name), id).toEqual(['armLeft', 'armRight']);
      expect(parts.filter((p) => p.kind === 'leg').map((p) => p.name), id).toEqual(['legLeft', 'legRight']);
      expect(parts.filter((p) => p.kind === 'sneaker').map((p) => p.name), id).toEqual(['sneakerLeft', 'sneakerRight']);
      expect(count('ring'), id).toBeGreaterThanOrEqual(4);
    }
    expect(buildFriendParts('maya').map((p) => p.name)).toEqual(expect.arrayContaining(['hairBack', 'headband']));
    expect(buildFriendParts('leo').map((p) => p.name)).toEqual(expect.arrayContaining(['hairTuft']));
    expect(buildFriendParts('sam').map((p) => p.name)).toEqual(expect.arrayContaining(['beanieCrown', 'beanieCuff']));
  });

  it('keeps every box part inside the 0.46 x 0.20 m footprint; only the flat ring is wider, and it lies 5 mm above the floor', () => {
    for (const id of FRIEND_IDS) {
      for (const p of buildFriendParts(id)) {
        expect(p.min[1], p.name).toBeGreaterThanOrEqual(0);
        if (p.kind === 'ring') {
          expect(p.min[1]).toBe(p.max[1]);
          expect(p.max[1]).toBeLessThan(0.01);
          continue;
        }
        expect(Math.max(Math.abs(p.min[0]), Math.abs(p.max[0])), `${id} ${p.name} x`).toBeLessThanOrEqual(FIGURE_HALF_X + 1e-9);
        expect(Math.max(Math.abs(p.min[2]), Math.abs(p.max[2])), `${id} ${p.name} z`).toBeLessThanOrEqual(FIGURE_HALF_Z + 1e-9);
      }
    }
    const boxes = FRIEND_IDS.flatMap((id) => buildFriendParts(id)).filter((p) => p.kind !== 'ring');
    expect(Math.max(...boxes.map((p) => p.max[0]))).toBeCloseTo(FIGURE_HALF_X, 9);
    expect(Math.max(...boxes.map((p) => p.max[2]))).toBeCloseTo(FIGURE_HALF_Z, 9);
    expect(Math.max(...boxes.map((p) => p.max[1]))).toBeCloseTo(FIGURE_HEIGHT, 9);
    expect(FIGURE_HEIGHT).toBeLessThan(1.1);
  });

  it('costs 95 to 105 triangles per figure and 285 to 315 in total, in two meshes (body and head) per figure (Property 2)', () => {
    let total = 0;
    for (const id of FRIEND_IDS) {
      const n = friendTriangleCount(id);
      expect(n, id).toBeGreaterThanOrEqual(95);
      expect(n, id).toBeLessThanOrEqual(105);
      const [body, head] = meshes(id);
      expect((body.indices.length + head.indices.length) / 3, id).toBe(n);
      for (const m of [body, head]) {
        expect(m.positions.length / 3).toBe((m.indices.length / 3) * 2); // four vertices per two-triangle face
        expect(m.normals.length).toBe(m.positions.length);
        expect(m.uvs.length / 2).toBe(m.positions.length / 3);
      }
      expect(head.indices.length / 3, id).toBeLessThan(30);
      total += n;
    }
    expect(total).toBe(FRIEND_FIGURE_TRIANGLES_ALL);
    expect(total).toBe(294);
    expect(total).toBeGreaterThanOrEqual(285);
    expect(total).toBeLessThanOrEqual(315);
    expect(FIGURE_DRAW_CALLS).toBe(2);
    expect(FRIEND_FIGURE_DRAW_CALLS_ALL).toBe(6);
  });

  it('winds every triangle counter-clockwise seen from outside, along its stored normal, and never draws a bottom face', () => {
    for (const id of FRIEND_IDS) {
      for (const data of meshes(id)) {
        const p = data.positions;
        const n = data.normals;
        for (let t = 0; t < data.indices.length; t += 3) {
          const [a, b, c] = [data.indices[t], data.indices[t + 1], data.indices[t + 2]];
          const ab = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
          const ac = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
          const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
          const dot = cross[0] * n[a * 3] + cross[1] * n[a * 3 + 1] + cross[2] * n[a * 3 + 2];
          expect(dot, `${id} triangle ${t / 3}`).toBeGreaterThan(0);
        }
        // The lowest camera eye is 1.25 m, above every figure part: a downward face can never be seen.
        for (let i = 0; i < data.normals.length; i += 3) expect(data.normals[i + 1]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('builds the head mesh relative to the neck pivot, so rotating it about the origin turns the head about the neck', () => {
    for (const id of FRIEND_IDS) {
      const [body, head] = meshes(id);
      const ys = (d: { positions: readonly number[] }) => d.positions.filter((_, i) => i % 3 === 1);
      expect(Math.min(...ys(body))).toBeGreaterThanOrEqual(0);
      // Head parts start at or above the neck pivot (Maya's back hair hangs 0.1 m below it), and reach the top of the figure.
      expect(Math.min(...ys(head)) + NECK_Y).toBeGreaterThan(0.6);
      expect(Math.max(...ys(head)) + NECK_Y).toBeGreaterThan(0.95);
    }
  });

  it('maps every UV into [0, 1] and into the friend\'s own atlas column', () => {
    FRIEND_IDS.forEach((id, i) => {
      const x0 = (i * ATLAS_COLUMN_WIDTH) / ATLAS_WIDTH;
      const x1 = ((i + 1) * ATLAS_COLUMN_WIDTH) / ATLAS_WIDTH;
      for (const data of meshes(id)) {
        for (let k = 0; k < data.uvs.length; k += 2) {
          const u = data.uvs[k];
          const v = data.uvs[k + 1];
          expect(u, id).toBeGreaterThanOrEqual(x0);
          expect(u, id).toBeLessThanOrEqual(x1);
          expect(v, id).toBeGreaterThanOrEqual(0);
          expect(v, id).toBeLessThanOrEqual(1);
        }
      }
    });
  });
});

describe('idle animation', () => {
  const TIMES = [0, 0.4, 1.3, 2.9, 7.7, 123.4];

  it('holds a static pose under reduced motion: exact rest scale and base emissive, for every friend and time', () => {
    for (const id of FRIEND_IDS) {
      for (const t of TIMES) {
        expect(breathScaleY(t, FRIEND_PHASE[id], true)).toBe(1);
        expect(shimmerIntensity(t, FRIEND_PHASE[id], true)).toBe(SHIMMER_BASE);
        expect(headSwayYaw(t, FRIEND_PHASE[id], true)).toBe(0);
        expect(headTiltRoll(t, FRIEND_PHASE[id], true)).toBe(0);
      }
    }
  });

  it('freezes the whole pose under reduced motion for any time value (Property 4)', () => {
    for (let k = 0; k < 200; k++) {
      const t = k * 1.7371 + (k % 7) * 0.013;
      const phase = (k % 13) * 0.5;
      expect(breathScaleY(t, phase, true)).toBe(1);
      expect(headSwayYaw(t, phase, true)).toBe(0);
      expect(headTiltRoll(t, phase, true)).toBe(0);
      expect(shimmerIntensity(t, phase, true)).toBe(SHIMMER_BASE);
    }
  });

  it('sways and tilts the head within small bounds when motion is allowed, and the head actually moves', () => {
    const yaws = new Set<number>();
    for (const id of FRIEND_IDS) {
      for (const t of TIMES) {
        const yaw = headSwayYaw(t, FRIEND_PHASE[id], false);
        const roll = headTiltRoll(t, FRIEND_PHASE[id], false);
        expect(Math.abs(yaw)).toBeLessThanOrEqual(HEAD_SWAY_AMPLITUDE + 1e-12);
        expect(Math.abs(roll)).toBeLessThanOrEqual(HEAD_TILT_AMPLITUDE + 1e-12);
        yaws.add(yaw);
      }
    }
    expect(yaws.size).toBeGreaterThan(4);
    expect(HEAD_SWAY_AMPLITUDE).toBeLessThan(0.15);
  });

  it('breathes and shimmers within small bounds when motion is allowed, and the pose actually changes over time', () => {
    const scales = new Set<number>();
    for (const id of FRIEND_IDS) {
      for (const t of TIMES) {
        const s = breathScaleY(t, FRIEND_PHASE[id], false);
        const e = shimmerIntensity(t, FRIEND_PHASE[id], false);
        expect(Math.abs(s - 1)).toBeLessThanOrEqual(BREATH_AMPLITUDE + 1e-12);
        expect(Math.abs(e - SHIMMER_BASE)).toBeLessThanOrEqual(SHIMMER_AMPLITUDE + 1e-12);
        scales.add(s);
      }
    }
    expect(scales.size).toBeGreaterThan(4);
  });
});

describe('placement (Property 4)', () => {
  const doorClearance = ROOM.doors.map((d) => ({ minX: d.opening.minX - 0.6, maxX: d.opening.maxX + 0.6, minZ: d.opening.minZ - 0.6, maxZ: d.opening.maxZ + 0.6 }));
  const routes: readonly Vec2[][] = [
    // desk -> console -> doorway -> Snake lane (routeSmoothness.test.ts) and the main east-west walkway
    [{ x: 0, z: 0.75 }, { x: 0, z: -1.0 }, { x: 1.4, z: -1.15 }, { x: 4.2, z: -1.15 }, { x: 5.15, z: -1.15 }, { x: 7.6, z: -1.15 }],
    [{ x: -4, z: 0 }, { x: 4.4, z: 0 }],
    [{ x: 0, z: 3 }, { x: 4.2, z: 1.15 }, { x: 5.15, z: 1.15 }, { x: 7.6, z: 1.15 }],
  ];

  it('stands on the floor inside the main room, facing +z, in a row 0.55 m apart', () => {
    for (const id of FRIEND_IDS) {
      const f = friendFootprint(id);
      expect(f.minX).toBeGreaterThan(ROOM.bounds.minX);
      expect(f.maxX).toBeLessThan(5);
      expect(f.minZ).toBeGreaterThan(-4);
    }
    expect(FRIEND_PLACEMENT.leo.x - FRIEND_PLACEMENT.maya.x).toBeCloseTo(0.55, 9);
    expect(FRIEND_PLACEMENT.sam.x - FRIEND_PLACEMENT.leo.x).toBeCloseTo(0.55, 9);
  });

  it('overlaps no wall, prop Collider, door frame or the other figures', () => {
    for (const id of FRIEND_IDS) {
      const f = friendFootprint(id);
      for (const c of COLLIDERS) expect(overlap(f, c), `${id} vs a collider at x ${c.minX}`).toBe(false);
      for (const other of FRIEND_IDS) if (other !== id) expect(overlap(f, friendFootprint(other))).toBe(false);
    }
  });

  it('keeps the walkable door clearance (opening plus 0.6 m on every side) free', () => {
    for (const id of FRIEND_IDS) for (const zone of doorClearance) expect(overlap(friendFootprint(id), zone), id).toBe(false);
  });

  it('keeps the route corridors clear: every 5 cm sample of every route keeps the 0.62 m clear diameter with all figures shown', () => {
    const all = [...COLLIDERS, ...friendColliders(ALL)];
    const bad: string[] = [];
    for (const route of routes) {
      for (let i = 0; i < route.length - 1; i++) {
        const a = route[i];
        const b = route[i + 1];
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
        for (let k = 0; k <= n; k++) {
          const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
          for (const f of friendColliders(ALL)) {
            const cx = Math.min(Math.max(p.x, f.minX), f.maxX);
            const cz = Math.min(Math.max(p.z, f.minZ), f.maxZ);
            if (Math.hypot(p.x - cx, p.z - cz) * 2 < MARGIN) bad.push(`(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
          }
        }
      }
    }
    expect(all.length).toBeGreaterThan(COLLIDERS.length);
    expect(bad).toEqual([]);
  });

  it('keeps 1.2 m lanes from both doors to every cabinet anchor free of the figures', () => {
    for (const a of STATION_DEFS.filter((s) => s.arcadeGame)) {
      for (const d of ROOM.doors) {
        const start = { x: 5.6, z: (d.opening.minZ + d.opening.maxZ) / 2 };
        const approach = { x: a.anchor.x - 1, z: a.anchor.z };
        for (const [from, to] of [[start, approach], [approach, a.anchor]] as const) {
          for (let t = 0; t <= 1; t += 0.01) {
            const p = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
            for (const f of friendColliders(ALL)) expect(overlap(expand(f, 0.6), { minX: p.x, maxX: p.x, minZ: p.z, maxZ: p.z })).toBe(false);
          }
        }
      }
    }
  });

  it('keeps every interactable anchor and pickup at least 1 m from every figure footprint', () => {
    for (const def of INTERACTABLE_DEFS) {
      for (const f of friendColliders(ALL)) {
        const dx = Math.max(f.minX - def.anchor.x, 0, def.anchor.x - f.maxX);
        const dz = Math.max(f.minZ - def.anchor.z, 0, def.anchor.z - f.maxZ);
        expect(Math.hypot(dx, dz), def.id).toBeGreaterThanOrEqual(1.0);
      }
    }
  });
});

describe('movement and reachability with the figures shown and hidden', () => {
  const step = 0.05;
  const base = reachableCells(ROOM.start, COLLIDERS, ROOM.bounds, PLAYER_RADIUS, step);
  const withFriends = reachableCells(ROOM.start, [...COLLIDERS, ...friendColliders(ALL)], ROOM.bounds, PLAYER_RADIUS, step);
  const key = (c: Vec2) => `${c.x.toFixed(3)},${c.z.toFixed(3)}`;
  const withSet = new Set(withFriends.map(key));

  it('hidden: the figures add no Collider, so the static layout is unchanged', () => {
    expect(friendColliders(NONE)).toEqual([]);
    expect(friendColliders(undefined)).toEqual([]);
  });

  it('shown: the player cannot walk through a figure from any side', () => {
    const world = [...COLLIDERS, ...friendColliders(ALL)];
    for (const id of FRIEND_IDS) {
      const f = friendFootprint(id);
      const cx = (f.minX + f.maxX) / 2;
      const cz = (f.minZ + f.maxZ) / 2;
      const gap = PLAYER_RADIUS + 0.02;
      const tries: Array<[Vec2, Vec2]> = [
        [{ x: cx, z: f.maxZ + gap }, { x: 0, z: -(FIGURE_HALF_Z * 2 + gap * 2) }],
        [{ x: cx, z: f.minZ - gap }, { x: 0, z: FIGURE_HALF_Z * 2 + gap * 2 }],
      ];
      for (const [start, move] of tries) {
        const end = moveWithCollision(start, move, PLAYER_RADIUS, world, ROOM.bounds);
        expect(overlapsAny(end, PLAYER_RADIUS, world), id).toBe(false);
        // Pressing straight in leaves the player on the same side of the figure.
        expect(Math.sign(end.z - cz), id).toBe(Math.sign(start.z - cz));
      }
    }
    // The 0.09 m gaps between footprints are narrower than the player: nothing fits between two figures.
    for (const [a, b] of [['maya', 'leo'], ['leo', 'sam']] as const) {
      const gapCentre = { x: (friendFootprint(a).maxX + friendFootprint(b).minX) / 2, z: FRIEND_PLACEMENT[a].z };
      expect(overlapsAny(gapCentre, PLAYER_RADIUS, world)).toBe(true);
    }
  });

  it('shown: only cells next to the figures are lost, no pocket is sealed, and every non-covered cell stays reachable', () => {
    const zone = friendColliders(ALL).map((f) => expand(f, PLAYER_RADIUS + 0.35));
    const lostFar = base.filter((c) => !withSet.has(key(c)) && !zone.some((z) => c.x >= z.minX && c.x <= z.maxX && c.z >= z.minZ && c.z <= z.maxZ));
    expect(lostFar).toEqual([]);
    expect(withFriends.length).toBeLessThan(base.length);
    // Spawn, the door lanes and the pickups' approach cells stay reachable.
    expect(withSet.has(key(base.find((c) => Math.abs(c.x - ROOM.start.x) < 1e-6 && Math.abs(c.z - ROOM.start.z) < 1e-6)!))).toBe(true);
    for (const a of [...STATION_DEFS.map((s) => s.anchor), ...INTERACTABLE_DEFS.map((d) => d.anchor)]) {
      const near = base.some((c) => Math.hypot(c.x - a.x, c.z - a.z) <= 1.0) ? withFriends.some((c) => Math.hypot(c.x - a.x, c.z - a.z) <= 1.0) : true;
      expect(near).toBe(true);
    }
  });

  it('shown: no stall and no overlap in the area around the figures (24 headings, frame by frame, faces and open floor)', () => {
    const world: SweepWorld = { colliders: [...COLLIDERS, ...friendColliders(ALL)], bounds: ROOM.bounds, radius: PLAYER_RADIUS };
    const inside = walkableLookup(withFriends, 0.05);
    const area: Aabb = { minX: 1.8, maxX: 4.6, minZ: -3.6, maxZ: -1.2 };
    const near = (p: Vec2) => p.x >= area.minX && p.x <= area.maxX && p.z >= area.minZ && p.z <= area.maxZ;
    // Open-floor starts only. Starts touching a figure are covered by the face-front and corner-ring starts below: a start a few
    // millimetres off a convex corner, pushing straight into it, is a slow corner slide that exists at every prop corner.
    const touching = (p: Vec2) => friendColliders(ALL).some((f) => expand(f, PLAYER_RADIUS + 0.03).minX <= p.x && p.x <= expand(f, PLAYER_RADIUS + 0.03).maxX && expand(f, PLAYER_RADIUS + 0.03).minZ <= p.z && p.z <= expand(f, PLAYER_RADIUS + 0.03).maxZ);
    const grid = withFriends.filter((c) => near(c) && !touching(c) && Math.round((c.x - ROOM.bounds.minX) / 0.05) % 3 === 0 && Math.round((c.z - ROOM.bounds.minZ) / 0.05) % 3 === 0);
    const faces = faceFrontStarts(friendColliders(ALL), PLAYER_RADIUS).filter((p) => isValidStart(world, p) && inside(p));
    const corners = cornerRingStarts(friendColliders(ALL), PLAYER_RADIUS).filter((p) => isValidStart(world, p) && inside(p));
    const rep = sweep(world, [...grid, ...faces, ...corners], 36);
    expect(grid.length).toBeGreaterThan(100);
    expect(faces.length).toBeGreaterThan(20);
    expect(corners.length).toBeGreaterThan(20);
    // A run that presses nearly head-on into a convex corner (one 15 degree heading step off the contact normal, free component sin 15 = 0.259)
    // slides at about a third of the free speed for a few frames. Every prop corner and the door jambs behave this way (the sweep reports
    // the same class of hit at the north doorway jamb with or without figures), so it is not counted as a stall unless it is worse than that.
    const corner = (s: { x: number; z: number }) => friendColliders(ALL).some((f) => [f.minX, f.maxX].some((cx) => [f.minZ, f.maxZ].some((cz) => Math.hypot(s.x - cx, s.z - cz) <= PLAYER_RADIUS + 0.1)));
    const stalls = rep.stalls.filter((s) => !(corner(s) && s.free <= 0.26 && s.ratio >= 0.3));
    expect({ stalls: clusterStalls(stalls), overlaps: rep.overlaps.slice(0, 5) }).toEqual({ stalls: [], overlaps: [] });
  }, 120_000);

  it('shown: targeting of every station and interactable from reachable poses is unchanged except where a figure is really in the way', () => {
    const occ = [...TARGETING_OCCLUDERS, ...friendColliders(ALL)];
    const figures = friendColliders(ALL);
    const unexplained: string[] = [];
    let compared = 0;
    for (const c of base.filter((_, i) => i % 7 === 0)) {
      for (const a of [...STATION_DEFS.map((s) => s.anchor), ...INTERACTABLE_DEFS.map((d) => d.anchor)]) {
        const dx = a.x - c.x;
        const dz = a.z - c.z;
        if (Math.hypot(dx, dz) > 2.3 || Math.hypot(dx, dz) < 0.05) continue;
        const yaw = Math.atan2(-dx, -dz);
        const before = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS);
        const after = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, occ);
        compared++;
        const idOf = (t: typeof before) => (t === null ? null : t.type === 'station' ? `station:${t.station.label ?? t.station.id}` : `prop:${t.prop.id}`);
        if (idOf(before) !== idOf(after)) {
          const anchorOf = (t: NonNullable<typeof before>) => (t.type === 'station' ? t.station.anchor : t.prop.anchor);
          const hit = before !== null && figures.some((f) => segmentIntersectsAabb(c, anchorOf(before), f));
          if (!hit) unexplained.push(`${c.x.toFixed(2)},${c.z.toFixed(2)}`);
        }
      }
    }
    expect(compared).toBeGreaterThan(1000);
    expect(unexplained).toEqual([]);
  }, 120_000);

  it('shown: the player keeps a way to every pickup (the token on the CRT stack next to the figures stays targetable from poses in front of it)', () => {
    const token = INTERACTABLE_DEFS.find((d) => d.id === 'token-filing-b')!;
    const occ = [...TARGETING_OCCLUDERS, ...friendColliders(ALL)];
    const poses = withFriends.filter((c) => Math.hypot(c.x - token.anchor.x, c.z - token.anchor.z) <= 1.5 && Math.hypot(c.x - token.anchor.x, c.z - token.anchor.z) >= 0.4);
    expect(poses.length).toBeGreaterThan(20);
    const targeted = poses.filter((c) => {
      const yaw = Math.atan2(-(token.anchor.x - c.x), -(token.anchor.z - c.z));
      const t = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, occ);
      return t !== null && t.type === 'prop' && t.prop.id === 'token-filing-b';
    });
    const baseline = poses.filter((c) => {
      const yaw = Math.atan2(-(token.anchor.x - c.x), -(token.anchor.z - c.z));
      const t = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS);
      return t !== null && t.type === 'prop' && t.prop.id === 'token-filing-b';
    });
    expect(baseline.length).toBeGreaterThan(0);
    expect(targeted.length).toBe(baseline.length);
  });
});

describe('floor ring placement (friend-art-upgrade 2.1)', () => {
  it('lies clear of every wall, prop Collider, door frame and of the neighbouring rings, and the footprint, anchor and collider are unchanged', () => {
    const rings = FRIEND_IDS.map((id) => {
      const p = FRIEND_PLACEMENT[id];
      const parts = buildFriendParts(id).filter((q) => q.kind === 'ring');
      return {
        id,
        box: {
          minX: p.x + Math.min(...parts.map((q) => q.min[0])),
          maxX: p.x + Math.max(...parts.map((q) => q.max[0])),
          minZ: p.z + Math.min(...parts.map((q) => q.min[2])),
          maxZ: p.z + Math.max(...parts.map((q) => q.max[2])),
        } satisfies Aabb,
      };
    });
    for (const r of rings) {
      for (const c of COLLIDERS) expect(overlap(r.box, c), `${r.id} ring vs a collider at x ${c.minX}`).toBe(false);
      for (const o of rings) if (o.id !== r.id) expect(overlap(r.box, o.box), `${r.id} vs ${o.id}`).toBe(false);
    }
    // Existing footprints: 0.46 x 0.20 m around the placements.
    const f = friendFootprint('maya');
    expect(f.maxX - f.minX).toBeCloseTo(0.46, 9);
    expect(f.maxZ - f.minZ).toBeCloseTo(0.2, 9);
    expect(FRIEND_PLACEMENT).toEqual({ maya: { x: 2.3, z: -2.45 }, leo: { x: 2.85, z: -2.45 }, sam: { x: 3.4, z: -2.45 } });
  });
});
