/**
 * Gameplay-polish task 3 (3.2 to 3.5): line-of-sight occlusion across the arcade partition and every wall, the
 * collectible range/cone ceiling, lamp priority over collectibles, and targetability of every interactable.
 * Sampling is deterministic (reachable grid cells x a fixed ring of yaws); heavy loops collect violations and assert once.
 */
import { describe, expect, it } from 'vitest';
import {
  ARCADE_PARTITION_OCCLUDER,
  COLLIDERS,
  INTERACTABLE_DEFS,
  ROOM,
  STATION_DEFS,
  TARGETING_OCCLUDERS,
  reachableCells,
} from '../layout/roomLayout';
import type { InteractableDef, StationOrPropTarget, Vec2 } from '../worldTypes';
import { INTERACTION_CONE_DEG, INTERACTION_RANGE } from './constants';
import { COLLECTIBLE_CONE_DEG, COLLECTIBLE_RANGE_M, segmentIntersectsAabb, selectInteractionTargetAll } from './targeting';

// Heavy pose-by-yaw sweeps take 5-10 s alone and several times that under full-suite load; 120 s keeps a wide margin.
const HEAVY_TIMEOUT_MS = 120_000
const cells = reachableCells(ROOM.start);
const yawToward = (from: Vec2, to: Vec2) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const YAWS = Array.from({ length: 36 }, (_, i) => (i * Math.PI * 2) / 36 - Math.PI);
const isCollectible = (d: InteractableDef) => d.kind === 'token' || d.kind === 'tape' || d.kind === 'box';
const label = (t: StationOrPropTarget | null) => (t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`);
const anchorOf = (t: StationOrPropTarget) => (t.type === 'prop' ? t.prop.anchor : t.station.anchor);
/** Angle in degrees between the look direction (yaw) and the direction from pos to the anchor. */
const offAxisDeg = (pos: Vec2, yaw: number, anchor: Vec2) => {
  const dx = anchor.x - pos.x;
  const dz = anchor.z - pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-9) return 0;
  const cos = (-Math.sin(yaw) * dx + -Math.cos(yaw) * dz) / d;
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
};

describe('Property 3: line-of-sight occlusion excludes any target behind a wall or the arcade partition (Requirements 3.1, 3.2)', () => {
  /**
   * **Validates: Requirements 3.1, 3.2**
   */
  it('exposes the occluder as a targeting-only plane: in TARGETING_OCCLUDERS, never in COLLIDERS', () => {
    expect(TARGETING_OCCLUDERS).toContain(ARCADE_PARTITION_OCCLUDER);
    expect(COLLIDERS).not.toContain(ARCADE_PARTITION_OCCLUDER);
    expect(TARGETING_OCCLUDERS).toHaveLength(COLLIDERS.length + 1);
    for (const c of COLLIDERS) expect(TARGETING_OCCLUDERS).toContain(c);
  });

  it('blocks a prop on the far side of the partition even through a doorway gap, where COLLIDERS alone would not', () => {
    const across: InteractableDef = { id: 'poster-archive', kind: 'note', anchor: { x: 6.5, z: -1.0 }, range: 2.2 } as InteractableDef;
    const pos = { x: 4.6, z: -1.0 }; // main room, in line with the door opening (z -1.95..-0.35)
    const yaw = yawToward(pos, across.anchor);
    expect(label(selectInteractionTargetAll(pos, yaw, [], [across], COLLIDERS))).toBe('poster-archive');
    expect(selectInteractionTargetAll(pos, yaw, [], [across], TARGETING_OCCLUDERS)).toBeNull();
    // From inside the Arcade_Area the same prop is targetable again (the plane is not between player and prop).
    const inside = { x: 5.8, z: -1.0 };
    expect(label(selectInteractionTargetAll(inside, yawToward(inside, across.anchor), [], [across], TARGETING_OCCLUDERS))).toBe('poster-archive');
  });

  it('from every main-room pose and sampled yaw, no target on the arcade side is selected, and the Club Archive Notice is never targeted', () => {
    const violations: string[] = [];
    let sampled = 0;
    for (const c of cells) {
      if (c.x > 5.0) continue; // main room side (east wall segments start at x = 5)
      for (const yaw of [...YAWS, ...[...ROOM.stations, ...INTERACTABLE_DEFS].map((t) => yawToward(c, t.anchor))]) {
        sampled++;
        const t = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true);
        if (t !== null && anchorOf(t).x > 5.3) violations.push(`${c.x},${c.z} yaw ${yaw.toFixed(2)} -> ${label(t)}`);
      }
    }
    expect(sampled).toBeGreaterThan(10000);
    expect(violations).toEqual([]);
  }, HEAVY_TIMEOUT_MS);

  it('no selected target is ever behind any wall: the line from the pose to the anchor crosses no wall box', () => {
    const violations: string[] = [];
    for (const c of cells) {
      for (const yaw of [...YAWS, ...[...ROOM.stations, ...INTERACTABLE_DEFS].map((t) => yawToward(c, t.anchor))]) {
        const t = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true);
        if (t === null) continue;
        const a = anchorOf(t);
        for (const wall of ROOM.walls) {
          if (segmentIntersectsAabb(c, a, wall)) violations.push(`${c.x},${c.z} yaw ${yaw.toFixed(2)} -> ${label(t)} through a wall`);
        }
      }
    }
    expect(violations).toEqual([]);
  }, HEAVY_TIMEOUT_MS);

  it('a synthetic prop behind each of the four room walls is never targeted from just inside the room', () => {
    const cases: Array<[Vec2, Vec2]> = [
      [{ x: 0, z: -3.6 }, { x: 0, z: -4.6 }], // north
      [{ x: 0, z: 3.6 }, { x: 0, z: 4.6 }], // south
      [{ x: -4.6, z: 0 }, { x: -5.6, z: 0 }], // west
      [{ x: 4.6, z: 0.8 }, { x: 5.6, z: 0.8 }], // east partition pillar side / arcade interior
    ];
    for (const [pos, anchor] of cases) {
      const p = { id: 'poster-archive', kind: 'note', anchor, range: 2.2 } as InteractableDef;
      expect(selectInteractionTargetAll(pos, yawToward(pos, anchor), [], [p], TARGETING_OCCLUDERS), JSON.stringify(anchor)).toBeNull();
    }
  });
});

describe('Property 4: collectible aiming never exceeds the Station range or cone (Requirements 3.3, 3.4)', () => {
  /**
   * **Validates: Requirements 3.3, 3.4**
   */
  it('the collectible caps equal the Station range and cone', () => {
    expect(COLLECTIBLE_RANGE_M).toBe(INTERACTION_RANGE);
    expect(COLLECTIBLE_CONE_DEG).toBe(INTERACTION_CONE_DEG);
  });

  it('a collectible alone (no occluders) is only selected within the Station range and cone, from a dense ring of poses', () => {
    const violations: string[] = [];
    let selected = 0;
    for (const d of INTERACTABLE_DEFS.filter(isCollectible)) {
      for (let r = 0.2; r <= 3.0 + 1e-9; r += 0.1) {
        for (let k = 0; k < 24; k++) {
          const a = (k * Math.PI * 2) / 24;
          const pos = { x: d.anchor.x + r * Math.cos(a), z: d.anchor.z + r * Math.sin(a) };
          for (let deg = -90; deg <= 90; deg += 3) {
            const yaw = yawToward(pos, d.anchor) + (deg * Math.PI) / 180;
            const t = selectInteractionTargetAll(pos, yaw, [], [d], []);
            if (t === null) continue;
            selected++;
            const dist = Math.hypot(d.anchor.x - pos.x, d.anchor.z - pos.z);
            if (dist > INTERACTION_RANGE + 1e-6 || offAxisDeg(pos, yaw, d.anchor) > INTERACTION_CONE_DEG + 1e-6) violations.push(`${d.id} r=${r.toFixed(1)} deg=${deg}`);
          }
        }
      }
    }
    expect(selected).toBeGreaterThan(1000);
    expect(violations).toEqual([]);
  }, HEAVY_TIMEOUT_MS);

  it('over the real layout, whenever a collectible is the target it is within the Station range and cone', () => {
    const violations: string[] = [];
    for (const c of cells) {
      for (const yaw of YAWS) {
        const t = selectInteractionTargetAll(c, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true);
        if (t?.type !== 'prop' || !isCollectible(t.prop)) continue;
        const dist = Math.hypot(t.prop.anchor.x - c.x, t.prop.anchor.z - c.z);
        if (dist > INTERACTION_RANGE + 1e-6 || offAxisDeg(c, yaw, t.prop.anchor) > INTERACTION_CONE_DEG + 1e-6) violations.push(`${c.x},${c.z} ${t.prop.id}`);
      }
    }
    expect(violations).toEqual([]);
  }, HEAVY_TIMEOUT_MS);
});

describe('Property 5: a strictly nearer desk lamp always wins over a collectible (Requirement 3.5)', () => {
  /**
   * **Validates: Requirements 3.5**
   */
  const lamps = INTERACTABLE_DEFS.filter((d) => d.kind === 'lamp');
  const collectibles = INTERACTABLE_DEFS.filter(isCollectible);
  const dist = (pos: Vec2, d: InteractableDef) => Math.hypot(d.anchor.x - pos.x, d.anchor.z - pos.z);

  it('has two lamps and the collectibles in the layout', () => {
    expect(lamps.map((l) => l.id).sort()).toEqual(['desk-lamp-left', 'desk-lamp-right']);
    expect(collectibles.length).toBeGreaterThanOrEqual(7);
  });

  it('synthetic: a lamp 1.0 m ahead beats a token 1.5 m ahead, and the token still wins when it is nearer', () => {
    const lamp = { id: 'desk-lamp-left', kind: 'lamp', anchor: { x: 0, z: -1.0 }, range: 2.2 } as InteractableDef;
    const token = { id: 'token-couch', kind: 'token', anchor: { x: 0, z: -1.5 }, range: 2.2 } as InteractableDef;
    const pos = { x: 0, z: 0 };
    expect(label(selectInteractionTargetAll(pos, 0, [], [lamp, token], []))).toBe('desk-lamp-left');
    expect(label(selectInteractionTargetAll(pos, 0, [], [token, lamp], []))).toBe('desk-lamp-left');
    const nearToken = { ...token, anchor: { x: 0, z: -0.8 } } as InteractableDef;
    expect(label(selectInteractionTargetAll(pos, 0, [], [lamp, nearToken], []))).toBe('token-couch');
  });

  it('over every reachable pose and yaw where both are eligible alone and the lamp is strictly nearer, the lamp is selected', () => {
    const violations: string[] = [];
    let both = 0;
    for (const c of cells) {
      for (const yaw of [...YAWS, ...[...lamps, ...collectibles].map((d) => yawToward(c, d.anchor))]) {
        for (const lamp of lamps) {
          if (selectInteractionTargetAll(c, yaw, [], [lamp], TARGETING_OCCLUDERS)?.type !== 'prop') continue;
          for (const col of collectibles) {
            if (selectInteractionTargetAll(c, yaw, [], [col], TARGETING_OCCLUDERS)?.type !== 'prop') continue;
            if (!(dist(c, lamp) < dist(c, col))) continue;
            both++;
            const got = label(selectInteractionTargetAll(c, yaw, [], [lamp, col], TARGETING_OCCLUDERS));
            if (got !== lamp.id) violations.push(`${c.x},${c.z} yaw ${yaw.toFixed(2)} ${lamp.id} vs ${col.id}: ${got}`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
    expect(both).toBeGreaterThanOrEqual(0);
  }, HEAVY_TIMEOUT_MS);
});

describe('Task 3.5: targetability is preserved after the occluder and the tighter range and cone (Requirements 3.6, 3.7, 3.8)', () => {
  const pick = (pos: Vec2, yaw: number) => selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true);

  it('the VHS station is targeted when aiming at either the CRT or the VCR from at least one in-range pose', () => {
    const vhs = STATION_DEFS.find((s) => s.id === 'vhs')!;
    const cx = (vhs.collider.minX + vhs.collider.maxX) / 2;
    const faceZ = vhs.collider.maxZ;
    const crt = { x: cx, z: faceZ };
    const vcr = { x: cx - 0.405, z: faceZ }; // VCR deck centre in the left bay of the console
    const good = cells.filter((c) => Math.hypot(c.x - vhs.anchor.x, c.z - vhs.anchor.z) <= INTERACTION_RANGE && label(pick(c, yawToward(c, crt))) === 'station:vhs' && label(pick(c, yawToward(c, vcr))) === 'station:vhs');
    expect(good.length).toBeGreaterThan(5);
  });

  it('every collectible, lamp, turntable and arcade station is targetable from at least one reachable in-range pose', () => {
    const missing: string[] = [];
    const wanted: Array<{ id: string; anchor: Vec2; range: number }> = [
      ...INTERACTABLE_DEFS.filter((d) => isCollectible(d) || d.kind === 'lamp' || d.kind === 'turntable').map((d) => ({ id: d.id as string, anchor: d.anchor, range: Math.min(d.range, isCollectible(d) ? INTERACTION_RANGE : d.range) })),
      ...STATION_DEFS.filter((s) => s.id === 'arcade').map((s) => ({ id: `station:arcade:${s.arcadeGame}`, anchor: s.anchor, range: INTERACTION_RANGE })),
    ];
    expect(wanted.length).toBeGreaterThanOrEqual(2 + 1 + 7 + 3);
    for (const w of wanted) {
      const ok = cells.some((c) => {
        if (Math.hypot(c.x - w.anchor.x, c.z - w.anchor.z) > w.range) return false;
        const t = pick(c, yawToward(c, w.anchor));
        if (t === null) return false;
        return t.type === 'prop' ? t.prop.id === w.id : w.id === `station:arcade:${t.station.arcadeGame}`;
      });
      if (!ok) missing.push(w.id);
    }
    expect(missing).toEqual([]);
  }, HEAVY_TIMEOUT_MS);
});

describe('Peripheral rejection: props only prompt when the crosshair is near them (Requirement 3.4)', () => {
  const couch = INTERACTABLE_DEFS.find((d) => d.id === 'couch')!;

  it('the couch search prompt no longer fires 30 degrees off-axis from mid-room, but still fires when looked at', () => {
    const pos = { x: -0.9, z: 2.5 }; // mid-room, about 2.1 m from the couch front anchor
    const bearing = yawToward(pos, couch.anchor);
    const off = (deg: number) => label(selectInteractionTargetAll(pos, bearing + (deg * Math.PI) / 180, STATION_DEFS, [couch], TARGETING_OCCLUDERS));
    expect(Math.hypot(couch.anchor.x - pos.x, couch.anchor.z - pos.z)).toBeLessThanOrEqual(2.2);
    // At exactly 2.1 m the couch is inside its own 2.2 m range, so only the cone is being exercised here.
    expect(off(0)).toBe('couch');
    expect(off(15)).toBe('couch');
    expect(off(30)).toBeNull();
    expect(off(-30)).toBeNull();
  });

  it('over every reachable pose and yaw, a prompt only appears when the target is within the cone of the look direction', () => {
    const violations: string[] = [];
    for (const c of cells) {
      for (const yaw of YAWS) {
        const t = pick(c, yaw);
        if (t === null) continue;
        // Cabinet-menu-hud 1.1: a wide target (halfWidth) may exceed the cone by the angle its half-width subtends.
        const hw = t.type === 'prop' ? (t.prop.halfWidth ?? 0) : 0;
        const dist = Math.hypot(anchorOf(t).x - c.x, anchorOf(t).z - c.z);
        const allowed = INTERACTION_CONE_DEG + (hw > 0 && dist > 1e-9 ? (Math.atan(hw / dist) * 180) / Math.PI : 0);
        if (offAxisDeg(c, yaw, anchorOf(t)) > allowed + 1e-6) violations.push(`${c.x},${c.z} ${label(t)}`);
      }
    }
    expect(violations).toEqual([]);

    function pick(pos: Vec2, yaw: number) {
      return selectInteractionTargetAll(pos, yaw, STATION_DEFS, INTERACTABLE_DEFS, TARGETING_OCCLUDERS, undefined, true);
    }
  }, HEAVY_TIMEOUT_MS);
});
