import { describe, expect, it, vi } from 'vitest';
import { PLAYER_RADIUS, INTERACTION_RANGE } from '../logic/constants';
import { overlapsAny } from '../logic/collision';
import { segmentIntersectsAabb, selectInteractionStation, selectInteractionTarget } from '../logic/targeting';
import { COLLIDERS, INTERACTABLE_DEFS, ROOM, colliderOf, estimateTriangles, reachableCells } from './roomLayout';
import type { Aabb, Facing, StationDef, Vec2 } from '../worldTypes';

// Reachability flood fills are slow under full-suite load; 120 s for every test in this file keeps a wide margin.
vi.setConfig({ testTimeout: 120_000 })
const inside = (x: number, z: number, b: Aabb) =>
  x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;

const arcadeStations = (): StationDef[] => ROOM.stations.filter((s) => s.id === 'arcade');
const CABINET_IDS = ['arcade-snake', 'arcade-maze', 'arcade-frequency'] as const;
/** Per-door standing spot in the main room, just outside the doorway, used for line-of-sight checks. */
const doorSpot = (d: (typeof ROOM.doors)[number]): Vec2 => ({ x: 4.4, z: (d.opening.minZ + d.opening.maxZ) / 2 });
const prop = (id: string) => ROOM.props.find((p) => p.id === id)!;
const FRONT: Record<Facing, Vec2> = {
  '+z': { x: 0, z: 1 },
  '-z': { x: 0, z: -1 },
  '+x': { x: 1, z: 0 },
  '-x': { x: -1, z: 0 },
};
/** Yaw that looks from `from` toward `to` (yaw 0 looks toward -z). */
const yawToward = (from: Vec2, to: Vec2) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
/** Colliders of one door's passage, used to close it in a reachability search. */
const closeDoor = (d: (typeof ROOM.doors)[number]): Aabb => ({
  minX: 4.7,
  maxX: 5.6,
  minZ: d.opening.minZ,
  maxZ: d.opening.maxZ,
});
const distToBox = (p: Vec2, b: Aabb) =>
  Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));

