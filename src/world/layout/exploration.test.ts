// movement-feel-attract 1.1 (Properties 1 and 2): frame-by-frame `stepPlayer` sweeps over the whole walkable area of both rooms.
// Every sweep collects its findings and asserts once at the end. Tag format: Feature: movement-feel-attract, Property N.
import { describe, expect, it, vi } from 'vitest';
import { overlapsAny } from '../logic/collision';
import { PLAYER_RADIUS } from '../logic/constants';
import type { Aabb, Vec2 } from '../worldTypes';
import {
  HEADINGS,
  clusterStalls,
  cornerRingStarts,
  faceFrontStarts,
  isValidStart,
  runHeading,
  sweep,
  walkableLookup,
  type SweepWorld,
} from './explorationSweep';
import { COLLIDERS, ROOM, reachableCells } from './roomLayout';

const WORLD: SweepWorld = { colliders: COLLIDERS, bounds: ROOM.bounds, radius: PLAYER_RADIUS };
const FRAMES = 36;
// Heavy sweeps take 10-20 s under full-suite load; 120 s keeps a wide margin on slow machines.
const SWEEP_TIMEOUT_MS = 120_000;
// The reachability and doorway tests (no explicit timeout) run the same grids, so they get the same margin.
vi.setConfig({ testTimeout: SWEEP_TIMEOUT_MS });

/** Free floor of the two rooms: the main room (x <= 5) and the Arcade_Area behind it (|z| <= 2). The rest of the bounds rectangle is solid wall and outside void. */
const inRooms = (c: Vec2) => c.x <= 5 + 1e-9 || (c.z >= -2 && c.z <= 2);

function freeCells(step: number): Vec2[] {
  const b: Aabb = ROOM.bounds;
  const out: Vec2[] = [];
  const nx = Math.floor((b.maxX - b.minX) / step) + 1;
  const nz = Math.floor((b.maxZ - b.minZ) / step) + 1;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const c = { x: b.minX + i * step, z: b.minZ + j * step };
      if (!inRooms(c) || !isValidStart(WORLD, c)) continue;
      out.push(c);
    }
  }
  return out;
}

const cells05 = reachableCells(ROOM.start, COLLIDERS, ROOM.bounds, PLAYER_RADIUS, 0.05);
const inside = walkableLookup(cells05, 0.05);
const onGrid = (c: Vec2, n: number) =>
  Math.round((c.x - ROOM.bounds.minX) / 0.05) % n === 0 && Math.round((c.z - ROOM.bounds.minZ) / 0.05) % n === 0;

describe('Feature: movement-feel-attract, Property 2: every walkable cell is reachable from the spawn', () => {
  it('reaches every free cell of both rooms on a 0.1 m and a 0.05 m grid (no sealed pockets)', () => {
    const missing: string[] = [];
    for (const step of [0.1, 0.05]) {
      const reach = new Set(reachableCells(ROOM.start, COLLIDERS, ROOM.bounds, PLAYER_RADIUS, step).map((c) => `${c.x.toFixed(3)},${c.z.toFixed(3)}`));
      for (const c of freeCells(step)) if (!reach.has(`${c.x.toFixed(3)},${c.z.toFixed(3)}`)) missing.push(`step ${step}: (${c.x.toFixed(2)}, ${c.z.toFixed(2)})`);
    }
    expect(missing).toEqual([]);
  });

  it('the smaller radius only adds reachable cells: everything reachable at 0.28 m is still reachable at 0.21 m', () => {
    const now = new Set(cells05.map((c) => `${c.x.toFixed(3)},${c.z.toFixed(3)}`));
    const lost = reachableCells(ROOM.start, COLLIDERS, ROOM.bounds, 0.28, 0.05).filter((c) => !now.has(`${c.x.toFixed(3)},${c.z.toFixed(3)}`));
    expect(lost).toEqual([]);
    expect(cells05.length).toBeGreaterThan(reachableCells(ROOM.start, COLLIDERS, ROOM.bounds, 0.28, 0.05).length);
  });
});

describe('Feature: movement-feel-attract, Property 2: no stalls in free space (24 headings, frame by frame)', () => {
  it('grid of starts over both rooms: no stall and no overlap, straight runs and slides at every heading', () => {
    const starts = cells05.filter((c) => onGrid(c, 6) && isValidStart(WORLD, c));
    const rep = sweep(WORLD, starts, FRAMES);
    expect(starts.length).toBeGreaterThan(500);
    expect(rep.runs).toBe(starts.length * HEADINGS);
    expect({ stalls: clusterStalls(rep.stalls), overlaps: rep.overlaps.slice(0, 5) }).toEqual({ stalls: [], overlaps: [] });
  }, SWEEP_TIMEOUT_MS);

  it('every aisle, shelf front, arcade cabinet front and collider face: no stall, no overlap', () => {
    const starts = faceFrontStarts(COLLIDERS, PLAYER_RADIUS).filter((p) => isValidStart(WORLD, p) && inside(p));
    const rep = sweep(WORLD, starts, FRAMES);
    expect(starts.length).toBeGreaterThan(1000);
    expect({ stalls: clusterStalls(rep.stalls), overlaps: rep.overlaps.slice(0, 5) }).toEqual({ stalls: [], overlaps: [] });
  }, SWEEP_TIMEOUT_MS);

  it('rings around every collider corner (corner turns and diagonal slides): no stall, no overlap', () => {
    const starts = cornerRingStarts(COLLIDERS, PLAYER_RADIUS).filter((p) => isValidStart(WORLD, p) && inside(p));
    const rep = sweep(WORLD, starts, FRAMES);
    expect(starts.length).toBeGreaterThan(500);
    expect({ stalls: clusterStalls(rep.stalls), overlaps: rep.overlaps.slice(0, 5) }).toEqual({ stalls: [], overlaps: [] });
  }, SWEEP_TIMEOUT_MS);
});

