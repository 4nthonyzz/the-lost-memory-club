import { describe, expect, it } from 'vitest';
import { COLLIDERS, INTERACTABLE_DEFS, PROP_INTERACTION_RANGE, ROOM, STATION_DEFS, colliderOf, reachableCells } from '../layout/roomLayout';
import type { Aabb, InteractableDef, StationDef } from '../worldTypes';
import { INTERACTION_CONE_DEG, INTERACTION_RANGE } from './constants';
import {
  COLLECTIBLE_CONE_DEG,
  COLLECTIBLE_RANGE_M,
  segmentIntersectsAabb,
  selectInteractionStation,
  selectInteractionTarget,
  selectInteractionTargetAll,
} from './targeting';

// Player at origin, yaw 0 looks toward -z.
const ORIGIN = { x: 0, z: 0 };

function station(id: 'vhs' | 'arcade', x: number, z: number): StationDef {
  // Own collider sits behind the anchor (further from the player at origin).
  const collider: Aabb = { minX: x - 0.4, maxX: x + 0.4, minZ: z - 0.5, maxZ: z };
  return { id, anchor: { x, z }, collider };
}

describe('segmentIntersectsAabb', () => {
  const box: Aabb = { minX: -1, maxX: 1, minZ: -3, maxZ: -2 };

  it('detects a crossing segment', () => {
    expect(segmentIntersectsAabb({ x: 0, z: 0 }, { x: 0, z: -5 }, box)).toBe(true);
  });

  it('misses a segment that stops short or passes beside', () => {
    expect(segmentIntersectsAabb({ x: 0, z: 0 }, { x: 0, z: -1.9 }, box)).toBe(false);
    expect(segmentIntersectsAabb({ x: 2, z: 0 }, { x: 2, z: -5 }, box)).toBe(false);
  });

  it('counts touching the boundary as intersecting', () => {
    expect(segmentIntersectsAabb({ x: 0, z: 0 }, { x: 0, z: -2 }, box)).toBe(true);
  });

  it('handles a degenerate (point) segment inside and outside', () => {
    expect(segmentIntersectsAabb({ x: 0, z: -2.5 }, { x: 0, z: -2.5 }, box)).toBe(true);
    expect(segmentIntersectsAabb({ x: 0, z: 0 }, { x: 0, z: 0 }, box)).toBe(false);
  });
});

describe('selectInteractionTarget', () => {
  it('returns null with no stations', () => {
    expect(selectInteractionTarget(ORIGIN, 0, [], [])).toBeNull();
  });

  it('selects a Station in front within range', () => {
    const s = station('vhs', 0, -1.5);
    expect(selectInteractionTarget(ORIGIN, 0, [s], [s.collider])).toBe('vhs');
  });

  it('treats a Station exactly at range as eligible and beyond as not', () => {
    const at = station('vhs', 0, -INTERACTION_RANGE);
    const beyond = station('vhs', 0, -INTERACTION_RANGE - 0.01);
    expect(selectInteractionTarget(ORIGIN, 0, [at], [at.collider])).toBe('vhs');
    expect(selectInteractionTarget(ORIGIN, 0, [beyond], [beyond.collider])).toBeNull();
  });

  it('treats yaw exactly at the cone edge as eligible and beyond as not', () => {
    const s = station('vhs', 0, -1.5);
    const edge = (INTERACTION_CONE_DEG * Math.PI) / 180;
    expect(selectInteractionTarget(ORIGIN, edge, [s], [s.collider])).toBe('vhs');
    expect(selectInteractionTarget(ORIGIN, -edge, [s], [s.collider])).toBe('vhs');
    expect(selectInteractionTarget(ORIGIN, edge + 0.01, [s], [s.collider])).toBeNull();
  });

  it('returns null when the Station is behind the player', () => {
    const s = station('vhs', 0, -1.5);
    expect(selectInteractionTarget(ORIGIN, Math.PI, [s], [s.collider])).toBeNull();
  });

  it('excludes a Station when a Collider lies between player and anchor', () => {
    const s = station('vhs', 0, -1.8);
    const wall: Aabb = { minX: -1, maxX: 1, minZ: -1.2, maxZ: -1.0 };
    expect(selectInteractionTarget(ORIGIN, 0, [s], [s.collider, wall])).toBeNull();
  });

  it('does not let the Station own Collider occlude itself', () => {
    const s = station('arcade', 0, -1.5);
    // Passed as a separate copy with equal values.
    expect(selectInteractionTarget(ORIGIN, 0, [s], [{ ...s.collider }])).toBe('arcade');
  });

  it('picks the nearest of two eligible Stations', () => {
    const far = station('vhs', 0, -1.9);
    const near = station('arcade', 0.2, -1.0);
    expect(selectInteractionTarget(ORIGIN, 0, [far, near], [far.collider, near.collider])).toBe('arcade');
  });

  it('breaks distance ties by list order', () => {
    const a = station('vhs', -1, 0);
    const b = station('arcade', 1, 0);
    // Yaw 0 with both at 90 degrees: widen the cone so both qualify.
    expect(selectInteractionTarget(ORIGIN, 0, [a, b], [], 2, 180)).toBe('vhs');
    expect(selectInteractionTarget(ORIGIN, 0, [b, a], [], 2, 180)).toBe('arcade');
  });

  it('is unaffected by pitch because pitch is not an input', () => {
    const s = station('vhs', 0, -1.5);
    expect(selectInteractionTarget.length).toBeGreaterThanOrEqual(4);
    expect(selectInteractionTarget(ORIGIN, 0, [s], [])).toBe('vhs');
  });
});

