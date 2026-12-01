// Task 36.1: automated navigation coverage. Confirms a player circle of radius PLAYER_RADIUS (0.21 m since movement-feel-attract 1.1)
// can walk from the spawn point to every story-critical anchor without ever being stopped by an
// invisible collider: the VHS/VCR console, each of the three tape shelves/cabinet, and all three arcade
// cabinets. Two complementary checks are used:
//  - `reachableCells` (breadth-first over a 0.1 m grid, already used throughout roomLayout.test.ts) proves
//    a connected walkable path exists from the spawn to a cell within interaction range of the target.
//  - `walkBfsPath`, replaying that same BFS route one 0.1 m hop at a time through `moveWithCollision` (the
//    exact substep collision routine the live player rig uses), proves the route the grid says is open
//    really is open to the physics: no collider pushes the player off that path or more than one grid
//    cell short of each hop.
import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from '../logic/constants';
import { moveWithCollision, overlapsAny } from '../logic/collision';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM, STATION_DEFS, colliderOf, reachableCells } from './roomLayout';
import type { Aabb, Vec2 } from '../worldTypes';

const STEP = 0.1;

/** Nearest reachable cell to `anchor`, or null if none exists. */
function nearestReachableCell(anchor: Vec2, cells: readonly Vec2[]): Vec2 | null {
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const c of cells) {
    const d = Math.hypot(c.x - anchor.x, c.z - anchor.z);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * Breadth-first search over the same 0.1 m grid as `reachableCells`, but returning the actual sequence of
 * cells from `start` to `goal` (4-connected), not just the reachable set. Both `start` and `goal` must
 * already be grid-aligned reachable cells.
 */
function bfsPath(start: Vec2, goal: Vec2, bounds: Aabb, colliders: readonly Aabb[], radius: number): Vec2[] {
  const nx = Math.round((bounds.maxX - bounds.minX) / STEP) + 1;
  const key = (i: number, j: number) => j * nx + i;
  const toIndex = (p: Vec2) => ({ i: Math.round((p.x - bounds.minX) / STEP), j: Math.round((p.z - bounds.minZ) / STEP) });
  const toPoint = (i: number, j: number): Vec2 => ({ x: bounds.minX + i * STEP, z: bounds.minZ + j * STEP });
  const walkable = (i: number, j: number) => !overlapsAny(toPoint(i, j), radius, colliders);

  const s = toIndex(start);
  const g = toIndex(goal);
  const prev = new Map<number, number>();
  const seen = new Set<number>([key(s.i, s.j)]);
  const queue: Array<[number, number]> = [[s.i, s.j]];
  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head];
    if (i === g.i && j === g.j) break;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ni = i + di;
      const nj = j + dj;
      const k = key(ni, nj);
      if (!seen.has(k) && walkable(ni, nj)) {
        seen.add(k);
        prev.set(k, key(i, j));
        queue.push([ni, nj]);
      }
    }
  }
  if (!seen.has(key(g.i, g.j))) return [];
  const path: Vec2[] = [toPoint(g.i, g.j)];
  let cur = key(g.i, g.j);
  while (cur !== key(s.i, s.j)) {
    const p = prev.get(cur);
    if (p === undefined) return [];
    cur = p;
    path.push(toPoint(Math.floor((cur % nx)), Math.floor(cur / nx)));
  }
  return path.reverse();
}

/**
 * Replays a BFS cell path through the physics-accurate `moveWithCollision`, one hop at a time. Returns the
 * final position: on a genuinely open route this lands within one grid cell of the path's last point.
 */
function walkPath(path: readonly Vec2[], bounds: Aabb): Vec2 {
  if (path.length === 0) return ROOM.start;
  let pos = path[0];
  for (let i = 1; i < path.length; i++) {
    const to = path[i];
    pos = moveWithCollision(pos, { x: to.x - pos.x, z: to.z - pos.z }, PLAYER_RADIUS, COLLIDERS, bounds);
  }
  return pos;
}