describe('roomLayout', () => {
  it('has the full-archive bounds, height and wall Colliders', () => {
    expect(ROOM.bounds).toEqual({ minX: -5, maxX: 9.3, minZ: -4, maxZ: 4 });
    expect(ROOM.height).toBe(3);
    expect(ROOM.walls.length).toBeGreaterThanOrEqual(4);
    expect(Object.isFrozen(ROOM)).toBe(true);
    expect(Object.isFrozen(COLLIDERS)).toBe(true);
  });

  it('has a desk and at least two shelves', () => {
    expect(ROOM.props.filter((p) => p.kind === 'desk').length).toBeGreaterThanOrEqual(1);
    expect(ROOM.props.filter((p) => p.kind === 'shelf').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps both Stations and anchors inside bounds', () => {
    expect(ROOM.stations.map((s) => s.id).sort()).toEqual(['arcade', 'arcade', 'arcade', 'vhs']);
    for (const s of ROOM.stations) {
      expect(inside(s.anchor.x, s.anchor.z, ROOM.bounds)).toBe(true);
      expect(s.collider.minX).toBeGreaterThanOrEqual(ROOM.bounds.minX);
      expect(s.collider.maxX).toBeLessThanOrEqual(ROOM.bounds.maxX);
      expect(s.collider.minZ).toBeGreaterThanOrEqual(ROOM.bounds.minZ);
      expect(s.collider.maxZ).toBeLessThanOrEqual(ROOM.bounds.maxZ);
      expect(COLLIDERS).toContain(s.collider);
    }
  });

  it('starts at (0, 3.0) yaw 0 without overlapping any Collider', () => {
    expect(ROOM.start).toEqual({ x: 0, z: 3.0 });
    expect(ROOM.startYaw).toBe(0);
    expect(overlapsAny(ROOM.start, PLAYER_RADIUS, COLLIDERS)).toBe(false);
  });

  it('puts the vhs Station on the central island facing +z', () => {
    const vhs = ROOM.stations.find((s) => s.id === 'vhs')!;
    // The footprint is the 1.8 x 0.6 m console; the Collider is that footprint grown to the visible mesh (colliderFit.test.ts, movement-feel-attract 1.1).
    expect(prop('crt-vhs').box).toEqual({ minX: -0.9, maxX: 0.9, minZ: -2.1, maxZ: -1.5 });
    expect(vhs.collider).toBe(colliderOf(prop('crt-vhs')));
    expect(vhs.facing).toBe('+z');
    expect(prop('crt-vhs').facing).toBe('+z');
    // Anchor on the south (player-facing) face, centred on the console.
    expect(vhs.anchor).toEqual({ x: 0, z: -1.5 });
    expect(prop('crt-vhs').box.maxX - prop('crt-vhs').box.minX).toBeCloseTo(1.8);
    expect(prop('crt-vhs').box.maxZ - prop('crt-vhs').box.minZ).toBeCloseTo(0.6);
    // The old north-wall CRT collider is gone.
    expect(COLLIDERS.some((c) => c.minZ === -4 && c.minX === -3 && c.maxX === -2)).toBe(false);
  });

  it('has three solid arcade cabinets on the east wall with the approved footprints, anchors, games and labels', () => {
    const area: Aabb = { minX: 5.3, maxX: 9.3, minZ: -2, maxZ: 2 };
    const expected = [
      { id: 'arcade-snake', game: 'snake', label: 'SNAKE.EXE - The Hungry Tape', z0: -1.7, z1: -0.7, az: -1.2 },
      { id: 'arcade-maze', game: 'maze', label: 'LAST EXIT - The Maze', z0: -0.5, z1: 0.5, az: 0 },
      { id: 'arcade-frequency', game: 'frequency', label: 'DEAD FREQUENCY - The Lost Signal', z0: 0.7, z1: 1.7, az: 1.2 },
    ];
    const stations = arcadeStations();
    expect(stations).toHaveLength(3);
    expect(ROOM.stations.filter((s) => s.id === 'vhs')).toHaveLength(1);
    expect(ROOM.props.some((p) => p.id === 'arcade-cabinet' || p.id === 'arcade-companion')).toBe(false);
    expected.forEach((e, i) => {
      const s = stations[i];
      const p = prop(e.id);
      expect(p.solid).toBe(true);
      expect(p.facing).toBe('-x');
      expect(p.box).toEqual({ minX: 8.4, maxX: 9.2, minZ: e.z0, maxZ: e.z1 });
      expect(COLLIDERS).toContain(colliderOf(p));
      expect(s.collider).toBe(colliderOf(p));
      expect(s.facing).toBe('-x');
      expect(s.arcadeGame).toBe(e.game);
      expect(s.label).toBe(e.label);
      expect(s.anchor).toEqual({ x: 8.4, z: e.az });
      // Inside the Arcade_Area with a gap to the east wall.
      expect(p.box.minX).toBeGreaterThanOrEqual(area.minX);
      expect(p.box.maxX).toBeLessThanOrEqual(area.maxX - 0.05);
      expect(p.box.minZ).toBeGreaterThanOrEqual(area.minZ);
      expect(p.box.maxZ).toBeLessThanOrEqual(area.maxZ);
    });
    // No overlap: neighbouring cabinets are 0.2 m apart.
    const boxes = CABINET_IDS.map((id) => prop(id).box);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const hit = a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
        expect(hit).toBe(false);
      }
    }
    expect(boxes[1].minZ - boxes[0].maxZ).toBeCloseTo(0.2);
    expect(boxes[2].minZ - boxes[1].maxZ).toBeCloseTo(0.2);
    // The only solid props inside the Arcade_Area are the three cabinets.
    const solidInArea = ROOM.props.filter(
      (p) => p.solid && p.box.minX >= area.minX && p.box.maxX <= area.maxX && p.box.minZ >= area.minZ && p.box.maxZ <= area.maxZ,
    );
    expect(solidInArea.map((p) => p.id).sort()).toEqual([...CABINET_IDS].sort());
  });

  it('moves the CRT stack and both crates out of the Arcade_Area, into the main room, clear of the doorways', () => {
    for (const id of ['crt-stack', 'crate-a', 'crate-b']) {
      const p = prop(id);
      expect(p.solid).toBe(true);
      expect(p.box.maxX).toBeLessThanOrEqual(5);
      expect(overlapsAny({ x: 4.4, z: -1.2 }, PLAYER_RADIUS, [p.box])).toBe(false);
      expect(overlapsAny({ x: 4.4, z: 1.2 }, PLAYER_RADIUS, [p.box])).toBe(false);
    }
  });

  it('lets the player reach an approach cell for each Station', () => {
    const cells = reachableCells(ROOM.start);
    expect(cells.length).toBeGreaterThan(0);
    for (const s of ROOM.stations) {
      const near = cells.filter(
        (c) => Math.hypot(c.x - s.anchor.x, c.z - s.anchor.z) <= INTERACTION_RANGE * 0.9,
      );
      expect(near.length).toBeGreaterThan(0);
    }
  });

  it('targets each Station (and each of the three cabinets) from a reachable cell in front of its face, excluding its own collider', () => {
    const cells = reachableCells(ROOM.start);
    for (const s of ROOM.stations) {
      const n = FRONT[s.facing ?? '+z'];
      // A cell 0.4 to 1.5 m straight out from the anchor along the facing direction.
      const c = cells.find((p) => {
        const along = (p.x - s.anchor.x) * n.x + (p.z - s.anchor.z) * n.z;
        const across = (p.x - s.anchor.x) * n.z - (p.z - s.anchor.z) * n.x;
        return along >= 0.4 && along <= 1.5 && Math.abs(across) < 0.05;
      });
      expect(c).toBeDefined();
      expect(selectInteractionTarget(c!, yawToward(c!, s.anchor), ROOM.stations, COLLIDERS)).toBe(s.id);
      // The selected entry is this very station, not another cabinet that shares the id.
      expect(selectInteractionStation(c!, yawToward(c!, s.anchor), ROOM.stations, COLLIDERS)).toBe(s);
    }
  });

  it('selects the nearest eligible cabinet, with ties going to the earlier entry in list order', () => {
    const [snake, maze, frequency] = arcadeStations();
    // The equidistant poses look sideways at a point between two cabinets, so this tie-order test uses the previous 35 deg cone
    // explicitly (gameplay-polish 3.4 tightened the default to 20 deg; tie-breaking does not depend on the cone width).
    const at = (p: Vec2, towards: Vec2) => selectInteractionStation(p, yawToward(p, towards), ROOM.stations, COLLIDERS, INTERACTION_RANGE, 35);
    // Directly in front of each cabinet, 1 m out: that cabinet is the nearest.
    expect(at({ x: 7.4, z: -1.2 }, snake.anchor)).toBe(snake);
    expect(at({ x: 7.4, z: 0 }, maze.anchor)).toBe(maze);
    expect(at({ x: 7.4, z: 1.2 }, frequency.anchor)).toBe(frequency);
    // Equidistant between two neighbours: the first in list order wins, and the id is still 'arcade'.
    expect(at({ x: 7.4, z: -0.6 }, { x: 8.4, z: -0.6 })).toBe(snake);
    expect(at({ x: 7.4, z: 0.6 }, { x: 8.4, z: 0.6 })).toBe(maze);
    expect(selectInteractionTarget({ x: 7.4, z: -0.6 }, yawToward({ x: 7.4, z: -0.6 }, { x: 8.4, z: -0.6 }), ROOM.stations, COLLIDERS, INTERACTION_RANGE, 35)).toBe('arcade');
  });

  it('estimates well under 20,000 triangles', () => {
    expect(estimateTriangles()).toBeLessThan(20000);
  });

  it('has the full archive content: 3 shelves, 2 furniture, 2 doors, 5 details', () => {
    const count = (k: string) => ROOM.props.filter((p) => p.kind === k).length;
    expect(count('shelf')).toBeGreaterThanOrEqual(3);
    expect(count('furniture')).toBeGreaterThanOrEqual(2);
    expect(count('detail')).toBeGreaterThanOrEqual(5);
    expect(ROOM.doors.length).toBeGreaterThanOrEqual(2);
    for (const p of ROOM.props) expect(typeof p.milestone).toBe('number');
  });

  it('adds solid props as Colliders and keeps non-solid details out', () => {
    for (const p of ROOM.props) expect(COLLIDERS.includes(colliderOf(p))).toBe(p.solid);
  });

  it('counts Colliders: 9 walls, 4 door frames and 17 solid props (three cabinets replace the cabinet and its companion, plus the record player of 34.1 and the floor loudspeaker of 35.1)', () => {
    expect(ROOM.walls).toHaveLength(9);
    expect(ROOM.props.filter((p) => p.solid)).toHaveLength(17); // 33.1: the record player is the 16th solid prop, 35.1: the loudspeaker the 17th
    expect(COLLIDERS).toHaveLength(9 + 4 + 17);
    for (const id of [...CABINET_IDS, 'crt-stack', 'crt-vhs', 'filing-cabinet-a', 'filing-cabinet-b', 'record-player', 'loudspeaker']) {
      expect(COLLIDERS).toContain(colliderOf(prop(id)));
    }
  });

  it('flanks a non-solid wall-mounted bulletin board with two tall filing cabinets on the north wall', () => {
    const a = prop('filing-cabinet-a');
    const b = prop('filing-cabinet-b');
    const board = prop('bulletin-board');
    for (const c of [a, b]) {
      expect(c.solid).toBe(true);
      expect(c.box.minZ).toBe(-4);
      expect(c.height).toBeCloseTo(1.4);
      expect(c.box.maxX - c.box.minX).toBeCloseTo(0.5);
      expect(c.box.maxZ - c.box.minZ).toBeCloseTo(0.6);
    }
    expect(board.solid).toBe(false);
    expect(COLLIDERS).not.toContain(board.box);
    expect(board.elevation).toBeCloseTo(1.1);
    expect(board.box.minX).toBeGreaterThanOrEqual(a.box.maxX);
    expect(board.box.maxX).toBeLessThanOrEqual(b.box.minX);
    expect((board.box.minX + board.box.maxX) / 2).toBeCloseTo(-2.25);
  });

  it('keeps every prop footprint inside the room bounds and the rug and tape boxes non-solid', () => {
    for (const p of ROOM.props) {
      expect(p.box.minX).toBeGreaterThanOrEqual(ROOM.bounds.minX);
      expect(p.box.maxX).toBeLessThanOrEqual(ROOM.bounds.maxX);
      expect(p.box.minZ).toBeGreaterThanOrEqual(ROOM.bounds.minZ);
      expect(p.box.maxZ).toBeLessThanOrEqual(ROOM.bounds.maxZ);
    }
    const rug = prop('rug');
    expect(rug.solid).toBe(false);
    expect(rug.elevation).toBeCloseTo(0.01);
    expect(rug.box.maxX - rug.box.minX).toBeCloseTo(3.2);
    expect(rug.box.maxZ - rug.box.minZ).toBeCloseTo(2.4);
    const island = prop('crt-vhs').box;
    expect((rug.box.minX + rug.box.maxX) / 2).toBeCloseTo((island.minX + island.maxX) / 2);
    expect((rug.box.minZ + rug.box.maxZ) / 2).toBeCloseTo(-1.3);
    expect(rug.box).toEqual({ minX: -1.6, maxX: 1.6, minZ: -2.5, maxZ: -0.1 });
    // The rug frames the console but touches neither the desk nor the north filing cabinets.
    for (const id of ['reception-desk', 'filing-cabinet-a', 'filing-cabinet-b']) {
      const o = prop(id).box;
      const hit = rug.box.minX < o.maxX && rug.box.maxX > o.minX && rug.box.minZ < o.maxZ && rug.box.maxZ > o.minZ;
      expect(hit, id).toBe(false);
    }
    for (const p of ROOM.props.filter((q) => q.id.startsWith('archive-boxes'))) expect(p.solid).toBe(false);
  });

  it('keeps at least 1.2 m of walkway on all four sides of the island (computed from the layout)', () => {
    const footprint = prop('crt-vhs').box;
    // The island Collider is its visible mesh (a few cm proud of the 1.8 x 0.6 m footprint): walkway distances are measured from it.
    const island = colliderOf(prop('crt-vhs'));
    const gap = (a: Aabb, b: Aabb) =>
      Math.hypot(
        Math.max(a.minX - b.maxX, b.minX - a.maxX, 0),
        Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ, 0),
      );
    const others = COLLIDERS.filter((c) => c !== island);
    expect(others.length).toBe(COLLIDERS.length - 1);
    // Pairwise: every other solid collider (walls, frames, props) is at least 1.2 m away.
    const nearest = Math.min(...others.map((c) => gap(island, c)));
    expect(nearest).toBeGreaterThanOrEqual(1.2 - 1e-9);
    // Grid: no point within 1.2 m of the island lies inside any other collider.
    const R = 1.2;
    for (let x = island.minX - R; x <= island.maxX + R; x += 0.05) {
      for (let z = island.minZ - R; z <= island.maxZ + R; z += 0.05) {
        const p = { x, z };
        if (distToBox(p, island) >= R || distToBox(p, island) === 0) continue;
        for (const c of others) expect(distToBox(p, c)).toBeGreaterThan(0);
      }
    }
    // Per side: desk 2.7 m south, filing cabinets 1.3 m north-west, north wall 1.9 m, shelves 3.7 m west.
    expect(gap(footprint, prop('reception-desk').box)).toBeCloseTo(2.7);
    expect(gap(footprint, prop('filing-cabinet-b').box)).toBeGreaterThanOrEqual(1.3 - 1e-9);
    expect(footprint.minZ - ROOM.bounds.minZ).toBeCloseTo(1.9);
    expect(gap(footprint, prop('shelf-a').box)).toBeGreaterThanOrEqual(3.7 - 1e-9);
  }, 120_000);

  it('leaves a 2.7 m unobstructed walkway between the console front and the reception desk', () => {
    // Footprints (the models' own boxes) are 2.7 m apart; the Colliders are the meshes, 2.6265 m apart (console front 0.0235 m, desk lip 0.05 m proud).
    expect(prop('reception-desk').box.minZ - prop('crt-vhs').box.maxZ).toBeCloseTo(2.7);
    const island = colliderOf(prop('crt-vhs'));
    const desk = colliderOf(prop('reception-desk'));
    const walk: Aabb = { minX: island.minX - PLAYER_RADIUS, maxX: island.maxX + PLAYER_RADIUS, minZ: island.maxZ, maxZ: desk.minZ };
    expect(walk.maxZ - walk.minZ).toBeGreaterThanOrEqual(2.2);
    expect(walk.maxZ - walk.minZ).toBeCloseTo(2.7 - 0.0235 - 0.05, 4);
    for (const c of COLLIDERS) {
      const hit = walk.minX < c.maxX && walk.maxX > c.minX && walk.minZ < c.maxZ && walk.maxZ > c.minZ;
      expect(hit).toBe(false);
    }
  });

  it('keeps the spawn and a 0.94 m disc around it clear of colliders (the south wall is exactly 1.0 m away, the desk top lip 0.95 m)', () => {
    expect(ROOM.start).toEqual({ x: 0, z: 3 });
    expect(overlapsAny(ROOM.start, 0.94, COLLIDERS)).toBe(false);
    expect(overlapsAny(ROOM.start, 1.2, COLLIDERS)).toBe(true);
  });

  it('places the three protruding manual interactables at x -4.52, as non-solid volumes that leave the 1.2 m west walkway clear (task 28.2)', () => {
    const manuals = INTERACTABLE_DEFS.filter((d) => d.kind === 'manual');
    expect(manuals.map((d) => d.id)).toEqual(['manual-snake', 'manual-maze', 'manual-frequency']);
    expect(manuals.map((d) => [d.anchor.x, d.anchor.z])).toEqual([
      [-4.52, 1.4],
      [-4.52, 1.8],
      [-4.52, 2.2],
    ]);
    const shelf = prop('shelf-b').box;
    for (const d of manuals) {
      // The volume is 0.29 x 0.085 m in plan, spine face at x -4.555 (0.045 m past the bookcase front at -4.6), not a collider.
      expect(d.collider).toEqual({ minX: -4.845, maxX: -4.555, minZ: expect.closeTo(d.anchor.z - 0.0425, 9), maxZ: expect.closeTo(d.anchor.z + 0.0425, 9) });
      expect(COLLIDERS.some((c) => c === d.collider)).toBe(false);
      expect(d.anchor.x).toBeGreaterThan(shelf.maxX);
      expect(d.anchor.x).toBeGreaterThan(d.collider!.maxX);
    }
    // No solid footprint stands in the 1.2 m strip in front of the bookcase (x -4.6 .. -3.4) along the manual row.
    // (The bookcase Collider ends at x -4.555: it includes the 0.045 m the manuals stand proud of the bookcase front.)
    for (const c of COLLIDERS) {
      expect(c.maxX <= -4.555 + 1e-9 || c.minX >= -3.4 - 1e-9 || c.maxZ <= 0.4 || c.minZ >= 2.6, `${JSON.stringify(c)}`).toBe(true);
    }
    // The books are not solid, so the reachable cells are exactly those of the bookcase alone: the cells in front of each book stay reachable.
    const cells = reachableCells(ROOM.start);
    for (const d of manuals) expect(cells.some((c) => Math.abs(c.x + 3.8) < 1e-6 && Math.abs(c.z - d.anchor.z) < 1e-6)).toBe(true);
    const nearest = Math.min(...cells.filter((c) => c.z >= 0.4 && c.z <= 2.6).map((c) => c.x));
    expect(nearest).toBeCloseTo(-4.555 + PLAYER_RADIUS, 1);
    expect(ROOM.props.filter((p) => p.solid).length).toBe(COLLIDERS.length - ROOM.walls.length - ROOM.doors.reduce((n, door) => n + door.frames.length, 0));
  });

  it('reaches both Stations and the area behind the island near the bulletin board and filing cabinets', () => {
    const cells = reachableCells(ROOM.start);
    const near = (x: number, z: number) => cells.some((c) => Math.hypot(c.x - x, c.z - z) < 0.06);
    for (const s of ROOM.stations) expect(cells.some((c) => Math.hypot(c.x - s.anchor.x, c.z - s.anchor.z) <= INTERACTION_RANGE * 0.9)).toBe(true);
    // Between the island back (z -2.1) and the cabinets (z -3.4), in front of the bulletin board (x -2.25).
    expect(near(-2.2, -2.8)).toBe(true);
    expect(near(0, -2.8)).toBe(true);
    expect(near(-1.25, -2.8)).toBe(true);
  });

  it('selects vhs from a reachable cell in front of the console, within range and cone', () => {
    const vhs = ROOM.stations.find((s) => s.id === 'vhs')!;
    const cells = reachableCells(ROOM.start);
    const c = cells.find((p) => Math.abs(p.x - vhs.anchor.x) < 0.05 && Math.abs(p.z - (vhs.anchor.z + 0.8)) < 0.05)!;
    expect(c).toBeDefined();
    expect(Math.hypot(c.x - vhs.anchor.x, c.z - vhs.anchor.z)).toBeLessThanOrEqual(INTERACTION_RANGE);
    expect(selectInteractionTarget(c, yawToward(c, vhs.anchor), ROOM.stations, COLLIDERS)).toBe('vhs');
    // A few degrees off to the side is still inside the cone.
    expect(selectInteractionTarget(c, yawToward(c, vhs.anchor) + 0.2, ROOM.stations, COLLIDERS)).toBe('vhs');
  });

  it('keeps the sign, runner and cable runs visual only', () => {
    for (const id of ['arcade-sign', 'arcade-runner', 'arcade-cable-a', 'arcade-cable-b']) {
      const p = prop(id);
      expect(p.solid).toBe(false);
      expect(COLLIDERS).not.toContain(p.box);
      expect(typeof p.milestone).toBe('number');
    }
  });

  it('hangs the sign above both doorways on the main-room side, clear of the arcade poster', () => {
    const sign = prop('arcade-sign');
    expect(sign.box.maxX).toBeLessThanOrEqual(5);
    expect(sign.elevation).toBeGreaterThanOrEqual(2.1);
    expect((sign.elevation ?? 0) + sign.height).toBeLessThanOrEqual(ROOM.height);
    for (const d of ROOM.doors) {
      const mid = (d.opening.minZ + d.opening.maxZ) / 2;
      expect(sign.box.minZ).toBeLessThanOrEqual(mid);
      expect(sign.box.maxZ).toBeGreaterThanOrEqual(mid);
    }
    const poster = prop('poster-arcade-area');
    const apart = sign.box.maxX < poster.box.minX || poster.box.maxX < sign.box.minX;
    expect(apart).toBe(true);
  });

  it('door frames block, openings do not', () => {
    for (const d of ROOM.doors) {
      for (const f of d.frames) expect(COLLIDERS).toContain(f);
      const mid = {
        x: (d.opening.minX + d.opening.maxX) / 2,
        z: (d.opening.minZ + d.opening.maxZ) / 2,
      };
      expect(overlapsAny(mid, PLAYER_RADIUS, COLLIDERS)).toBe(false);
      for (const f of d.frames) {
        const fc = { x: (f.minX + f.maxX) / 2, z: (f.minZ + f.maxZ) / 2 };
        expect(overlapsAny(fc, PLAYER_RADIUS, COLLIDERS)).toBe(true);
      }
    }
  });

  it('reaches the Arcade_Area and every Station from the start through the doors', () => {
    const cells = reachableCells(ROOM.start);
    // The player circle (0.35 m) stops at x = 8.05 in front of the cabinet faces (x = 8.4).
    expect(cells.some((c) => c.x > 7.9 && Math.abs(c.z) < 1)).toBe(true);
    for (const d of ROOM.doors) {
      const mid = { x: 5.15, z: (d.opening.minZ + d.opening.maxZ) / 2 };
      expect(cells.some((c) => Math.hypot(c.x - mid.x, c.z - mid.z) < 0.15)).toBe(true);
    }
    for (const s of ROOM.stations) {
      expect(cells.some((c) => Math.hypot(c.x - s.anchor.x, c.z - s.anchor.z) <= 1.8)).toBe(true);
    }
  });

  it('reaches a cell in front of every cabinet anchor through each door separately', () => {
    for (const [i, open] of ROOM.doors.entries()) {
      const other = ROOM.doors[1 - i];
      const cells = reachableCells(ROOM.start, [...COLLIDERS, closeDoor(other)]);
      // The closed door really is closed: nothing reachable inside its opening.
      const oz = (other.opening.minZ + other.opening.maxZ) / 2;
      expect(cells.some((c) => Math.abs(c.x - 5.15) < 0.15 && Math.abs(c.z - oz) < 0.15)).toBe(false);
      // The open door still leads to a cell right in front of each cabinet's west face.
      const mid = { x: 5.15, z: (open.opening.minZ + open.opening.maxZ) / 2 };
      expect(cells.some((c) => Math.hypot(c.x - mid.x, c.z - mid.z) < 0.15)).toBe(true);
      for (const a of arcadeStations()) {
        const front = cells.filter(
          (c) => c.x < a.anchor.x && a.anchor.x - c.x <= 1.0 && Math.abs(c.z - a.anchor.z) <= 0.3,
        );
        expect(front.length, `${a.arcadeGame} via ${open.id}`).toBeGreaterThan(0);
      }
      expect(cells.every((c) => !overlapsAny(c, PLAYER_RADIUS, COLLIDERS))).toBe(true);
    }
  });

  it('keeps a 1.2 m wide lane from each door to every cabinet anchor free of solid props', () => {
    let narrowest = Infinity;
    const tooNarrow: string[] = [];
    for (const a of arcadeStations()) {
      // Other solid props, including the neighbouring cabinets. The target cabinet's own collider is excluded.
      const solid = ROOM.props.filter((p) => p.solid && colliderOf(p) !== a.collider);
      for (const d of ROOM.doors) {
        const start = { x: 5.6, z: (d.opening.minZ + d.opening.maxZ) / 2 };
        // Doorway to a point 1 m in front of the cabinet, then straight in to the anchor.
        const approach = { x: a.anchor.x - 1.0, z: a.anchor.z };
        for (const [from, to] of [[start, approach], [approach, a.anchor]] as const) {
          for (let t = 0; t <= 1; t += 0.01) {
            const p = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
            for (const s of solid) {
              const gap = distToBox(p, colliderOf(s));
              narrowest = Math.min(narrowest, gap);
              if (gap < 0.6 - 1e-6) tooNarrow.push(`${a.arcadeGame} via ${d.id} vs ${s.id}: ${gap}`);
            }
          }
        }
      }
    }
    expect(tooNarrow).toEqual([]);
    // Half-width 0.6 m on each side of the centre line is a 1.2 m lane.
    expect(narrowest * 2).toBeGreaterThanOrEqual(1.2 - 1e-6);
  }, 120_000);

  it('keeps door openings from blocking line of sight to the cabinets on the same side and to the middle one', () => {
    const [snake, maze, frequency] = arcadeStations();
    const cells = reachableCells(ROOM.start);
    const pairs: Array<[(typeof ROOM.doors)[number], StationDef[]]> = [
      [ROOM.doors[0], [snake, maze]],
      [ROOM.doors[1], [maze, frequency]],
    ];
    for (const [d, targets] of pairs) {
      const z = doorSpot(d).z;
      const spot = cells.find((c) => Math.abs(c.x - 4.4) < 0.05 && Math.abs(c.z - z) < 0.05)!;
      expect(spot).toBeDefined();
      for (const a of targets) {
        for (const box of COLLIDERS) {
          if (box === a.collider) continue;
          expect(segmentIntersectsAabb(spot, a.anchor, box), `${d.id} -> ${a.arcadeGame}`).toBe(false);
        }
      }
    }
  });

  it('selects an arcade cabinet from just inside the Arcade_Area, in front of either doorway', () => {
    const [snake, maze, frequency] = arcadeStations();
    const cells = reachableCells(ROOM.start);
    for (const d of ROOM.doors) {
      const zMid = (d.opening.minZ + d.opening.maxZ) / 2;
      const spot = cells.find((c) => Math.abs(c.x - 6.8) < 0.05 && Math.abs(c.z - zMid * 0.5) < 0.05)!;
      expect(spot).toBeDefined();
      expect(Math.hypot(spot.x - maze.anchor.x, spot.z - maze.anchor.z)).toBeLessThanOrEqual(INTERACTION_RANGE);
      const picked = selectInteractionStation(spot, yawToward(spot, maze.anchor), ROOM.stations, COLLIDERS);
      expect([snake, maze, frequency]).toContain(picked);
      expect(selectInteractionTarget(spot, yawToward(spot, maze.anchor), ROOM.stations, COLLIDERS)).toBe('arcade');
    }
  });

  it('sees a cabinet through a doorway but not past the pillar or a door frame', () => {
    // The cabinets are more than 2 m from the doorways, so widen the range to test only occlusion.
    const far = 10;
    const [, maze] = arcadeStations();
    const throughDoor = { x: 4.4, z: -1.2 };
    expect(selectInteractionTarget(throughDoor, yawToward(throughDoor, maze.anchor), ROOM.stations, COLLIDERS, far)).toBe('arcade');
    const behindPillar = { x: 4.4, z: 0 };
    expect(selectInteractionTarget(behindPillar, yawToward(behindPillar, maze.anchor), ROOM.stations, COLLIDERS, far)).toBeNull();
    const behindWall = { x: 4.4, z: -2.5 };
    expect(selectInteractionTarget(behindWall, yawToward(behindWall, maze.anchor), ROOM.stations, COLLIDERS, far)).toBeNull();
  });

  it('keeps the power cables in the gaps between the cabinets, visual only', () => {
    const [a, b] = [prop('arcade-cable-a').box, prop('arcade-cable-b').box];
    expect(a.minZ).toBeGreaterThanOrEqual(prop('arcade-snake').box.maxZ);
    expect(a.maxZ).toBeLessThanOrEqual(prop('arcade-maze').box.minZ);
    expect(b.minZ).toBeGreaterThanOrEqual(prop('arcade-maze').box.maxZ);
    expect(b.maxZ).toBeLessThanOrEqual(prop('arcade-frequency').box.minZ);
  });
});