describe('selectInteractionTargetAll (stations and world-local props, task 23.2)', () => {
  const prop = (id: InteractableDef['id'], x: number, z: number, kind: InteractableDef['kind'] = 'lamp'): InteractableDef => ({
    id,
    kind,
    anchor: { x, z },
    range: PROP_INTERACTION_RANGE,
  });
  const kindOf = (t: ReturnType<typeof selectInteractionTargetAll>) =>
    t === null ? null : t.type === 'station' ? `station:${t.station.id}` : `prop:${t.prop.id}`;

  it('selects a prop within 2.2 m and the cone, and not beyond 2.2 m or outside the cone', () => {
    const at = prop('desk-lamp-left', 0, -PROP_INTERACTION_RANGE);
    const beyond = prop('desk-lamp-left', 0, -PROP_INTERACTION_RANGE - 0.01);
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [], [at], []))).toBe('prop:desk-lamp-left');
    expect(selectInteractionTargetAll(ORIGIN, 0, [], [beyond], [])).toBeNull();
    // 2.1 m: inside the prop range although outside the 2.0 m Station range.
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [], [prop('desk-lamp-right', 0, -2.1)], []))).toBe('prop:desk-lamp-right');
    expect(selectInteractionTargetAll(ORIGIN, Math.PI, [], [at], [])).toBeNull();
  });

  it('applies line of sight to props and ignores the prop own collider', () => {
    const own: Aabb = { minX: -0.5, maxX: 0.5, minZ: -1.8, maxZ: -1.2 };
    const p = { ...prop('desk-lamp-left', 0, -1.5), collider: own };
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [], [p], [{ ...own }]))).toBe('prop:desk-lamp-left');
    const wall: Aabb = { minX: -1, maxX: 1, minZ: -1.0, maxZ: -0.9 };
    expect(selectInteractionTargetAll(ORIGIN, 0, [], [p], [own, wall])).toBeNull();
  });

  it('nearest wins between a Station and a prop; a prop never steals a nearer Station', () => {
    const s = station('vhs', 0, -1.0);
    const farProp = prop('desk-lamp-left', 0.1, -1.8);
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [s], [farProp], [s.collider]))).toBe('station:vhs');
    const nearProp = prop('desk-lamp-left', 0.1, -0.6);
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [s], [nearProp], [s.collider]))).toBe('prop:desk-lamp-left');
  });

  it('breaks distance ties with Stations first, then list order', () => {
    const s = station('arcade', 0, -1.5);
    const p = prop('manual-maze', 0, -1.5, 'manual');
    const q = prop('manual-snake', 0, -1.5, 'manual');
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [s], [p], []))).toBe('station:arcade');
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [], [p, q], []))).toBe('prop:manual-maze');
    expect(kindOf(selectInteractionTargetAll(ORIGIN, 0, [], [q, p], []))).toBe('prop:manual-snake');
  });

  it('returns the same Station as selectInteractionStation when there are no props', () => {
    for (const [pos, yaw] of [
      [{ x: 0, z: -0.5 }, 0],
      [{ x: 7.2, z: -1.2 }, -Math.PI / 2],
      [{ x: 7.2, z: 0 }, -Math.PI / 2],
      [{ x: 7.2, z: 1.2 }, -Math.PI / 2],
      [ROOM.start, ROOM.startYaw],
    ] as const) {
      const all = selectInteractionTargetAll(pos, yaw, STATION_DEFS, [], COLLIDERS);
      const one = selectInteractionStation(pos, yaw, STATION_DEFS, COLLIDERS);
      expect(all === null ? null : all.type === 'station' ? all.station : 'prop').toBe(one);
    }
  });
});

