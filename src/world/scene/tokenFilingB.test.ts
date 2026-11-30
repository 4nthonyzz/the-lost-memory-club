/**
 * Token placement (Requirement 7): token-filing-b sits on top of the crt-stack, no token steals either desk lamp, and
 * token-filing-b and token-couch stay targetable. token-filing-a is reached from the front aisle, off the rug.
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
  const stack = prop('crt-stack');

  it('rests flush on the crt-stack top at (4.60, -2.90), fully inside the stack footprint', () => {
    expect(pl.surfaceId).toBe('crt-stack');
    expect(pl.bottomY).toBeCloseTo(1.0, 9);
    expect((pl.box.minX + pl.box.maxX) / 2).toBeCloseTo(4.6, 9);
    expect((pl.box.minZ + pl.box.maxZ) / 2).toBeCloseTo(-2.9, 9);
    expect(pl.box.minX).toBeGreaterThanOrEqual(stack.box.minX);
    expect(pl.box.maxX).toBeLessThanOrEqual(stack.box.maxX);
    expect(pl.box.minZ).toBeGreaterThanOrEqual(stack.box.minZ);
    expect(pl.box.maxZ).toBeLessThanOrEqual(stack.box.maxZ);
  });

  it('is clear of both desk lamps and the FOR J. box', () => {
    for (const id of ['desk-lamp-left', 'desk-lamp-right', SECRET_BOX_ID]) {
      expect(overlaps(pl.box, prop(id).box), id).toBe(false);
    }
  });
});

describe('desk lamp priority over tokens (Requirement 7.3, 7.4)', () => {
  const cells = reachableCells(ROOM.start);
  const TOKEN_IDS = ['token-filing-a', 'token-filing-b', 'token-couch'];
  const noTokens = INTERACTABLE_DEFS.filter((d) => !TOKEN_IDS.includes(d.id));
  const LAMPS = ['desk-lamp-left', 'desk-lamp-right'];

  // Property 9: no token ever steals either desk lamp from a pose where the lamp is the target without tokens.
  it.each(LAMPS)('Property 9: no token steals %s from any eligible reachable pose', (lampId) => {
    const anchor = def(lampId).anchor;
    const yaws: number[] = Array.from({ length: 24 }, (_, i) => (i * Math.PI * 2) / 24 - Math.PI);
    const violations: string[] = [];
    let eligible = 0;
    for (const c of cells) {
      if (Math.hypot(c.x - anchor.x, c.z - anchor.z) > 2.2) continue;
      for (const yaw of [...yaws, ...LAMPS.map((id) => yawToward(c, def(id).anchor))]) {
        // Eligible: the lamp is the target when no token exists, so any change is caused by a token.
        if (pickId(c, yaw, noTokens) !== lampId) continue;
        eligible++;
        const got = pickId(c, yaw);
        if (got !== lampId) violations.push(`${c.x},${c.z} yaw ${yaw.toFixed(3)}: ${got}`);
      }
    }
    expect(eligible).toBeGreaterThan(20);
    expect(violations).toEqual([]);
  }, 30000);

  // Property 10: the relocated tokens remain reachable and targetable.
  it.each(['token-filing-b', 'token-couch'])('Property 10: %s is targetable from at least one walkable pose', (id) => {
    const anchor = def(id).anchor;
    const ok = cells.some((c) => Math.hypot(c.x - anchor.x, c.z - anchor.z) <= 1.8 && pickId(c, yawToward(c, anchor)) === id);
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