describe('Feature: movement-feel-attract, Property 1: the player circle never overlaps a collider', () => {
  it('after every step of runs that press into every collider face and corner from touching distance', () => {
    const starts = [...faceFrontStarts(COLLIDERS, PLAYER_RADIUS), ...cornerRingStarts(COLLIDERS, PLAYER_RADIUS)].filter((p) => isValidStart(WORLD, p) && inside(p));
    const bad: string[] = [];
    for (let i = 0; i < starts.length; i += 3) {
      for (let k = 0; k < HEADINGS; k++) {
        const r = runHeading(WORLD, starts[i], k, 20);
        bad.push(...r.overlaps);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  }, SWEEP_TIMEOUT_MS);

  it('the clearance is kept for every grid cell: no cell the BFS calls walkable overlaps a collider', () => {
    expect(cells05.filter((c) => overlapsAny(c, PLAYER_RADIUS, COLLIDERS))).toEqual([]);
  });
});

describe('movement-feel-attract 1.1: the arcade door jambs near x = 4.70', () => {
  it('eight positions in front of the jamb notch, driving east: the player enters the 0.5 m notch up to the pillar instead of wedging at the mouth', () => {
    const notchBottom = 5 - PLAYER_RADIUS;
    const bad: string[] = [];
    let n = 0;
    for (const z of [-0.1, 0.1]) {
      for (const x of [4.66, 4.7, 4.74, 4.78]) {
        n++;
        const r = runHeading(WORLD, { x, z }, 0, 60);
        if (r.stall || r.end.x < notchBottom - 0.01) bad.push(`(${x}, ${z}) ended at (${r.end.x.toFixed(3)}, ${r.end.z.toFixed(3)})`);
        if (r.overlaps.length) bad.push(`(${x}, ${z}) overlapped`);
      }
    }
    expect(n).toBe(8);
    expect(bad).toEqual([]);
  });

  it('the player passes both doorways west to east and east to west on slanted headings', () => {
    const bad: string[] = [];
    for (const d of ROOM.doors) {
      const mid = (d.opening.minZ + d.opening.maxZ) / 2;
      for (const k of [21, 22, 23, 0, 1, 2, 3]) {
        const r = runHeading(WORLD, { x: 4.1, z: mid }, k, 90);
        if (r.end.x < 5.6) bad.push(`${d.id} heading ${k * 15} east ended at x ${r.end.x.toFixed(2)}`);
      }
      for (const k of [9, 10, 11, 12, 13, 14, 15]) {
        const r = runHeading(WORLD, { x: 6.2, z: mid }, k, 90);
        if (r.end.x > 4.6) bad.push(`${d.id} heading ${k * 15} west ended at x ${r.end.x.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('movement-feel-attract 1.1: no pocket the player can enter but not leave', () => {
  it('from every position where a sweep run ended pinned, holding a heading away from the contact moves the player at least 0.3 m', () => {
    const starts = [
      ...cells05.filter((c) => onGrid(c, 8) && isValidStart(WORLD, c)),
      ...faceFrontStarts(COLLIDERS, PLAYER_RADIUS).filter((p) => isValidStart(WORLD, p) && inside(p)),
    ];
    const pins = sweep(WORLD, starts.filter((_, i) => i % 2 === 0), FRAMES, 2).pins;
    expect(pins.length).toBeGreaterThan(100);
    const seen = new Set<string>();
    const trapped: string[] = [];
    for (const pin of pins) {
      const key = `${Math.round(pin.x / 0.05)},${Math.round(pin.z / 0.05)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const here = { x: pin.x, z: pin.z };
      // The pinning heading is `pin.headingDeg`; the exit candidates are the opposite heading and its two neighbours.
      const back = Math.round(pin.headingDeg / 15) + HEADINGS / 2;
      let best = 0;
      for (const k of [back - 1, back, back + 1]) {
        const r = runHeading(WORLD, here, ((k % HEADINGS) + HEADINGS) % HEADINGS, 30);
        best = Math.max(best, Math.hypot(r.end.x - here.x, r.end.z - here.z));
      }
      if (best < 0.3) trapped.push(`(${here.x.toFixed(3)}, ${here.z.toFixed(3)}) pinned at ${pin.headingDeg} deg, best exit ${best.toFixed(3)} m`);
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(trapped).toEqual([]);
  }, SWEEP_TIMEOUT_MS);
});