describe('room layout interactables (task 23.2)', () => {
  const cells = reachableCells(ROOM.start);
  const reachable = (x: number, z: number) => cells.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6);
  // Task 43.1: tokens now get the same comfortable 2.2 m / 75 deg detection as tapes and the FOR J. box
  // (previously a 0.35 m hard limit), so this describe block's notes/lamps/stations checks exclude every
  // collectible kind, same as it already excluded tape and box, to stay about what it actually tests.
  const pick = (pos: { x: number; z: number }, yaw: number, shifted = false) =>
    selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS.filter((d) => d.kind !== 'tape' && d.kind !== 'box' && d.kind !== 'token'), COLLIDERS, undefined, shifted);
  const propId = (t: ReturnType<typeof pick>) => (t?.type === 'prop' ? t.prop.id : null);
  const stationId = (t: ReturnType<typeof pick>) => (t?.type === 'station' ? t.station.id : null);

  it('declares twenty interactables, including physical tapes and the FOR J. box, range 2.2, never Stations', () => {
    expect(INTERACTABLE_DEFS.map((d) => d.id)).toEqual([
      'desk-lamp-left',
      'desk-lamp-right',
      'manual-snake',
      'manual-maze',
      'manual-frequency',
      'desk-notebook',
      'cork-board',
      'poster-shift',
      'poster-archive',
      'filing-cabinet-a',
      'filing-cabinet-b',
      'couch',
      'token-filing-a',
      'token-filing-b',
      'token-couch',
      'tape-001',
      'tape-002',
      'tape-003',
      'julian-maya-box',
      'record-player',
    ]);
    expect(INTERACTABLE_DEFS.filter((d) => d.requiresShift).map((d) => d.id)).toEqual(['poster-shift']);
    for (const d of INTERACTABLE_DEFS) {
      // Cabinet-menu-hud 1.1: tapes now declare the Station range 2.0 (1.8 made a tape untargetable at 1.9 to 2.0 m ahead).
      expect(d.range).toBe(d.kind === 'tape' ? 2.0 : d.kind === 'box' ? 1.8 : 2.2);
      expect(STATION_DEFS.some((s) => (s.id as string) === d.id)).toBe(false);
    }
  });

  it('prioritizes a physical tape over the shelf within its comfortable 1.8 m targeting range', () => {
    const target = selectInteractionTargetAll({ x: -3.8, z: 1.4 }, Math.PI / 2, STATION_DEFS, INTERACTABLE_DEFS, COLLIDERS);
    expect(target?.type).toBe('prop');
    expect(target?.type === 'prop' ? target.prop.id : null).toBe('tape-002');
    expect(INTERACTABLE_DEFS.find((d) => d.id === 'tape-002')?.range).toBe(2.0); // was 1.8 (cabinet-menu-hud 1.1)
  });
  it.each([
    ['manual-snake', 1.4],
    ['manual-maze', 1.8],
    ['manual-frequency', 2.2],
  ] as const)('%s is selected from the reachable cell (-3.8, %s) looking west', (id, z) => {
    expect(reachable(-3.8, z)).toBe(true);
    const def = INTERACTABLE_DEFS.find((d) => d.id === id)!;
    expect(Math.hypot(def.anchor.x + 3.8, def.anchor.z - z)).toBeLessThanOrEqual(2.2);
    expect(propId(pick({ x: -3.8, z }, Math.PI / 2))).toBe(id);
  });

  it('places the protruding manual anchors at x -4.52, 0.035 m in front of the spine face, with a line-of-sight box equal to the book volume (task 28.2)', () => {
    const manuals = INTERACTABLE_DEFS.filter((d) => d.kind === 'manual');
    expect(manuals.map((d) => [d.anchor.x, d.anchor.z])).toEqual([
      [-4.52, 1.4],
      [-4.52, 1.8],
      [-4.52, 2.2],
    ]);
    for (const d of manuals) {
      expect(d.collider!.maxX).toBeCloseTo(-4.555, 9);
      expect(d.collider!.minX).toBeCloseTo(-4.845, 9);
      expect(d.collider!.maxZ - d.collider!.minZ).toBeCloseTo(0.085, 9);
      expect((d.collider!.minZ + d.collider!.maxZ) / 2).toBeCloseTo(d.anchor.z, 9);
      // The books are not colliders, and the anchor is outside every solid footprint, so no collider hides it from the aisle.
      expect(COLLIDERS).not.toContain(d.collider);
      expect(COLLIDERS.some((c) => d.anchor.x >= c.minX && d.anchor.x <= c.maxX && d.anchor.z >= c.minZ && d.anchor.z <= c.maxZ)).toBe(false);
      expect(COLLIDERS.some((c) => segmentIntersectsAabb({ x: -3.8, z: d.anchor.z }, d.anchor, c))).toBe(false);
    }
  });

  it('the middle manual wins from the middle cell and stations and other props do not take over', () => {
    expect(reachable(-3.8, 1.8)).toBe(true);
    const t = pick({ x: -3.8, z: 1.8 }, Math.PI / 2);
    expect(propId(t)).toBe('manual-maze');
    expect(stationId(t)).toBeNull();
    // Aiming from the cells next to the end manuals picks them, not the middle one.
    expect(propId(pick({ x: -3.8, z: 1.4 }, Math.PI / 2))).toBe('manual-snake');
    expect(propId(pick({ x: -3.8, z: 2.2 }, Math.PI / 2))).toBe('manual-frequency');
    // Looking away (east) selects none of them.
    expect(propId(pick({ x: -3.8, z: 1.8 }, -Math.PI / 2))).not.toBe('manual-maze');
  });

  it.each([
    ['desk-lamp-left', -1.27],
    ['desk-lamp-right', 1.27],
  ] as const)('%s is selected from the reachable cell north of the desk and from the south side', (id, x) => {
    const xs = Math.round(x * 10) / 10;
    expect(reachable(xs, 0.6)).toBe(true);
    expect(propId(pick({ x: xs, z: 0.6 }, Math.PI))).toBe(id);
    // Desk side. The desk notebook is nearer than the left lamp from (-1.3, 2.6), so the left lamp is aimed at from the west end of the desk.
    const south = id === 'desk-lamp-left' ? { x: -1.9, z: 1.6, yaw: -Math.PI / 2 } : { x: xs, z: 2.6, yaw: 0 };
    expect(reachable(south.x, south.z)).toBe(true);
    expect(propId(pick(south, south.yaw))).toBe(id);
    // Beyond 2.2 m the lamp is not selectable.
    expect(propId(pick({ x: xs, z: 1.45 - 2.3 }, Math.PI))).toBeNull();
  });

  it('keeps the existing station positions selecting their stations', () => {
    expect(stationId(pick({ x: 0, z: -0.5 }, 0))).toBe('vhs');
    expect(stationId(pick({ x: 0, z: 0.4 }, 0))).toBe('vhs');
    // In front of the console looking back toward the desk: the lamps are more than 2.2 m away. The notebook (moved to (-0.58, 1.62) in 25.1)
    // is just inside the 2.2 m range from the console front (2.198 m), so it is the only target there.
    expect(propId(pick({ x: 0, z: -0.5 }, Math.PI))).toBe('desk-notebook');
    expect(pick({ x: 0, z: -1.0 }, Math.PI)).toBeNull();
    for (const z of [-1.2, 0, 1.2]) {
      const t = pick({ x: 7.2, z }, -Math.PI / 2);
      expect(t?.type === 'station' ? t.station.anchor.z : null).toBeCloseTo(z);
    }
  });
});