describe('record player: Hi-Fi table (tasks 33.1, 34.1)', () => {
  const rp = prop('record-player');
  const couch = prop('couch');
  const overlapXZ = (a: Aabb, b: Aabb) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  /** The record player's old north-wall spot (task 33.1): it must be free again. */
  const OLD_SPOT: Aabb = { minX: 2.2, maxX: 3.1, minZ: -4, maxZ: -3.55 };
  /** West light of Lighting.tsx (x, y, z), repeated here because the layout test does not import scene code. */
  const WEST_LIGHT = [-2.6, 2.3, 0.2] as const;

  it('is a solid 1.25 x 0.45 m Hi-Fi table (prop height 0.95 m: LP sleeve tops) against the south wall, facing -z, inside the main room', () => {
    expect(rp.kind).toBe('furniture');
    expect(rp.solid).toBe(true);
    expect(rp.facing).toBe('-z');
    expect(rp.height).toBeCloseTo(0.95);
    expect(rp.box).toEqual({ minX: -2.1, maxX: -0.85, minZ: 3.55, maxZ: 4 });
    expect(rp.box.maxX - rp.box.minX).toBeCloseTo(1.25);
    expect(rp.box.maxZ - rp.box.minZ).toBeCloseTo(0.45);
    expect(COLLIDERS).toContain(rp.box);
    // Inside the main room, with its back on the south wall plane (z 4) and touching no wall Collider.
    expect(rp.box.minX).toBeGreaterThanOrEqual(-4.6);
    expect(rp.box.maxX).toBeLessThanOrEqual(4.85);
    expect(rp.box.minZ).toBeGreaterThanOrEqual(-4);
    expect(rp.box.maxZ).toBe(4);
    expect(ROOM.walls.filter((w) => overlapXZ(w, rp.box))).toHaveLength(0);
  });

  it('stands beside the couch: starts at its east edge, within 0.2 m of its footprint, without overlapping it', () => {
    expect(overlapXZ(couch.box, rp.box)).toBe(false);
    expect(rp.box.minX).toBeGreaterThanOrEqual(couch.box.maxX - 1e-9);
    // Gap between the two footprints (x touching, 0.15 m in z).
    const gap = Math.hypot(Math.max(couch.box.minX - rp.box.maxX, rp.box.minX - couch.box.maxX, 0), Math.max(couch.box.minZ - rp.box.maxZ, rp.box.minZ - couch.box.maxZ, 0));
    expect(gap).toBeCloseTo(0.15, 9);
    expect(gap).toBeLessThanOrEqual(0.2);
    // The table sits in the lit lounge: its top centre is 4.06 m (3D) from the west light, inside its 8.5 m range.
    const top = { x: (rp.box.minX + rp.box.maxX) / 2, y: 0.75, z: (rp.box.minZ + rp.box.maxZ) / 2 };
    const d3 = Math.hypot(top.x - WEST_LIGHT[0], top.y - WEST_LIGHT[1], top.z - WEST_LIGHT[2]);
    expect(d3).toBeLessThan(4.2);
    expect(d3).toBeLessThan(8.5);
  });

  it('frees the old north-wall spot: nothing solid overlaps it and its front floor is reachable again', () => {
    for (const p of ROOM.props) {
      if (!p.solid) continue;
      expect(overlapXZ(p.box, OLD_SPOT), p.id).toBe(false);
    }
    for (const c of COLLIDERS) expect(overlapXZ(c, OLD_SPOT)).toBe(false);
    const cells = reachableCells(ROOM.start);
    expect(cells.some((c) => Math.abs(c.x - 2.6) < 1e-6 && Math.abs(c.z + 3.6) < 1e-6)).toBe(true);
    expect(cells.some((c) => Math.abs(c.x - 2.6) < 1e-6 && Math.abs(c.z + 3.0) < 1e-6)).toBe(true);
  });

  it('overlaps no other floor-standing prop footprint (only elevated wall items hang above it)', () => {
    for (const p of ROOM.props) {
      if (p === rp || !overlapXZ(p.box, rp.box)) continue;
      expect(p.elevation ?? 0, p.id).toBeGreaterThanOrEqual(rp.height);
    }
  });

  it('stays clear of the doorways, the west bookcases, the spawn disc, the desk and the island walkways', () => {
    for (const d of ROOM.doors) expect(distToBox({ x: (d.opening.minX + d.opening.maxX) / 2, z: (d.opening.minZ + d.opening.maxZ) / 2 }, rp.box)).toBeGreaterThan(5);
    for (const id of ['shelf-a', 'shelf-b']) expect(prop(id).box.maxX).toBeLessThan(rp.box.minX - 2.4);
    // The spawn disc: 0.99 m around (0, 3) stays free (the closest corner of the table is 1.0125 m away).
    expect(distToBox(ROOM.start, rp.box)).toBeCloseTo(Math.hypot(0.85, 0.55), 9);
    expect(distToBox(ROOM.start, rp.box)).toBeGreaterThan(0.99);
    expect(overlapsAny(ROOM.start, 0.99, [rp.box])).toBe(false);
    const island = prop('crt-vhs').box;
    const gap = Math.hypot(Math.max(island.minX - rp.box.maxX, rp.box.minX - island.maxX, 0), Math.max(island.minZ - rp.box.maxZ, rp.box.minZ - island.maxZ, 0));
    expect(gap).toBeGreaterThanOrEqual(1.2);
    // The reception desk keeps a wide open walkway to the table.
    expect(rp.box.minZ - prop('reception-desk').box.maxZ).toBeGreaterThanOrEqual(1.2);
  });

  it('is reachable: many cells within 2.2 m in front of the anchor, and the lounge around it is not sealed off', () => {
    const def = INTERACTABLE_DEFS.find((d) => d.id === 'record-player')!;
    expect(def.anchor.x).toBeCloseTo(-1.475, 9);
    expect(def.anchor.z).toBe(3.55);
    const cells = reachableCells(ROOM.start);
    // Cells straight in front of the table (across its width, toward -z) within the 2.2 m interaction range.
    const front = cells.filter((c) => c.z < def.anchor.z && Math.abs(c.x - def.anchor.x) <= 0.6 && Math.hypot(c.x - def.anchor.x, c.z - def.anchor.z) <= 2.2);
    expect(front.length).toBeGreaterThan(20);
    // The closest cell stops one player radius in front of the table.
    expect(Math.min(...front.map((c) => def.anchor.z - c.z))).toBeGreaterThanOrEqual(PLAYER_RADIUS - 1e-9);
    // The couch front and the floor east of the table (toward the spawn) are still walkable, and so are the cells the lamp and spawn tests use.
    const at = (x: number, z: number) => cells.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6);
    expect(at(-3, 2.2)).toBe(true);
    expect(at(-1.3, 2.6)).toBe(true);
    expect(at(-0.5, 3.4)).toBe(true);
    expect(at(0, 3)).toBe(true);
  });
});
describe('floor loudspeaker beside the two-tier console (task 35.1)', () => {
  const sp = prop('loudspeaker');
  const rp = prop('record-player');
  const couch = prop('couch');
  const overlapXZ = (a: Aabb, b: Aabb) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

  it('keeps the console exactly where it was: 1.25 x 0.45 m at x -2.1..-0.85, z 3.55..4, facing -z, prop height 0.95 m, anchor and spawn distance unchanged', () => {
    expect(rp.box).toEqual({ minX: -2.1, maxX: -0.85, minZ: 3.55, maxZ: 4 });
    expect(rp.solid).toBe(true);
    expect(rp.facing).toBe('-z');
    expect(rp.height).toBeCloseTo(0.95);
    expect(COLLIDERS).toContain(rp.box);
    const def = INTERACTABLE_DEFS.find((d) => d.id === 'record-player')!;
    expect(def.anchor.x).toBeCloseTo(-1.475, 9);
    expect(def.anchor.z).toBe(3.55);
    expect(def.collider).toBe(rp.box);
    expect(distToBox(ROOM.start, rp.box)).toBeCloseTo(Math.hypot(0.85, 0.55), 9);
  });

  it('is a solid 0.34 x 0.32 m, 0.96 m tall floor-standing prop with its back on the south wall, facing -z, inside the main room, and not interactable', () => {
    expect(sp.kind).toBe('furniture');
    expect(sp.solid).toBe(true);
    expect(sp.facing).toBe('-z');
    expect(sp.height).toBeCloseTo(0.96);
    expect(sp.elevation ?? 0).toBe(0);
    expect(sp.box).toEqual({ minX: -2.49, maxX: -2.15, minZ: 3.68, maxZ: 4 });
    expect(sp.box.maxX - sp.box.minX).toBeCloseTo(0.34);
    expect(sp.box.maxZ - sp.box.minZ).toBeCloseTo(0.32);
    // The Collider is the 2 mm shorter mesh footprint (z 3.682..4), see colliderFit.test.ts.
    expect(COLLIDERS).toContain(colliderOf(sp));
    expect(sp.box.maxZ).toBe(4);
    expect(sp.box.minX).toBeGreaterThanOrEqual(-4.6);
    expect(sp.box.maxX).toBeLessThanOrEqual(4.85);
    expect(sp.box.minZ).toBeGreaterThanOrEqual(-4);
    expect(ROOM.walls.filter((w) => overlapXZ(w, sp.box))).toHaveLength(0);
    // Not a Station and not an interactable.
    expect(ROOM.stations.some((s) => (s.id as string) === 'loudspeaker')).toBe(false);
    expect(INTERACTABLE_DEFS.some((d) => (d.id as string) === 'loudspeaker')).toBe(false);
  });

  it('stands beside the console on the couch side without overlapping the couch, the console or any other prop, and keeps a 5 cm gap to the console', () => {
    expect(overlapXZ(sp.box, couch.box)).toBe(false);
    expect(overlapXZ(sp.box, rp.box)).toBe(false);
    for (const p of ROOM.props) {
      if (p === sp || !overlapXZ(p.box, sp.box)) continue;
      expect(p.elevation ?? 0, p.id).toBeGreaterThanOrEqual(sp.height);
    }
    // West of the console, east of the couch's west end: on the couch side of the console, and 0.28 m clear of the couch back (z 3.4).
    expect(sp.box.maxX).toBeLessThanOrEqual(rp.box.minX);
    expect(rp.box.minX - sp.box.maxX).toBeCloseTo(0.05, 9);
    expect(sp.box.minX).toBeGreaterThanOrEqual(couch.box.minX);
    expect(sp.box.minZ - couch.box.maxZ).toBeCloseTo(0.28, 9);
    expect(Math.abs((sp.box.minZ + sp.box.maxZ) / 2 - (rp.box.minZ + rp.box.maxZ) / 2)).toBeLessThan(0.3);
    // It is no closer to the spawn than the console, and clear of the spawn disc, every doorway, the island and the desk walkway.
    expect(overlapsAny(ROOM.start, 0.99, [sp.box])).toBe(false);
    expect(distToBox(ROOM.start, sp.box)).toBeGreaterThan(distToBox(ROOM.start, rp.box));
    for (const d of ROOM.doors) expect(distToBox({ x: (d.opening.minX + d.opening.maxX) / 2, z: (d.opening.minZ + d.opening.maxZ) / 2 }, sp.box)).toBeGreaterThan(5);
    const island = prop('crt-vhs').box;
    const gap = Math.hypot(Math.max(island.minX - sp.box.maxX, sp.box.minX - island.maxX, 0), Math.max(island.minZ - sp.box.maxZ, sp.box.minZ - island.maxZ, 0));
    expect(gap).toBeGreaterThanOrEqual(1.2);
    expect(sp.box.minZ - prop('reception-desk').box.maxZ).toBeGreaterThanOrEqual(1.2);
    for (const id of ['shelf-a', 'shelf-b']) expect(prop(id).box.maxX).toBeLessThan(sp.box.minX - 0.5);
  });

  it('leaves the lounge reachable: the record player front, the couch front, the floor toward the spawn and the old test cells are all still walkable', () => {
    const cells = reachableCells(ROOM.start);
    const at = (x: number, z: number) => cells.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6);
    expect(at(-3, 2.2)).toBe(true);
    expect(at(-1.3, 2.6)).toBe(true);
    expect(at(-0.5, 3.4)).toBe(true);
    expect(at(0, 3)).toBe(true);
    // The floor in front of the console and in front of the speaker (z below 3.25) is reachable; the pocket behind the couch was never a destination.
    expect(cells.filter((c) => c.z < 3.25 && c.x >= -2.6 && c.x <= -0.9 && c.z > 2.9).length).toBeGreaterThan(5);
    // No reachable cell overlaps the speaker.
    expect(cells.every((c) => !overlapsAny(c, PLAYER_RADIUS, [sp.box]))).toBe(true);
    // The reachable area did not shrink anywhere in front of the console: every cell within 2.2 m of its anchor that is not in the speaker's pocket is still there.
    const def = INTERACTABLE_DEFS.find((d) => d.id === 'record-player')!;
    const front = cells.filter((c) => c.z < def.anchor.z && Math.abs(c.x - def.anchor.x) <= 0.6 && Math.hypot(c.x - def.anchor.x, c.z - def.anchor.z) <= 2.2);
    expect(front.length).toBeGreaterThan(20);
  });
});
describe('desk lamps (task 23.1)', () => {
  it('has the left banker lamp and the right table lamp as non-solid props on the reception desk', () => {
    const desk = prop('reception-desk');
    const left = prop('desk-lamp-left');
    const right = prop('desk-lamp-right');
    expect(left).toBeDefined();
    expect(right).toBeDefined();
    for (const lamp of [left, right]) {
      expect(lamp.solid).toBe(false);
      expect(lamp.box.minX).toBeGreaterThanOrEqual(desk.box.minX);
      expect(lamp.box.maxX).toBeLessThanOrEqual(desk.box.maxX);
      expect(lamp.box.minZ).toBeGreaterThanOrEqual(desk.box.minZ);
      expect(lamp.box.maxZ).toBeLessThanOrEqual(desk.box.maxZ);
      expect(COLLIDERS).not.toContain(lamp.box);
      expect(COLLIDERS.some((c) => c.minX === lamp.box.minX && c.maxX === lamp.box.maxX && c.minZ === lamp.box.minZ && c.maxZ === lamp.box.maxZ)).toBe(false);
    }
    expect(left.box.maxX).toBeLessThan(right.box.minX);
    expect(left.box.maxX).toBeLessThan(0);
    expect(right.box.minX).toBeGreaterThan(0);
  });
});
