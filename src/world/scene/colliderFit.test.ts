// movement-feel-attract 1.1: every solid prop Collider is the union footprint of its visible mesh (Requirements 1.2, 1.3, 1.4, 1.8).
// The footprint is re-derived here from the model parts in modelDetail.ts (and the bookcase instances), so a model change that sticks out of
// its Collider, or a Collider that grows past its model, fails this test.
import { describe, expect, it } from 'vitest';
import { COLLIDERS, ROOM } from '../layout/roomLayout';
import { CAMERA_FOV_DEG, CAMERA_NEAR, PLAYER_RADIUS } from '../logic/constants';
import type { Aabb } from '../worldTypes';
import { facingFrame } from './assetPlacement';
import { DOOR_DETAIL_LIMIT, declaredObjects, doorDetailParts, orientedHalfExtents, shelfContents, trimParts, type Part, type Vec3 } from './modelDetail';

/** Declared model objects that make up each solid prop. Positions are world coordinates, except for LOCAL props (built in the facing frame). */
const OBJECTS: Readonly<Record<string, readonly string[]>> = {
  'reception-desk': ['desk'],
  'shelf-a': ['shelf-a'],
  'shelf-b': ['shelf-b'],
  'shelf-c': ['shelf-c'],
  'crt-vhs': ['crt-television', 'vcr-deck', 'media-console', 'console-tapes', 'reference-monitor', 'console-cables'],
  'filing-cabinet-a': ['filing-cabinet-a'],
  'filing-cabinet-b': ['filing-cabinet-b'],
  'arcade-snake': ['arcade-snake'],
  'arcade-maze': ['arcade-maze'],
  'arcade-frequency': ['arcade-frequency'],
  'crt-stack': ['crt-stack'],
  'record-player': ['record-player'],
  loudspeaker: ['loudspeaker'],
  'abandoned-chair': ['armchair'],
  couch: ['couch'],
  'crate-a': ['crate-a'],
  'crate-b': ['crate-b'],
};
const LOCAL = new Set(['arcade-snake', 'arcade-maze', 'arcade-frequency', 'crt-stack', 'record-player', 'loudspeaker']);
const SHELVES = new Set(['shelf-a', 'shelf-b', 'shelf-c']);
/** Flat decals and light volumes are not solid shapes. */
const NOT_SOLID_GEO = new Set(['plane', 'disc', 'cone', 'lampCone']);
const TOL = 1e-6;

function propById(id: string) {
  const p = ROOM.props.find((q) => q.id === id);
  if (!p) throw new Error(`Missing prop ${id}`);
  return p;
}

/** Floor-plane footprint of everything visible that belongs to the prop, clipped to the room (parts buried in a wall are invisible). */
function meshFootprint(id: string): Aabb {
  const p = propById(id);
  const frame = facingFrame(p.box, p.facing);
  const yaw = frame.rotationY;
  const objs = declaredObjects();
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const add = (x0: number, x1: number, z0: number, z1: number) => {
    minX = Math.min(minX, x0);
    maxX = Math.max(maxX, x1);
    minZ = Math.min(minZ, z0);
    maxZ = Math.max(maxZ, z1);
  };
  for (const name of OBJECTS[id]) {
    const o = objs.find((q) => q.name === name);
    if (!o) throw new Error(`Missing declared object ${name}`);
    for (const part of o.parts as Part[]) {
      if (NOT_SOLID_GEO.has(part.geo)) continue;
      let [hx, , hz] = orientedHalfExtents(part.scale as Vec3, part.rot ?? [0, 0, 0]);
      let [x, , z] = part.pos;
      if (LOCAL.has(id)) {
        // three.js rotation about Y: x' = x cos + z sin, z' = -x sin + z cos. Facings are multiples of 90 degrees, so the half extents swap or stay.
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        const wx = x * c + z * s;
        const wz = -x * s + z * c;
        x = wx + frame.position[0];
        z = wz + frame.position[2];
        if (Math.abs(s) > 0.5) [hx, hz] = [hz, hx];
      }
      add(x - hx, x + hx, z - hz, z + hz);
    }
  }
  if (SHELVES.has(id)) {
    for (const b of shelfContents(id, p.box, p.height).instances) {
      const h = orientedHalfExtents(b.size, b.rot);
      add(b.pos[0] - h[0], b.pos[0] + h[0], b.pos[2] - h[2], b.pos[2] + h[2]);
    }
  }
  const room = ROOM.bounds;
  return { minX: Math.max(minX, room.minX), maxX: Math.min(maxX, room.maxX), minZ: Math.max(minZ, room.minZ), maxZ: Math.min(maxZ, room.maxZ) };
}

