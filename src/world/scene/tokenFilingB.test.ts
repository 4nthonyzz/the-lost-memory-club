/**
 * Premerge-polish task 10.1 (Requirement 7): token-filing-b sits on the right-front of the reception desk, clear of both
 * desk lamps and the FOR J. box, and never steals the left lamp. token-filing-a is reached from the front aisle, off the rug.
 */
import { describe, expect, it } from 'vitest';
import { SECRET_BOX_ID } from '../../core/contracts';
import { selectInteractionTargetAll } from '../logic/targeting';
import { COLLIDERS, INTERACTABLE_DEFS, PICKUP_PLACEMENT, ROOM, reachableCells } from '../layout/roomLayout';
import type { Aabb } from '../worldTypes';

const prop = (id: string) => ROOM.props.find((p) => p.id === id)!;
const def = (id: string) => INTERACTABLE_DEFS.find((d) => d.id === id)!;
const overlaps = (a: Aabb, b: Aabb) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
const yawToward = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const pickId = (pos: { x: number; z: number }, yaw: number, defs = INTERACTABLE_DEFS) => {
  const t = selectInteractionTargetAll(pos, yaw, ROOM.stations, defs, COLLIDERS);
  return t === null ? null : t.type === 'prop' ? t.prop.id : `station:${t.station.id}`;
};

describe('token-filing-b placement (Requirement 7.1, 7.2)', () => {
  const pl = PICKUP_PLACEMENT['token-filing-b'];
  const desk = prop('reception-desk');

  it('rests flush on the reception-desk top at (0.85, 1.30), fully inside the desk footprint', () => {
    expect(pl.surfaceId).toBe('reception-desk');
    expect(pl.bottomY).toBeCloseTo(1.0, 9);
    expect((pl.box.minX + pl.box.maxX) / 2).toBeCloseTo(0.85, 9);
    expect((pl.box.minZ + pl.box.maxZ) / 2).toBeCloseTo(1.3, 9);
    expect(pl.box.minX).toBeGreaterThanOrEqual(desk.box.minX);
    expect(pl.box.maxX).toBeLessThanOrEqual(desk.box.maxX);
    expect(pl.box.minZ).toBeGreaterThanOrEqual(desk.box.minZ);
    expect(pl.box.maxZ).toBeLessThanOrEqual(desk.box.maxZ);
  });

  it('is clear of both desk lamps and the FOR J. box', () => {
    for (const id of ['desk-lamp-left', 'desk-lamp-right', SECRET_BOX_ID]) {
      expect(overlaps(pl.box, prop(id).box), id).toBe(false);
    }
  });
});

describe('desk lamp priority over tokens (Requirement 7.3, 7.4)', () => {
  const cells = reachableCells(ROOM.start);
  const noTokenB = INTERACTABLE_DEFS.filter((d) => d.id !== 'token-filing-b');

  it('aiming at desk-lamp-left from any eligible pose always targets the lamp, never the token', () => {
    const anchor = def('desk-lamp-left').anchor;
    const violations: string[] = [];
    let eligible = 0;
    for (const c of cells) {
      if (Math.hypot(c.x - anchor.x, c.z - anchor.z) > 2.2) continue;
      const yaw = yawToward(c, anchor);
      // Eligible: the lamp is the target when token-filing-b does not exist, so any change is caused by the token.
      if (pickId(c, yaw, noTokenB) !== 'desk-lamp-left') continue;
      eligible++;
      const got = pickId(c, yaw);
      if (got !== 'desk-lamp-left') violations.push(`${c.x},${c.z}: ${got}`);
    }
    expect(eligible).toBeGreaterThan(20);
    expect(violations).toEqual([]);
  }, 30000);

  // Requirement 7 guarantees only the left lamp. targeting.ts gives any collectible inside 2.2 m and 75 degrees absolute priority,
  // so a token anywhere on this desk top takes the right lamp from poses that face it (a grid search of the whole desk top found
  // no spot that never does). The right lamp is therefore not asserted here.

  it('token-filing-b stays targetable from a walkable pose', () => {
    const anchor = def('token-filing-b').anchor;
    const ok = cells.some((c) => Math.hypot(c.x - anchor.x, c.z - anchor.z) <= 1.8 && pickId(c, yawToward(c, anchor)) === 'token-filing-b');
    expect(ok).toBe(true);
  }, 30000);
});

describe('token-filing-a reach pose is in the front aisle, off the rug (Requirement 7.5)', () => {
  it('keeps the token on the filing-cabinet-a top and reachable from a pose that is not on the rug', () => {
    const pl = PICKUP_PLACEMENT['token-filing-a'];
    expect(pl.surfaceId).toBe('filing-cabinet-a');
    expect(pl.bottomY).toBeCloseTo(1.4, 9);
    const rug = prop('rug').box;
    const anchor = def('token-filing-a').anchor;
    const onRug = (p: { x: number; z: number }) => p.x >= rug.minX && p.x <= rug.maxX && p.z >= rug.minZ && p.z <= rug.maxZ;
    const poses = reachableCells(ROOM.start).filter(
      (c) => Math.hypot(c.x - anchor.x, c.z - anchor.z) <= 1.8 && c.z > anchor.z && pickId(c, yawToward(c, anchor)) === 'token-filing-a',
    );
    expect(poses.length).toBeGreaterThan(0);
    expect(poses.filter((c) => !onRug(c)).length).toBeGreaterThan(0);
    // The nearest reaching pose is the one the player naturally uses; it must not be on the rug.
    const nearest = [...poses].sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z))[0];
    expect(onRug(nearest)).toBe(false);
  }, 30000);
});