const WAYPOINTS = [
  { name: 'the VHS/VCR console', anchor: STATION_DEFS.find((s) => s.id === 'vhs')!.anchor, range: 2.0 },
  { name: 'the Tape 01 shelf', anchor: INTERACTABLE_DEFS.find((d) => d.id === 'tape-001')!.anchor, range: 1.8 },
  { name: 'the Tape 02 shelf', anchor: INTERACTABLE_DEFS.find((d) => d.id === 'tape-002')!.anchor, range: 1.8 },
  { name: 'the Tape 03 filing cabinet', anchor: INTERACTABLE_DEFS.find((d) => d.id === 'tape-003')!.anchor, range: 1.8 },
  { name: 'SNAKE.EXE', anchor: STATION_DEFS.find((s) => s.arcadeGame === 'snake')!.anchor, range: 2.0 },
  { name: 'SHADOW FIGHT', anchor: STATION_DEFS.find((s) => s.arcadeGame === 'maze')!.anchor, range: 2.0 },
  { name: 'DEAD FREQUENCY', anchor: STATION_DEFS.find((s) => s.arcadeGame === 'frequency')!.anchor, range: 2.0 },
];

describe('navigation: a 0.21 m-radius player can reach every story waypoint with no invisible walls', () => {
  it('uses the current PLAYER_RADIUS of 0.21 m', () => {
    expect(PLAYER_RADIUS).toBeCloseTo(0.21, 9);
  });

  it('finds a connected walkable path from the spawn to a cell within range of every waypoint', () => {
    const cells = reachableCells(ROOM.start);
    expect(cells.length).toBeGreaterThan(0);
    for (const { name, anchor, range } of WAYPOINTS) {
      const nearest = nearestReachableCell(anchor, cells);
      expect(nearest, name).not.toBeNull();
      const dist = Math.hypot(nearest!.x - anchor.x, nearest!.z - anchor.z);
      expect(dist, name).toBeLessThanOrEqual(range);
    }
  });

  it('walks the BFS route from the spawn to an approach cell of every waypoint without getting stuck', () => {
    const cells = reachableCells(ROOM.start);
    for (const { name, anchor, range } of WAYPOINTS) {
      const approach = nearestReachableCell(anchor, cells)!;
      const path = bfsPath(ROOM.start, approach, ROOM.bounds, COLLIDERS, PLAYER_RADIUS);
      expect(path.length, `${name}: no connected path`).toBeGreaterThan(0);
      const result = walkPath(path, ROOM.bounds);
      // The physics-driven walk lands within one grid cell: no collider trims the route short.
      expect(Math.hypot(result.x - approach.x, result.z - approach.z), name).toBeLessThan(0.15);
      expect(Math.hypot(result.x - anchor.x, result.z - anchor.z), name).toBeLessThanOrEqual(range + 0.15);
    }
  });

  it('walks the BFS route between consecutive waypoints in story order without getting stuck', () => {
    const cells = reachableCells(ROOM.start);
    const route = [{ name: 'spawn', anchor: ROOM.start }, ...WAYPOINTS];
    for (let i = 0; i < route.length - 1; i++) {
      const fromApproach = route[i].anchor === ROOM.start ? ROOM.start : nearestReachableCell(route[i].anchor, cells)!;
      const toApproach = nearestReachableCell(route[i + 1].anchor, cells)!;
      const path = bfsPath(fromApproach, toApproach, ROOM.bounds, COLLIDERS, PLAYER_RADIUS);
      expect(path.length, `${route[i].name} -> ${route[i + 1].name}: no connected path`).toBeGreaterThan(0);
      const result = walkPath(path, ROOM.bounds);
      expect(
        Math.hypot(result.x - toApproach.x, result.z - toApproach.z),
        `${route[i].name} -> ${route[i + 1].name}`,
      ).toBeLessThan(0.15);
    }
  });

  it('keeps at least a 1.8 m clear diameter along the main east-west corridor and the arcade lane (not inside furniture footprints)', () => {
    // Centre of the main walkway in front of the console/desk run (z = 0), away from the shelves (|x| < 4.6).
    function clearDiameterAt(x: number, z: number): number {
      let best = Infinity;
      for (const box of COLLIDERS) {
        const cx = Math.min(Math.max(x, box.minX), box.maxX);
        const cz = Math.min(Math.max(z, box.minZ), box.maxZ);
        const d = Math.hypot(x - cx, z - cz);
        if (d < best) best = d;
      }
      return best * 2;
    }
    for (const x of [-3, -2, -1, 0, 1, 2, 3]) {
      expect(clearDiameterAt(x, 0), `centre walk x=${x}`).toBeGreaterThanOrEqual(1.8);
    }
    // The arcade lane east of the doorways, away from the cabinet footprints themselves.
    // x 7.4 is 0.977 m from the cabinet fronts, which are the meshes (x 8.377) since movement-feel-attract 1.1 (the old x 7.5 was 0.9 m from the footprint at 8.4).
    for (const z of [-0.5, 0, 0.5]) {
      expect(clearDiameterAt(7.4, z), `arcade lane z=${z}`).toBeGreaterThanOrEqual(1.8);
    }
  });

  it('keeps the door opening free of any dead centre pinch below the player diameter', () => {
    function clearRadiusAt(x: number, z: number): number {
      let best = Infinity;
      for (const box of COLLIDERS) {
        const cx = Math.min(Math.max(x, box.minX), box.maxX);
        const cz = Math.min(Math.max(z, box.minZ), box.maxZ);
        const d = Math.hypot(x - cx, z - cz);
        if (d < best) best = d;
      }
      return best;
    }
    for (const d of ROOM.doors) {
      const mid = (d.opening.minZ + d.opening.maxZ) / 2;
      // At the opening's own centre line, clearance must comfortably exceed PLAYER_RADIUS.
      expect(clearRadiusAt(5.15, mid), d.id).toBeGreaterThan(PLAYER_RADIUS);
      // A quarter of the way from the centre to either jamb still clears the player's radius.
      const quarter = (d.opening.maxZ - d.opening.minZ) / 4;
      expect(clearRadiusAt(5.15, mid - quarter), `${d.id} offset north`).toBeGreaterThan(PLAYER_RADIUS);
      expect(clearRadiusAt(5.15, mid + quarter), `${d.id} offset south`).toBeGreaterThan(PLAYER_RADIUS);
    }
  });

  it('never snags the filing cabinets or the VHS console: every neighbouring collider is at least a player diameter away, and a strafe past each front corner lands exactly where expected (task 37.1)', () => {
    function gap(a: Aabb, b: Aabb): number {
      return Math.hypot(
        Math.max(a.minX - b.maxX, b.minX - a.maxX, 0),
        Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ, 0),
      );
    }
    // The Colliders of the two cabinets and the console (their meshes, a few cm proud of the footprints; see colliderFit.test.ts).
    const colliderById = (id: string) => colliderOf(ROOM.props.find((p) => p.id === id)!);
    const filingA = colliderById('filing-cabinet-a');
    const filingB = colliderById('filing-cabinet-b');
    const vhs = colliderById('crt-vhs');
    const diameter = PLAYER_RADIUS * 2;
    for (const [name, box] of [['filing-cabinet-a', filingA], ['filing-cabinet-b', filingB], ['crt-vhs', vhs]] as const) {
      for (const other of COLLIDERS) {
        // Flush-against (gap 0) means the two share a face by design (the cabinet's own back against the
        // wall): that is not a walkway pinch, so it is excluded here, same as the rest of the file treats
        // the wall backing every piece of furniture.
        if (other === box || gap(box, other) === 0) continue;
        expect(gap(box, other), `${name} vs a neighbouring collider`).toBeGreaterThanOrEqual(diameter);
      }
    }
    // A player sliding sideways along the front face, past the exposed corner and on round the side face,
    // travels the full distance with no invisible snag: starting clear of the front face and strafing
    // past the side (x) edge lands at the expected point, still outside both faces, not caught on the seam.
    for (const [name, box] of [['filing-cabinet-a', filingA], ['filing-cabinet-b', filingB]] as const) {
      const clearance = PLAYER_RADIUS + 0.02;
      const start = { x: box.maxX + 0.3, z: box.maxZ + clearance };
      const totalDx = box.minX - box.maxX - 0.6; // past both side faces, fully clear of the cabinet
      const result = moveWithCollision(start, { x: totalDx, z: 0 }, PLAYER_RADIUS, COLLIDERS, ROOM.bounds);
      expect(result.x, `${name} side strafe`).toBeCloseTo(start.x + totalDx, 1);
      expect(result.z, `${name} side strafe stays level`).toBeCloseTo(start.z, 1);
      expect(overlapsAny(result, PLAYER_RADIUS, COLLIDERS), `${name} side strafe overlap`).toBe(false);
    }
  });
});