describe('readable notes in the room layout (task 24.2)', () => {
  const cells = reachableCells(ROOM.start);
  const reachable = (x: number, z: number) => cells.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6);
  // Task 43.1: excludes every collectible kind (token included, same as tape and box), so a nearby coin's
  // now-wider detection radius never steals the target from the note this block is actually testing.
  const pick = (pos: { x: number; z: number }, yaw: number, shifted = false) =>
    selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS.filter((d) => d.kind !== 'tape' && d.kind !== 'box' && d.kind !== 'token'), COLLIDERS, undefined, shifted);
  const label = (t: ReturnType<typeof pick>) => (t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`);
  const def = (id: string) => INTERACTABLE_DEFS.find((d) => d.id === id)!;

  it('places the anchors on the notebook, the bulletin board and the shift poster', () => {
    expect(def('desk-notebook').anchor).toEqual({ x: expect.closeTo(-0.58, 9), z: expect.closeTo(1.62, 9) });
    expect(def('cork-board').anchor.x).toBeCloseTo(-2.25, 9);
    expect(def('cork-board').anchor.z).toBe(-3.95);
    expect(def('poster-shift').anchor).toEqual({ x: -0.3, z: -3.94 });
    expect(def('desk-notebook').kind).toBe('note');
  });

  it.each([
    ['desk-notebook', { x: -0.9, z: 2.6 }, 0, false],
    ['cork-board', { x: -2.2, z: -3.0 }, 0, false],
    ['poster-shift', { x: -0.3, z: -3.0 }, 0, true],
  ] as const)('%s is selected from a reachable cell within 2.2 m', (id, pos, yaw, shifted) => {
    expect(reachable(pos.x, pos.z)).toBe(true);
    const a = def(id).anchor;
    expect(Math.hypot(a.x - pos.x, a.z - pos.z)).toBeLessThanOrEqual(2.2);
    expect(label(pick(pos, yaw, shifted))).toBe(id);
  });

  it('25.1: the notebook no longer steals the left lamp from the front or the back of the desk', () => {
    // South of the desk (yaw 0 looks toward -z) near x -1.3, and a cell on the old notebook line (x -0.95).
    for (const pos of [{ x: -1.3, z: 2.6 }, { x: -1.5, z: 2.6 }, { x: -1.3, z: 2.4 }]) {
      expect(reachable(pos.x, pos.z), `${pos.x},${pos.z}`).toBe(true);
      expect(label(pick(pos, 0))).toBe('desk-lamp-left');
    }
    // North of the desk looking south (yaw PI), also near x -1.3.
    const north = { x: -1.3, z: 0.6 };
    expect(reachable(north.x, north.z)).toBe(true);
    expect(label(pick(north, Math.PI))).toBe('desk-lamp-left');
    // The old notebook anchor (-0.95, 1.7) is no longer the anchor.
    expect(def('desk-notebook').anchor).not.toEqual({ x: -0.95, z: 1.7 });
  });

  it('25.1: aiming at the notebook from in front of it selects the notebook', () => {
    const pos = { x: -0.6, z: 2.6 };
    expect(reachable(pos.x, pos.z)).toBe(true);
    expect(label(pick(pos, 0))).toBe('desk-notebook');
    expect(def('desk-notebook').anchor).toEqual({ x: expect.closeTo(-0.58, 9), z: expect.closeTo(1.62, 9) });
  });

  it('the poster is targetable only while the room is shifted', () => {
    const pos = { x: -0.3, z: -3.0 };
    expect(label(pick(pos, 0, false))).toBeNull();
    expect(label(pick(pos, 0, true))).toBe('poster-shift');
    // The default (flag omitted) is not shifted.
    // Premerge-polish 7.1: collectibles are excluded, as in `pick`. Tape 03 now rests on filing-cabinet-b's front half and a coin-sized
    // collectible's 75 degree cone legitimately reaches it from this cell; this test is about the shifted poster only.
    const notesOnly = INTERACTABLE_DEFS.filter((d) => d.kind !== 'tape' && d.kind !== 'box' && d.kind !== 'token');
    expect(selectInteractionTargetAll(pos, 0, STATION_DEFS, notesOnly, COLLIDERS)).toBeNull();
  });

  it('the new notes do not steal Station targets where a Station is nearer', () => {
    expect(label(pick({ x: 0, z: -0.5 }, 0, true))).toBe('station:vhs');
    expect(label(pick({ x: 0, z: 0.4 }, 0, true))).toBe('station:vhs');
    for (const z of [-1.2, 0, 1.2]) {
      const t = pick({ x: 7.2, z }, -Math.PI / 2, true);
      expect(t?.type === 'station' ? t.station.anchor.z : null).toBeCloseTo(z);
    }
    // Every reachable cell with a Station target from the old rules still gets a Station: notes are never nearer there.
    const stationOnly = (pos: { x: number; z: number }, yaw: number) => selectInteractionTargetAll(pos, yaw, STATION_DEFS, [], COLLIDERS);
    for (const c of cells.filter((_, i) => i % 7 === 0)) {
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const s = stationOnly(c, yaw);
        if (s === null) continue;
        const all = pick(c, yaw, true);
        if (all?.type === 'prop') {
          const sa = (s as { type: 'station'; station: { anchor: { x: number; z: number } } }).station.anchor;
          const pa = all.prop.anchor;
          expect(Math.hypot(pa.x - c.x, pa.z - c.z)).toBeLessThan(Math.hypot(sa.x - c.x, sa.z - c.z));
        }
      }
    }
  });
});

describe('Club Archive Notice in the Arcade_Area (task 25.2)', () => {
  const cells = reachableCells(ROOM.start);
  const reachable = (x: number, z: number) => cells.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6);
  const pick = (pos: { x: number; z: number }, yaw: number, shifted = false) =>
    selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS.filter((d) => d.kind !== 'tape' && d.kind !== 'box'), COLLIDERS, undefined, shifted);
  const label = (t: ReturnType<typeof pick>) => (t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`);
  const def = INTERACTABLE_DEFS.find((d) => d.id === 'poster-archive')!;

  it('is anchored at the real position of the poster-arcade-area prop, 0.02 m into the room, and is not a Memory_Shift overlay', () => {
    const poster = ROOM.props.find((p) => p.id === 'poster-arcade-area')!;
    expect(def.anchor.x).toBeCloseTo((poster.box.minX + poster.box.maxX) / 2, 9);
    expect(def.anchor.z).toBeCloseTo(poster.box.maxZ + 0.02, 9);
    expect(def.collider).toEqual(poster.box);
    expect(def.kind).toBe('note');
    expect(def.range).toBe(2.2);
    expect(def.requiresShift).toBeUndefined();
    expect(poster.solid).toBe(false);
  });

  it.each([
    [{ x: 7.5, z: -0.5 }, 0],
    [{ x: 7.5, z: -0.2 }, 0],
    [{ x: 6.8, z: -0.4 }, -0.4],
  ] as const)('is selected from the reachable cell %j within 2.2 m, shifted or not', (pos, yaw) => {
    expect(reachable(pos.x, pos.z)).toBe(true);
    expect(Math.hypot(def.anchor.x - pos.x, def.anchor.z - pos.z)).toBeLessThanOrEqual(2.2);
    expect(label(pick(pos, yaw, false))).toBe('poster-archive');
    expect(label(pick(pos, yaw, true))).toBe('poster-archive');
  });

  it('is not selected beyond 2.2 m', () => {
    // (6, 0.6) is 2.94 m from the notice; aim straight at it.
    expect(reachable(6, 0.6)).toBe(true);
    expect(label(pick({ x: 6, z: 0.6 }, -0.53))).toBeNull();
  });

  it('does not steal the arcade stations from the cells in front of the cabinets, nor the vhs station and the lamps', () => {
    for (const z of [-1.2, 0, 1.2]) {
      expect(reachable(7.2, z)).toBe(true);
      for (const shifted of [false, true]) {
        const t = pick({ x: 7.2, z }, -Math.PI / 2, shifted);
        expect(t?.type === 'station' ? t.station.anchor.z : null).toBeCloseTo(z);
      }
    }
    expect(label(pick({ x: 0, z: -0.5 }, 0))).toBe('station:vhs');
    expect(label(pick({ x: -1.3, z: 0.6 }, Math.PI))).toBe('desk-lamp-left');
    expect(label(pick({ x: 1.3, z: 2.6 }, 0))).toBe('desk-lamp-right');
  });
});