/** The Collider of each solid prop: COLLIDERS lists walls, door frames, then the solid props in PROPS order. */
function colliderOfProp(id: string): Aabb {
  const solid = ROOM.props.filter((p) => p.solid);
  const offset = ROOM.walls.length + ROOM.doors.reduce((n, d) => n + d.frames.length, 0);
  const i = solid.findIndex((p) => p.id === id);
  if (i < 0) throw new Error(`Prop ${id} is not solid`);
  return COLLIDERS[offset + i];
}

const f = (v: number) => v.toFixed(4);

describe('movement-feel-attract 1.1: Colliders fit the visible meshes', () => {
  it('lists a mesh for every solid prop (a new solid prop must be added to this audit)', () => {
    expect(Object.keys(OBJECTS).sort()).toEqual(ROOM.props.filter((p) => p.solid).map((p) => p.id).sort());
  });

  it('every solid prop Collider contains its visible mesh footprint (crates and furniture included)', () => {
    const bad: string[] = [];
    for (const id of Object.keys(OBJECTS)) {
      const c = colliderOfProp(id);
      const m = meshFootprint(id);
      if (c.minX > m.minX + TOL) bad.push(`${id}: collider minX ${f(c.minX)} > mesh ${f(m.minX)}`);
      if (c.maxX < m.maxX - TOL) bad.push(`${id}: collider maxX ${f(c.maxX)} < mesh ${f(m.maxX)}`);
      if (c.minZ > m.minZ + TOL) bad.push(`${id}: collider minZ ${f(c.minZ)} > mesh ${f(m.minZ)}`);
      if (c.maxZ < m.maxZ - TOL) bad.push(`${id}: collider maxZ ${f(c.maxZ)} < mesh ${f(m.maxZ)}`);
    }
    expect(bad).toEqual([]);
  });

  it('no Collider is larger than its mesh footprint by more than 0.2 mm (no invisible blocks)', () => {
    const bad: string[] = [];
    for (const id of Object.keys(OBJECTS)) {
      const c = colliderOfProp(id);
      const m = meshFootprint(id);
      const slack = 2e-4;
      if (m.minX - c.minX > slack) bad.push(`${id}: ${f(m.minX - c.minX)} m of empty collider on -x`);
      if (c.maxX - m.maxX > slack) bad.push(`${id}: ${f(c.maxX - m.maxX)} m of empty collider on +x`);
      if (m.minZ - c.minZ > slack) bad.push(`${id}: ${f(m.minZ - c.minZ)} m of empty collider on -z`);
      if (c.maxZ - m.maxZ > slack) bad.push(`${id}: ${f(c.maxZ - m.maxZ)} m of empty collider on +z`);
    }
    expect(bad).toEqual([]);
  });

  it('the crate Colliders equal the crate meshes exactly', () => {
    for (const id of ['crate-a', 'crate-b']) {
      const c = colliderOfProp(id);
      const m = meshFootprint(id);
      expect(c.minX).toBeCloseTo(m.minX, 6);
      expect(c.maxX).toBeCloseTo(m.maxX, 6);
      expect(c.minZ).toBeCloseTo(m.minZ, 6);
      expect(c.maxZ).toBeCloseTo(m.maxZ, 6);
    }
  });

  it('walls and door jambs are their own meshes; only skirting (2 cm) and door plates (1 cm) stand proud of them', () => {
    // Skirting boards are the only wall dressing that reaches floor level; crown trim hangs at the ceiling, far above the eye.
    const skirting = trimParts().filter((p) => p.mat === 'skirting');
    expect(skirting.length).toBe(ROOM.walls.length + ROOM.doors.reduce((n, d) => n + d.frames.length, 0));
    const solids: readonly Aabb[] = [...ROOM.walls, ...ROOM.doors.flatMap((d) => d.frames)];
    const protrusion = (p: Part, b: Aabb) =>
      Math.max(b.minX - (p.pos[0] - p.scale[0] / 2), p.pos[0] + p.scale[0] / 2 - b.maxX, b.minZ - (p.pos[2] - p.scale[2] / 2), p.pos[2] + p.scale[2] / 2 - b.maxZ);
    skirting.forEach((p, i) => expect(protrusion(p, solids[i])).toBeLessThanOrEqual(0.02 + TOL));
    for (const p of doorDetailParts()) {
      const owner = solids.find((b) => p.pos[0] >= b.minX - DOOR_DETAIL_LIMIT && p.pos[0] <= b.maxX + DOOR_DETAIL_LIMIT && p.pos[2] >= b.minZ - TOL && p.pos[2] <= b.maxZ + TOL);
      expect(owner, 'door plate sits on a wall or jamb').toBeDefined();
      expect(protrusion(p, owner!)).toBeLessThanOrEqual(DOOR_DETAIL_LIMIT + TOL);
    }
  });
});