/**
 * Task 38.1: no two collectibles (tapes, tokens, the FOR J. box) may ever sit on the same spot or mount
 * inside one another's footprint. `token-filing-b` used to sit 0.04 m from Tape 03 on the same cabinet
 * (an exact AABB overlap); this guards that regression and every future collectible placement.
 */
describe('collectible separation: no two tapes, tokens or the FOR J. box ever coincide or overlap (task 38.1)', () => {
  const COLLECTIBLE_KINDS = new Set(['tape', 'token', 'box']);
  const MIN_SEPARATION = 0.75;

  const collectibles = INTERACTABLE_DEFS.filter((d) => COLLECTIBLE_KINDS.has(d.kind));

  function aabbAround(anchor: Vec2, halfExtent = 0.1): Aabb {
    return { minX: anchor.x - halfExtent, maxX: anchor.x + halfExtent, minZ: anchor.z - halfExtent, maxZ: anchor.z + halfExtent };
  }

  function aabbOverlap(a: Aabb, b: Aabb): boolean {
    return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  }

  it('lists at least the three tapes, three tokens and the FOR J. box', () => {
    const ids = collectibles.map((d) => d.id).sort();
    expect(ids).toEqual(
      ['julian-maya-box', 'tape-001', 'tape-002', 'tape-003', 'token-couch', 'token-filing-a', 'token-filing-b'].sort(),
    );
  });

  it(`keeps every pair of collectibles at least ${MIN_SEPARATION} m apart (XZ, anchor to anchor)`, () => {
    for (let i = 0; i < collectibles.length; i++) {
      for (let j = i + 1; j < collectibles.length; j++) {
        const a = collectibles[i];
        const b = collectibles[j];
        const dist = Math.hypot(a.anchor.x - b.anchor.x, a.anchor.z - b.anchor.z);
        expect(dist, `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(MIN_SEPARATION);
      }
    }
  });

  it('never lets one collectible fall inside another collectible\'s own footprint (a small AABB around its anchor)', () => {
    for (let i = 0; i < collectibles.length; i++) {
      for (let j = i + 1; j < collectibles.length; j++) {
        const a = collectibles[i];
        const b = collectibles[j];
        const boxA = aabbAround(a.anchor);
        const boxB = aabbAround(b.anchor);
        expect(aabbOverlap(boxA, boxB), `${a.id} vs ${b.id} footprint`).toBe(false);
      }
    }
  });

  it('keeps the FOR J. box at least 0.8 m from the VCR station anchor, so their prompts never collide', () => {
    const box = collectibles.find((d) => d.id === 'julian-maya-box')!;
    const vhs = STATION_DEFS.find((s) => s.id === 'vhs')!;
    const dist = Math.hypot(box.anchor.x - vhs.anchor.x, box.anchor.z - vhs.anchor.z);
    expect(dist).toBeGreaterThanOrEqual(0.8);
  });
});