describe('record player on the south-wall Hi-Fi table (tasks 33.1, 34.1)', () => {
  const cells = reachableCells(ROOM.start);
  const reachable = (x: number, z: number) => cells.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6);
  const pick = (pos: { x: number; z: number }, yaw: number, defs: readonly InteractableDef[] = INTERACTABLE_DEFS) =>
    selectInteractionTargetAll(pos, yaw, STATION_DEFS, defs, COLLIDERS);
  const label = (t: ReturnType<typeof pick>) => (t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`);
  const def = INTERACTABLE_DEFS.find((d) => d.id === 'record-player')!;
  const body = ROOM.props.find((p) => p.id === 'record-player')!;
  /** Yaw that looks from `from` toward `to` (yaw 0 looks toward -z). */
  const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

  it('is a turntable interactable on the middle of the solid table front face (z = box.minZ, facing -z), range 2.2, excluding only its own footprint', () => {
    expect(def.kind).toBe('turntable');
    expect(def.range).toBe(2.2);
    expect(def.requiresShift).toBeUndefined();
    expect(body.facing).toBe('-z');
    expect(def.anchor).toEqual({ x: (body.box.minX + body.box.maxX) / 2, z: body.box.minZ });
    expect(def.anchor).toEqual({ x: -1.475, z: 3.55 });
    expect(def.collider).toBe(body.box);
    expect(COLLIDERS).toContain(body.box);
    expect(STATION_DEFS.some((s) => (s.id as string) === def.id)).toBe(false);
  });

  // Task 43.1: token-couch now gets the same comfortable 2.2 m / 75 deg detection as every other
  // collectible, so it is excluded here too, same as tape and box already were, to keep testing the
  // record player and not an unrelated nearby coin.
  const noTokens = INTERACTABLE_DEFS.filter((d) => d.kind !== 'token');

  it.each([
    [{ x: -1.5, z: 2.6 }, 0.95],
    [{ x: -2, z: 2.1 }, 1.54],
    [{ x: -2.1, z: 1.6 }, 2.05],
  ] as const)('is selected from the reachable cell %j in front of it (%s m)', (pos, _distance) => {
    expect(reachable(pos.x, pos.z)).toBe(true);
    expect(Math.hypot(def.anchor.x - pos.x, def.anchor.z - pos.z)).toBeLessThanOrEqual(2.2);
    expect(label(pick(pos, yawToward(pos, def.anchor), noTokens))).toBe('record-player');
  });

  it('is also selected when aiming at the crate end of the table: the line-of-sight box is the whole 1.25 m table, crate end included', () => {
    // The crate stands on the west (couch side) end of the table: world x about -2.09..-1.75. Both end points lie inside the Collider box.
    const crateEnd = { x: -2.0, z: 3.8 };
    expect(crateEnd.x).toBeGreaterThan(body.box.minX);
    expect(crateEnd.x).toBeLessThan(body.box.maxX);
    expect(crateEnd.z).toBeGreaterThan(body.box.minZ);
    expect(crateEnd.z).toBeLessThan(body.box.maxZ);
    // Gameplay-polish 3.4: with the 20 deg cone the crate end must be within 20 deg of the table-front anchor, so the pose moved
    // from (-1.7, 2.4) (about 23 deg between the crate end and the anchor) to the reachable cell (-1.2, 2.5) (about 17 deg).
    const pos = { x: -1.2, z: 2.5 };
    expect(reachable(pos.x, pos.z)).toBe(true);
    expect(label(pick(pos, yawToward(pos, crateEnd), noTokens))).toBe('record-player');
    // The far (east) end of the table as well.
    const eastEnd = { x: -0.95, z: 3.8 };
    // Pose moved from (-1.2, 2.4) (about 23 deg between the east end and the anchor) to the west-side cell (-1.7, 2.4), where the
    // anchor and the east end lie on the same side of the look line (about 17 deg apart). The desk keeps poses at z < 2.28 out of reach.
    const eastPos = { x: -1.7, z: 2.4 };
    expect(reachable(eastPos.x, eastPos.z)).toBe(true);
    expect(label(pick(eastPos, yawToward(eastPos, eastEnd), noTokens))).toBe('record-player');
  });

  it('is not selected beyond 2.2 m, when looking away, or from its old north-wall spot', () => {
    expect(reachable(-3, 1)).toBe(true);
    expect(Math.hypot(def.anchor.x + 3, def.anchor.z - 1)).toBeGreaterThan(2.2);
    expect(label(pick({ x: -3, z: 1 }, yawToward({ x: -3, z: 1 }, def.anchor)))).not.toBe('record-player');
    expect(label(pick({ x: -1.7, z: 2.4 }, 0))).not.toBe('record-player');
    // The old spot (x 2.2..3.1, z -4..-3.55) no longer offers the record player.
    expect(reachable(2.6, -2.8)).toBe(true);
    expect(label(pick({ x: 2.6, z: -2.8 }, 0))).not.toBe('record-player');
  });

  it('leaves every Station and every other prop target at its existing test cells unchanged', () => {
    const others = INTERACTABLE_DEFS.filter((d) => d.id !== 'record-player');
    const spots = [
      [{ x: 0, z: -0.5 }, 0],
      [{ x: 0, z: 0.4 }, 0],
      [{ x: 7.2, z: -1.2 }, -Math.PI / 2],
      [{ x: 7.2, z: 0 }, -Math.PI / 2],
      [{ x: 7.2, z: 1.2 }, -Math.PI / 2],
      [{ x: -3.8, z: 1.8 }, Math.PI / 2],
      [{ x: -1.3, z: 2.6 }, 0],
      [{ x: 1.3, z: 2.6 }, 0],
      [{ x: -2.2, z: -3.0 }, 0],
      [{ x: 7.5, z: -0.5 }, 0],
    ] as const;
    for (const [pos, yaw] of spots) {
      expect(label(pick(pos, yaw))).toBe(label(pick(pos, yaw, others)));
      expect(label(pick(pos, yaw))).not.toBeNull();
    }
  });

  it('only ever changes the result inside its own 2.2 m range: over every reachable cell and four headings, nothing else is stolen', () => {
    const others = INTERACTABLE_DEFS.filter((d) => d.id !== 'record-player');
    for (const c of cells.filter((_, i) => i % 3 === 0)) {
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const withPlayer = label(pick(c, yaw));
        if (withPlayer === label(pick(c, yaw, others))) continue;
        expect(withPlayer).toBe('record-player');
        expect(Math.hypot(def.anchor.x - c.x, def.anchor.z - c.z)).toBeLessThanOrEqual(2.2 + 1e-9);
      }
    }
  });
});

describe('floor loudspeaker beside the two-tier console does not disturb targeting (task 35.1)', () => {
  const cells = reachableCells(ROOM.start);
  const speaker = ROOM.props.find((p) => p.id === 'loudspeaker')!;
  const withoutSpeaker = COLLIDERS.filter((c) => c !== colliderOf(speaker));
  const def = INTERACTABLE_DEFS.find((d) => d.id === 'record-player')!;
  const body = ROOM.props.find((p) => p.id === 'record-player')!;
  // Task 43.1: token-couch's detection is now a comfortable 2.2 m / 75 deg, same as every other
  // collectible, so it is excluded by default here too (same as the equivalent record-player block
  // above), to keep testing the speaker's effect on line of sight and not an unrelated nearby coin.
  const noTokens = INTERACTABLE_DEFS.filter((d) => d.kind !== 'token');
  const pick = (pos: { x: number; z: number }, yaw: number, colliders: readonly Aabb[] = COLLIDERS, defs: readonly InteractableDef[] = noTokens) =>
    selectInteractionTargetAll(pos, yaw, STATION_DEFS, defs, colliders);
  const label = (t: ReturnType<typeof pick>) => (t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`);
  const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

  it('is a solid collider that is not an interactable and not a Station', () => {
    expect(COLLIDERS).toContain(colliderOf(speaker));
    expect(INTERACTABLE_DEFS.some((d) => (d.id as string) === 'loudspeaker')).toBe(false);
    expect(STATION_DEFS.some((s) => (s.id as string) === 'loudspeaker')).toBe(false);
    expect(INTERACTABLE_DEFS).toHaveLength(20);
  });

  it('keeps the record player selectable from reachable cells in front of it, and the speaker never blocks the line of sight to it', () => {
    expect(label(pick({ x: -1.5, z: 2.6 }, yawToward({ x: -1.5, z: 2.6 }, def.anchor)))).toBe('record-player');
    expect(label(pick({ x: -2.1, z: 1.6 }, yawToward({ x: -2.1, z: 1.6 }, def.anchor)))).toBe('record-player');
    let checked = 0;
    const violations: string[] = [];
    for (const c of cells) {
      if (c.z >= def.anchor.z || Math.hypot(def.anchor.x - c.x, def.anchor.z - c.z) > 2.2) continue;
      const yaw = yawToward(c, def.anchor);
      if (label(pick(c, yaw)) !== label(pick(c, yaw, withoutSpeaker))) violations.push(`${c.x},${c.z}`);
      checked++;
    }
    expect(violations).toEqual([]);
    expect(checked).toBeGreaterThan(20);
    // The line of sight from the closest cells to the anchor never crosses the speaker footprint, which lies west of the table and behind its front plane (z 3.55).
    expect(speaker.box.minZ).toBeGreaterThan(body.box.minZ);
    expect(speaker.box.maxX).toBeLessThanOrEqual(body.box.minX);
  });

  it('changes no target anywhere: over every reachable cell and four headings the result is identical with and without the speaker collider', () => {
    const violations: string[] = [];
    for (const c of cells.filter((_, i) => i % 2 === 0)) {
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.7, -2.1]) {
        const withSpeaker = label(pick(c, yaw));
        const without = label(pick(c, yaw, withoutSpeaker));
        if (withSpeaker !== without) violations.push(`${c.x},${c.z} yaw ${yaw}: ${withSpeaker} vs ${without}`);
      }
    }
    expect(violations).toEqual([]);
  }, 30000);

  it('leaves the Stations and the other props at their existing test cells unchanged', () => {
    const spots = [
      [{ x: 0, z: -0.5 }, 0],
      [{ x: 7.2, z: -1.2 }, -Math.PI / 2],
      [{ x: 7.2, z: 0 }, -Math.PI / 2],
      [{ x: 7.2, z: 1.2 }, -Math.PI / 2],
      [{ x: -3.8, z: 1.8 }, Math.PI / 2],
      [{ x: -1.3, z: 2.6 }, 0],
      [{ x: 1.3, z: 2.6 }, 0],
    ] as const;
    for (const [pos, yaw] of spots) {
      expect(label(pick(pos, yaw))).toBe(label(pick(pos, yaw, withoutSpeaker)));
      expect(label(pick(pos, yaw))).not.toBeNull();
    }
  });
});