describe('movement-feel-attract 1.1: doorways against the 0.42 m player', () => {
  it('uses a 0.21 m radius, so the player is 0.42 m wide', () => {
    expect(PLAYER_RADIUS).toBe(0.21);
  });

  it('each opening is more than three player widths wide, and a circle fits the 0.5 m notch between the jambs and the pillar', () => {
    const diameter = 2 * PLAYER_RADIUS;
    for (const d of ROOM.doors) {
      expect(d.opening.maxZ - d.opening.minZ).toBeGreaterThan(3 * diameter);
      const [a, b] = d.frames;
      expect(b.minZ - a.maxZ).toBeCloseTo(d.opening.maxZ - d.opening.minZ, 9);
    }
    const [first, second] = ROOM.doors;
    const notch = second.frames[0].minZ - first.frames[1].maxZ;
    expect(notch).toBeCloseTo(0.5, 9);
    expect(notch).toBeGreaterThan(diameter);
  });
});

describe('movement-feel-attract 1.1: camera near plane against the 0.21 m radius', () => {
  it('keeps the FOV at 70 degrees and the near plane in 0.05..0.1 m', () => {
    expect(CAMERA_FOV_DEG).toBe(70);
    expect(CAMERA_NEAR).toBeGreaterThanOrEqual(0.05);
    expect(CAMERA_NEAR).toBeLessThanOrEqual(0.1);
  });

  it('the far corner of the near-plane rectangle stays inside the closest a player can stand to a wall or furniture face, up to a 32:9 window', () => {
    const tanHalf = Math.tan((CAMERA_FOV_DEG / 2) * (Math.PI / 180));
    for (const aspect of [4 / 3, 16 / 9, 21 / 9, 32 / 9]) {
      const corner = CAMERA_NEAR * Math.sqrt(1 + (tanHalf * aspect) ** 2 + tanHalf ** 2);
      expect(corner, `aspect ${aspect.toFixed(2)}`).toBeLessThan(PLAYER_RADIUS - 0.03);
    }
  });

  it('WorldCanvas takes the FOV and the near plane from the constants', () => {
    const src = Object.values(import.meta.glob('./WorldCanvas.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
    expect(src).toContain('fov: CAMERA_FOV_DEG');
    expect(src).toContain('near: CAMERA_NEAR');
  });
});