/**
 * Task 43.1: F's comfortable detection on collectibles (a token, a tape, the FOR J. box). A token used to
 * be capped at a hard 0.35 m regardless of its own declared 2.2 m range, so standing in front of a coin at
 * a natural distance could still miss it. Tapes and the FOR J. box already honoured their own range/cone;
 * this only raises the floor to COLLECTIBLE_RANGE_M / COLLECTIBLE_CONE_DEG for every collectible kind.
 */
describe('collectible detection for F: capped at the Station range and cone, for every token/tape/box (task 43.1, gameplay-polish 3.4)', () => {
  const tokenCouch = INTERACTABLE_DEFS.find((d) => d.id === 'token-couch')!;

  it('exports the collectible range and cone caps, equal to the Station values', () => {
    expect(COLLECTIBLE_RANGE_M).toBe(INTERACTION_RANGE);
    expect(COLLECTIBLE_CONE_DEG).toBe(INTERACTION_CONE_DEG);
    expect(COLLECTIBLE_RANGE_M).toBe(2.0);
    expect(COLLECTIBLE_CONE_DEG).toBe(20);
  });

  it('selects a token from 2 m away, well past the old 0.35 m hard limit, straight ahead in the cone', () => {
    const anchor = tokenCouch.anchor;
    const pos = { x: anchor.x, z: anchor.z + 2 };
    const yaw = 0; // looks toward -z, straight at the token
    const result = selectInteractionTargetAll(pos, yaw, [], [tokenCouch], []);
    expect(result?.type).toBe('prop');
    expect(result?.type === 'prop' ? result.prop.id : null).toBe('token-couch');
  });

  it('rejects a token just past 2.0 m (the cap), even though its own declared range is 2.2 m', () => {
    const anchor = tokenCouch.anchor;
    const pos = { x: anchor.x, z: anchor.z + 2.05 };
    const result = selectInteractionTargetAll(pos, 0, [], [tokenCouch], []);
    expect(result).toBeNull();
  });

  it('accepts a token up to the 20 deg half-angle off dead-ahead (same convention as every other cone in this module), and rejects it just past that', () => {
    const anchor = tokenCouch.anchor;
    const distance = 2;
    const pos = { x: anchor.x, z: anchor.z + distance };
    // 19 degrees off dead-ahead is still inside the 20 deg half-angle cone.
    const insideYaw = (19 * Math.PI) / 180;
    const inside = selectInteractionTargetAll(pos, insideYaw, [], [tokenCouch], []);
    expect(inside?.type === 'prop' ? inside.prop.id : null).toBe('token-couch');
    // 21 degrees is just past the 20 deg half-angle cone.
    const outsideYaw = (21 * Math.PI) / 180;
    const outside = selectInteractionTargetAll(pos, outsideYaw, [], [tokenCouch], []);
    expect(outside).toBeNull();
  });
});
